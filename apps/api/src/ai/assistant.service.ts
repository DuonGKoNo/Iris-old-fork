import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { AiConfig, generateAssistantCompletion } from '@lms/ai-core';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { Principal } from '../auth/auth.service';
import { AI_CONFIG } from './ai.service';
import {
  AssistantChatInputDto,
  AssistantExecuteInputDto,
  AssistantProposalDto,
  AssistantSuggestedCourseDto,
} from './assistant.dto';
import { LearningService } from '../learning/learning.service';

interface ParsedQuestion {
  text: string;
  options: { text: string; is_correct: boolean }[];
}

interface LessonHierarchyItem {
  id: string;
  title: string;
  position: number;
  has_media: boolean;
  has_transcript: boolean;
}

interface ModuleHierarchyItem {
  id: string;
  title: string;
  position: number;
  lessons: LessonHierarchyItem[];
}

interface InstructorCourseHierarchy {
  id: string;
  title: string;
  status: string;
  tag: string;
  enrollment_count: number;
  enrollments_week: number;
  enrollments_month: number;
  like_count: number;
  avg_rating: number;
  review_count: number;
  trending_score: number;
  modules: ModuleHierarchyItem[];
  quizzes: { id: string; title: string; module_id: string | null; lesson_id: string | null; question_count: number }[];
}

interface AppRankedCourse {
  id: string;
  title: string;
  tag: string;
  description?: string;
  instructor_name?: string;
  avg_rating: number;
  review_count: number;
  like_count: number;
  enrollment_count: number;
  enrollments_week: number;
  enrollments_month: number;
  enrollments_year: number;
  module_count: number;
  lesson_count: number;
  ready_lesson_count: number;
  summary_count: number;
  recent_reviews: { rating: number; comment: string }[];
  trending_score: number;
  trending_rank: number;
  enrollment_rank: number;
  user_enrolled?: boolean;
  is_mine?: boolean;
}

function extractTextFromDocxBuffer(buf: Buffer): string {
  // Đọc ZIP local file headers để tìm word/document.xml mà không cần thư viện ngoài.
  let offset = 0;
  while (offset + 30 < buf.length) {
    if (buf.readUInt32LE(offset) !== 0x04034b50) break;
    const compression = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const fileName = buf.toString('utf8', nameStart, nameStart + nameLen);
    if (fileName === 'word/document.xml' && compSize > 0 && dataStart + compSize <= buf.length) {
      const rawData = buf.subarray(dataStart, dataStart + compSize);
      const xml = compression === 8 ? inflateRawSync(rawData).toString('utf8') : rawData.toString('utf8');
      return xml
        .replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }
    if (compSize === 0) break;
    offset = dataStart + compSize;
  }
  return '';
}

function parseQuestionsFromText(raw: string): ParsedQuestion[] {
  const text = raw.replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n(?=(?:Câu\s*\d+|Question\s*\d+|\d+\s*[.):]))/i).map(b => b.trim()).filter(Boolean);
  const questions: ParsedQuestion[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 3) continue;
    const header = lines[0].replace(/^(?:Câu\s*\d+|Question\s*\d+|\d+)\s*[.):]\s*/i, '').trim();
    const opts: { label: string; text: string; marked: boolean }[] = [];
    let explicitAnswer = '';

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      const ansMatch = /^(?:Đáp án|Answer|Key)\s*[:\-]\s*([A-D])/i.exec(line);
      if (ansMatch) {
        explicitAnswer = ansMatch[1].toUpperCase();
        continue;
      }
      const optMatch = /^(\*?)([A-D])\s*[.):]\s*(.+)$/i.exec(line);
      if (optMatch) {
        const starPrefix = optMatch[1] === '*';
        const label = optMatch[2].toUpperCase();
        let body = optMatch[3].trim();
        const trailingMark = /\(\s*(?:đúng|correct|\*)\s*\)$/i.test(body) || body.endsWith('*');
        if (trailingMark) body = body.replace(/\(\s*(?:đúng|correct|\*)\s*\)$/i, '').replace(/\*+$/, '').trim();
        opts.push({ label, text: body, marked: starPrefix || trailingMark });
      }
    }

    if (header && opts.length >= 2) {
      let hasCorrect = opts.some(o => o.marked || (explicitAnswer && o.label === explicitAnswer));
      const mapped = opts.slice(0, 6).map((o, idx) => {
        const isCorrect = Boolean(o.marked || (explicitAnswer && o.label === explicitAnswer) || (!hasCorrect && idx === 0));
        if (isCorrect) hasCorrect = true;
        return { text: o.text, is_correct: isCorrect };
      });
      // Bảo đảm đúng 1 đáp án đúng.
      let seen = false;
      const normalized = mapped.map(o => {
        if (o.is_correct && !seen) { seen = true; return o; }
        return { ...o, is_correct: false };
      });
      if (!seen && normalized.length) normalized[0].is_correct = true;
      questions.push({ text: header, options: normalized });
    }
  }
  return questions;
}

function normalizeMatchText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreTitleMatch(queryNorm: string, title: string): number {
  const titleNorm = normalizeMatchText(title);
  if (!titleNorm || !queryNorm) return 0;
  if (queryNorm.includes(titleNorm)) return titleNorm.length + 20;
  const words = titleNorm.split(' ').filter(w => w.length >= 2);
  if (!words.length) return 0;
  let hits = 0;
  for (const w of words) {
    if (queryNorm.includes(w)) hits++;
  }
  return hits >= Math.max(1, Math.ceil(words.length * 0.5)) ? hits * 4 : 0;
}

function unwrapAssistantJson(rawText: string): { reply: string; proposal: AssistantProposalDto | null } {
  const tryParse = (s: string): { reply?: unknown; proposal?: AssistantProposalDto | null } | null => {
    const t = s.trim();
    const cleaned = t.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    const candidate = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    try {
      const obj = JSON.parse(candidate) as { reply?: unknown; proposal?: AssistantProposalDto | null };
      if (obj && typeof obj === 'object' && ('reply' in obj || 'proposal' in obj)) {
        return obj;
      }
    } catch {
      // Không phải JSON hợp lệ
    }
    return null;
  };

  const parsed = tryParse(rawText);
  if (!parsed) {
    return {
      reply: rawText.replace(/^```[\s\S]*?```$/gm, '').trim() || 'Đã xử lý yêu cầu của bạn.',
      proposal: null,
    };
  }
  let replyStr = typeof parsed.reply === 'string' ? parsed.reply : '';
  let proposal = parsed.proposal ?? null;
  if (replyStr.trim().startsWith('{')) {
    const inner = tryParse(replyStr);
    if (inner) {
      replyStr = typeof inner.reply === 'string' ? inner.reply : replyStr;
      if (!proposal && inner.proposal) proposal = inner.proposal;
    }
  }
  return {
    reply: replyStr.trim() || (proposal ? proposal.summary : 'Đã chuẩn bị đề xuất cho bạn.'),
    proposal,
  };
}

@Injectable()
export class AssistantService {
  constructor(
    private readonly db: DataSource,
    private readonly learning: LearningService,
    @Inject(AI_CONFIG) private readonly config: AiConfig | null
  ) {}

  extractFile(name: string, base64: string) {
    const clean = base64.includes(',') ? base64.split(',').pop()! : base64;
    const buffer = Buffer.from(clean, 'base64');
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
      throw new BadRequestException('Tệp tải lên phải có dung lượng từ 1 byte đến 5 MB.');
    }
    const lower = name.toLowerCase();
    let content = '';
    if (lower.endsWith('.docx')) {
      content = extractTextFromDocxBuffer(buffer);
      if (!content) throw new UnprocessableEntityException('Không đọc được nội dung văn bản từ tệp .docx này.');
    } else {
      content = buffer.toString('utf8').replace(/\0/g, '').trim();
    }
    return { name, content: content.slice(0, 50000) };
  }

  async listConversations(roleMode: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN', p: Principal) {
    const allowedRole = p.roles.includes(roleMode) || (roleMode === 'STUDENT' && p.roles.includes('ADMIN'));
    if (!allowedRole) {
      throw new ForbiddenException(`Tài khoản của bạn chưa có quyền truy cập lịch sử ở chế độ ${roleMode}.`);
    }
    const rows = await this.db.query(
      `SELECT c.id, c.title, c.role_mode, c.updated_at, COUNT(m.id)::int AS message_count
       FROM assistant_conversations c
       LEFT JOIN assistant_messages m ON m.conversation_id = c.id
       WHERE c.user_id = $1 AND c.role_mode = $2
       GROUP BY c.id
       ORDER BY c.updated_at DESC
       LIMIT 30`,
      [p.id, roleMode]
    );
    return rows.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      title: String(r.title),
      role_mode: String(r.role_mode) as 'STUDENT' | 'INSTRUCTOR' | 'ADMIN',
      updated_at: new Date(String(r.updated_at)).toISOString(),
      message_count: Number(r.message_count || 0),
    }));
  }

  async getConversation(id: string, p: Principal) {
    const [conv] = await this.db.query(
      'SELECT id, title, role_mode, updated_at FROM assistant_conversations WHERE id=$1 AND user_id=$2',
      [id, p.id]
    );
    if (!conv) throw new NotFoundException('Không tìm thấy phiên trò chuyện.');
    const msgs = await this.db.query(
      `SELECT id, role, text, attachment_name, provider, suggested_courses, proposal, executed_message, created_at
       FROM assistant_messages
       WHERE conversation_id = $1
       ORDER BY created_at ASC`,
      [id]
    );
    return {
      id: String(conv.id),
      title: String(conv.title),
      role_mode: String(conv.role_mode) as 'STUDENT' | 'INSTRUCTOR' | 'ADMIN',
      updated_at: new Date(String(conv.updated_at)).toISOString(),
      messages: msgs.map((m: Record<string, unknown>) => ({
        id: String(m.id),
        role: String(m.role) as 'user' | 'assistant',
        text: String(m.text),
        attachment_name: m.attachment_name ? String(m.attachment_name) : null,
        provider: m.provider ? String(m.provider) : null,
        suggested_courses: Array.isArray(m.suggested_courses) ? m.suggested_courses : [],
        proposal: m.proposal && typeof m.proposal === 'object' ? m.proposal : null,
        executed_message: m.executed_message ? String(m.executed_message) : null,
        created_at: new Date(String(m.created_at)).toISOString(),
      })),
    };
  }

  async deleteConversation(id: string, p: Principal) {
    const [deleted] = await this.db.query(
      'DELETE FROM assistant_conversations WHERE id=$1 AND user_id=$2 RETURNING id',
      [id, p.id]
    );
    if (!deleted?.length) throw new NotFoundException('Không tìm thấy phiên trò chuyện.');
    return { success: true };
  }

  async renameConversation(id: string, title: string, p: Principal) {
    const clean = title.trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!clean) throw new BadRequestException('Tên phiên chat không được để trống.');
    const [rows] = await this.db.query(
      `UPDATE assistant_conversations
       SET title=$1, updated_at=now()
       WHERE id=$2 AND user_id=$3
       RETURNING id, title, role_mode, updated_at`,
      [clean, id, p.id]
    );
    const updated = rows?.[0];
    if (!updated) throw new NotFoundException('Không tìm thấy phiên trò chuyện.');
    const [{ count }] = await this.db.query(
      'SELECT COUNT(*)::int AS count FROM assistant_messages WHERE conversation_id=$1',
      [id]
    );
    return {
      id: String(updated.id),
      title: String(updated.title),
      role_mode: String(updated.role_mode) as 'STUDENT' | 'INSTRUCTOR' | 'ADMIN',
      updated_at: new Date(String(updated.updated_at)).toISOString(),
      message_count: Number(count || 0),
    };
  }

  async chat(input: AssistantChatInputDto, p: Principal, signal?: AbortSignal) {
    const allowedRole = p.roles.includes(input.role_mode) || (input.role_mode === 'STUDENT' && p.roles.includes('ADMIN'));
    if (!allowedRole) {
      throw new ForbiddenException(`Tài khoản của bạn chưa có quyền sử dụng trợ lý ở chế độ ${input.role_mode}.`);
    }

    let conversationId = '';
    let dbHistory: { role: 'user' | 'assistant'; content: string }[] = [];

    if (input.conversation_id) {
      const [existing] = await this.db.query(
        'SELECT id, role_mode FROM assistant_conversations WHERE id=$1 AND user_id=$2',
        [input.conversation_id, p.id]
      );
      if (existing && existing.role_mode === input.role_mode) {
        conversationId = String(existing.id);
        if (!input.history?.length) {
          const prevRows = await this.db.query(
            `SELECT role, text FROM assistant_messages
             WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT 8`,
            [conversationId]
          );
          dbHistory = prevRows.reverse().map((r: { role: 'user' | 'assistant'; text: string }) => ({
            role: r.role,
            content: String(r.text).slice(0, 2000),
          }));
        }
      }
    }

    const effectiveHistory = input.history?.length ? input.history.slice(-8) : dbHistory;
    const attachmentText = input.attachment
      ? `\n[TỆP ĐÍNH KÈM: ${input.attachment.name}]\n${input.attachment.content.slice(0, 15000)}`
      : '';

    const result =
      input.role_mode === 'STUDENT'
        ? await this.handleStudentChat(input, attachmentText, effectiveHistory, p, signal)
        : input.role_mode === 'INSTRUCTOR'
          ? await this.handleInstructorChat(input, attachmentText, effectiveHistory, p, signal)
          : await this.handleAdminChat(input, attachmentText, effectiveHistory, p, signal);

    const isNewConv = !conversationId;
    if (isNewConv) {
      conversationId = randomUUID();
    }
    const customTitle = input.conversation_title?.trim().replace(/\s+/g, ' ').slice(0, 120);
    const title = customTitle || input.message.trim().replace(/\s+/g, ' ').slice(0, 80) || 'Cuộc trò chuyện mới';
    const userMsgId = randomUUID();
    const assistantMsgId = randomUUID();

    await this.db.transaction(async tx => {
      if (isNewConv) {
        await tx.query(
          'INSERT INTO assistant_conversations(id, user_id, role_mode, title) VALUES($1, $2, $3, $4)',
          [conversationId, p.id, input.role_mode, title]
        );
      } else {
        await tx.query('UPDATE assistant_conversations SET updated_at=now() WHERE id=$1', [conversationId]);
      }

      await tx.query(
        `INSERT INTO assistant_messages(id, conversation_id, role, text, attachment_name)
         VALUES($1, $2, 'user', $3, $4)`,
        [userMsgId, conversationId, input.message, input.attachment?.name ?? null]
      );

      await tx.query(
        `INSERT INTO assistant_messages(id, conversation_id, role, text, provider, suggested_courses, proposal)
         VALUES($1, $2, 'assistant', $3, $4, $5::jsonb, $6::jsonb)`,
        [
          assistantMsgId,
          conversationId,
          result.reply,
          result.provider,
          JSON.stringify(result.suggested_courses ?? []),
          result.proposal ? JSON.stringify(result.proposal) : null,
        ]
      );
    });

    return {
      conversation_id: conversationId,
      message_id: assistantMsgId,
      ...result,
    };
  }

  private async queryRankedAppCourses(userId: string): Promise<AppRankedCourse[]> {
    const rawCourses = await this.db.query(
      `SELECT c.id, c.owner_id, c.title, c.tag, c.description,
              u.display_name AS instructor_name,
              COALESCE(ROUND(AVG(f.rating)::numeric, 1), 0)::float AS avg_rating,
              COUNT(DISTINCT f.id)::int AS review_count,
              COUNT(DISTINCT lk.user_id)::int AS like_count,
              (SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL) AS enrollment_count,
              ((SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL AND e.created_at >= now() - interval '7 days')
               + (SELECT count(*)::int FROM course_likes cl WHERE cl.course_id=c.id AND cl.created_at >= now() - interval '7 days')) AS enrollments_week,
              ((SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL AND e.created_at >= now() - interval '30 days')
               + (SELECT count(*)::int FROM course_likes cl WHERE cl.course_id=c.id AND cl.created_at >= now() - interval '30 days')) AS enrollments_month,
              ((SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL AND e.created_at >= now() - interval '365 days')
               + (SELECT count(*)::int FROM course_likes cl WHERE cl.course_id=c.id AND cl.created_at >= now() - interval '365 days')) AS enrollments_year,
              (SELECT count(*)::int FROM modules m WHERE m.course_id=c.id) AS module_count,
              (SELECT count(*)::int FROM lessons l JOIN modules m ON m.id=l.module_id WHERE m.course_id=c.id) AS lesson_count,
              (SELECT count(*)::int FROM lessons l JOIN modules m ON m.id=l.module_id WHERE m.course_id=c.id AND l.active_media_id IS NOT NULL) AS ready_lesson_count,
              (SELECT count(DISTINCT l.id)::int FROM lessons l JOIN modules m ON m.id=l.module_id JOIN summaries s ON s.index_id=l.active_index_id AND s.status='READY' WHERE m.course_id=c.id) AS summary_count,
              COALESCE((SELECT json_agg(json_build_object('rating', rv.rating, 'comment', left(rv.comment, 220))) FROM (SELECT rating, comment FROM course_feedback WHERE course_id=c.id AND length(trim(comment))>0 ORDER BY created_at DESC LIMIT 3) rv), '[]'::json) AS recent_reviews,
              EXISTS(SELECT 1 FROM enrollments e WHERE e.course_id=c.id AND e.user_id=$1 AND e.revoked_at IS NULL) AS user_enrolled
       FROM courses c
       JOIN users u ON u.id = c.owner_id
       LEFT JOIN course_feedback f ON f.course_id=c.id
       LEFT JOIN course_likes lk ON lk.course_id=c.id
       WHERE c.status='PUBLISHED' AND c.is_locked=false AND c.access_mode='PUBLIC'
       GROUP BY c.id, u.display_name
       ORDER BY c.created_at DESC
       LIMIT 40`,
      [userId]
    );

    const mapped = rawCourses.map((c: Record<string, unknown>) => {
      const enrollmentsWeek = Number(c.enrollments_week || 0);
      const enrollmentsMonth = Number(c.enrollments_month || 0);
      const likeCount = Number(c.like_count || 0);
      const avgRating = Number(c.avg_rating || 0);
      const trendingScore = Number((enrollmentsWeek * 5 + enrollmentsMonth * 2 + likeCount * 2 + avgRating * 3).toFixed(1));
      return {
        id: String(c.id),
        title: String(c.title),
        tag: String(c.tag || 'CNTT & Phần mềm'),
        description: c.description ? String(c.description) : '',
        instructor_name: String(c.instructor_name || ''),
        avg_rating: avgRating,
        review_count: Number(c.review_count || 0),
        like_count: likeCount,
        enrollment_count: Number(c.enrollment_count || 0),
        enrollments_week: enrollmentsWeek,
        enrollments_month: enrollmentsMonth,
        enrollments_year: Number(c.enrollments_year || 0),
        module_count: Number(c.module_count || 0),
        lesson_count: Number(c.lesson_count || 0),
        ready_lesson_count: Number(c.ready_lesson_count || 0),
        summary_count: Number(c.summary_count || 0),
        recent_reviews: Array.isArray(c.recent_reviews) ? c.recent_reviews as { rating: number; comment: string }[] : [],
        trending_score: trendingScore,
        trending_rank: 0,
        enrollment_rank: 0,
        user_enrolled: Boolean(c.user_enrolled),
        is_mine: String(c.owner_id) === userId,
      };
    });

    const byTrending = [...mapped].sort(
      (a, b) => b.trending_score - a.trending_score || b.enrollment_count - a.enrollment_count || b.avg_rating - a.avg_rating
    );
    byTrending.forEach((c, idx) => {
      c.trending_rank = idx + 1;
    });

    const byEnroll = [...mapped].sort(
      (a, b) => b.enrollment_count - a.enrollment_count || b.like_count - a.like_count
    );
    byEnroll.forEach((c, idx) => {
      c.enrollment_rank = idx + 1;
    });

    return byTrending;
  }

  private async handleStudentChat(
    input: AssistantChatInputDto,
    attachmentText: string,
    historyMsgs: { role: 'user' | 'assistant'; content: string }[],
    p: Principal,
    signal?: AbortSignal
  ) {
    const courses = await this.queryRankedAppCourses(p.id);
    const enrolled = courses.filter(c => c.user_enrolled);
    const progressSummaries = [];
    for (const c of enrolled.slice(0, 6)) {
      const prog = await this.learning.progress(c.id, p).catch(() => null);
      if (prog) {
        progressSummaries.push({
          title: c.title,
          completed: prog.completed_count,
          required: prog.required_count,
          complete: prog.complete,
        });
      }
    }

    const systemPrompt = `Bạn là Trợ lý Học tập cá nhân của học viên trên LMS Iris.
Quyền hạn: CHỈ hỗ trợ học viên tra cứu tiến độ học cá nhân, gợi ý khóa học phù hợp từ danh sách khóa công khai được cung cấp, so sánh độ thịnh hành giữa các khóa học BÊN TRONG ỨNG DỤNG, lập kế hoạch học tập và giải thích tài liệu học viên tải lên.
TUYỆT ĐỐI KHÔNG thực hiện thao tác giảng viên hoặc quản trị viên (không tạo/sửa khóa học, không khóa tài khoản, không xem dữ liệu người khác).
QUY TẮC SO SÁNH THỊNH HÀNH: Khi học viên hỏi về độ thịnh hành/nổi bật/so sánh khóa học, BẮT BUỘC chỉ sử dụng số liệu nội bộ thực tế trong danh sách bên dưới (trending_rank, trending_score, enrollments_week, enrollments_month, enrollment_count, like_count, avg_rating, review_count); KHÔNG suy đoán hoặc dùng số liệu bên ngoài app.
Trả lời bằng tiếng Việt ngắn gọn, rõ ràng, dẫn số liệu cụ thể khi so sánh.

Bảng xếp hạng khóa học công khai trong app (${courses.length} khóa):
${JSON.stringify(courses.map(c => ({
  id: c.id,
  title: c.title,
  tag: c.tag,
  instructor: c.instructor_name,
  trending_rank: c.trending_rank,
  enrollment_rank: c.enrollment_rank,
  trending_score: c.trending_score,
  enrollment_count: c.enrollment_count,
  enrollments_week: c.enrollments_week,
  enrollments_month: c.enrollments_month,
  like_count: c.like_count,
  avg_rating: c.avg_rating,
  review_count: c.review_count,
  modules: c.module_count,
  lessons: c.lesson_count,
  ready_lessons: c.ready_lesson_count,
  summaries_ready: c.summary_count,
  recent_reviews: c.recent_reviews,
  enrolled: c.user_enrolled,
})))}

Tiến độ các khóa học học viên đã đăng ký:
${JSON.stringify(progressSummaries)}`;

    const qLower = input.message.toLowerCase();
    const suggested = courses
      .filter(c => {
        const txt = `${c.title} ${c.tag} ${c.description ?? ''}`.toLowerCase();
        const words = qLower.split(/\s+/).filter(w => w.length > 2);
        return words.some(w => txt.includes(w));
      })
      .slice(0, 3);
    const fallbackSuggested: AssistantSuggestedCourseDto[] = (suggested.length ? suggested : courses.slice(0, 3)).map(c => ({
      id: c.id,
      title: c.title,
      tag: c.tag,
      avg_rating: c.avg_rating,
      like_count: c.like_count,
      user_enrolled: Boolean(c.user_enrolled),
    }));

    try {
      const res = await generateAssistantCompletion(this.config, {
        systemPrompt,
        messages: [...historyMsgs.slice(-6), { role: 'user', content: `${input.message}${attachmentText}` }],
        signal,
      });
      return {
        reply: res.text,
        provider: res.provider,
        suggested_courses: fallbackSuggested,
        proposal: null,
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;

      if (qLower.includes('thịnh hành') || qLower.includes('so sánh') || qLower.includes('hot') || qLower.includes('nổi bật') || qLower.includes('top')) {
        if (!courses.length) {
          return {
            reply: 'Hiện chưa có khóa học công khai nào được xuất bản trong ứng dụng để so sánh độ thịnh hành.',
            provider: 'local-assistant-rules',
            suggested_courses: [],
            proposal: null,
          };
        }
        const rankingLines = courses.slice(0, 5).map(
          c => `• Hạng #${c.trending_rank}: ${c.title} — ${c.enrollment_count} học viên (tuần này +${c.enrollments_week}), ${c.like_count} lượt thích, ${c.avg_rating}★ (${c.review_count} đánh giá), điểm thịnh hành ${c.trending_score}.`
        );
        return {
          reply: `So sánh độ thịnh hành trong ứng dụng (${courses.length} khóa công khai):\n${rankingLines.join('\n')}`,
          provider: 'local-assistant-rules',
          suggested_courses: fallbackSuggested,
          proposal: null,
        };
      }

      const enrolledLine = progressSummaries.length
        ? `Bạn đã đăng ký ${progressSummaries.length} khóa học:\n` + progressSummaries.map(pr => `• ${pr.title}: hoàn thành ${pr.completed}/${pr.required} mục bắt buộc${pr.complete ? ' (Đã hoàn thành)' : ''}.`).join('\n')
        : 'Hiện tại bạn chưa đăng ký khóa học nào.';
      const suggestLine = fallbackSuggested.length
        ? '\n\nGợi ý khóa học phù hợp để bạn tham khảo bên dưới:'
        : '';
      const fileHint = input.attachment
        ? `\n\nTôi đã đọc tệp "${input.attachment.name}" (${input.attachment.content.length} ký tự). Hãy bật model AI (agy) để tôi giải thích chi tiết nội dung tệp này.`
        : '';
      return {
        reply: `${enrolledLine}${suggestLine}${fileHint}`,
        provider: 'local-assistant-rules',
        suggested_courses: fallbackSuggested,
        proposal: null,
      };
    }
  }

  private async queryInstructorCoursesHierarchy(userId: string): Promise<InstructorCourseHierarchy[]> {
    const rawCourses = await this.db.query(
      `SELECT c.id, c.title, c.status, c.tag,
              COALESCE(ROUND(AVG(f.rating)::numeric, 1), 0)::float AS avg_rating,
              COUNT(DISTINCT f.id)::int AS review_count,
              COUNT(DISTINCT lk.user_id)::int AS like_count,
              (SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL) AS enrollment_count,
              ((SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL AND e.created_at >= now() - interval '7 days')
               + (SELECT count(*)::int FROM course_likes cl WHERE cl.course_id=c.id AND cl.created_at >= now() - interval '7 days')) AS enrollments_week,
              ((SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL AND e.created_at >= now() - interval '30 days')
               + (SELECT count(*)::int FROM course_likes cl WHERE cl.course_id=c.id AND cl.created_at >= now() - interval '30 days')) AS enrollments_month
       FROM courses c
       LEFT JOIN course_feedback f ON f.course_id=c.id
       LEFT JOIN course_likes lk ON lk.course_id=c.id
       WHERE c.owner_id = $1
       GROUP BY c.id
       ORDER BY c.created_at DESC
       LIMIT 20`,
      [userId]
    );
    if (!rawCourses.length) return [];

    const courseIds = rawCourses.map((c: { id: string }) => c.id);
    const modules = await this.db.query(
      'SELECT id, course_id, title, position FROM modules WHERE course_id = ANY($1::uuid[]) ORDER BY position ASC',
      [courseIds]
    );
    const moduleIds = modules.map((m: { id: string }) => m.id);
    const lessons = moduleIds.length
      ? await this.db.query(
          `SELECT l.id, l.module_id, l.title, l.position,
                  (l.active_media_id IS NOT NULL) AS has_media,
                  EXISTS(SELECT 1 FROM transcript_versions tv WHERE tv.lesson_id = l.id) AS has_transcript
           FROM lessons l
           WHERE l.module_id = ANY($1::uuid[])
           ORDER BY l.position ASC`,
          [moduleIds]
        )
      : [];
    const quizzes = await this.db.query(
      `SELECT qv.id, qv.course_id, qv.module_id, qv.lesson_id, qv.title,
              (SELECT count(*)::int FROM questions q WHERE q.quiz_id = qv.id) AS question_count
       FROM quiz_versions qv
       WHERE qv.course_id = ANY($1::uuid[])
       ORDER BY qv.created_at DESC`,
      [courseIds]
    );

    return rawCourses.map((c: Record<string, unknown>) => {
      const cId = String(c.id);
      const weeks = Number(c.enrollments_week || 0);
      const months = Number(c.enrollments_month || 0);
      const likes = Number(c.like_count || 0);
      const rating = Number(c.avg_rating || 0);
      const cModules = modules
        .filter((m: { course_id: string }) => m.course_id === cId)
        .map((m: Record<string, unknown>) => {
          const mId = String(m.id);
          const mLessons = lessons
            .filter((l: { module_id: string }) => l.module_id === mId)
            .map((l: Record<string, unknown>) => ({
              id: String(l.id),
              title: String(l.title),
              position: Number(l.position || 0),
              has_media: Boolean(l.has_media),
              has_transcript: Boolean(l.has_transcript),
            }));
          return {
            id: mId,
            title: String(m.title),
            position: Number(m.position || 0),
            lessons: mLessons,
          };
        });
      const cQuizzes = quizzes
        .filter((q: { course_id: string }) => q.course_id === cId)
        .map((q: Record<string, unknown>) => ({
          id: String(q.id),
          title: String(q.title),
          module_id: q.module_id ? String(q.module_id) : null,
          lesson_id: q.lesson_id ? String(q.lesson_id) : null,
          question_count: Number(q.question_count || 0),
        }));

      return {
        id: cId,
        title: String(c.title),
        status: String(c.status),
        tag: String(c.tag || 'CNTT & Phần mềm'),
        enrollment_count: Number(c.enrollment_count || 0),
        enrollments_week: weeks,
        enrollments_month: months,
        like_count: likes,
        avg_rating: rating,
        review_count: Number(c.review_count || 0),
        trending_score: Number((weeks * 5 + months * 2 + likes * 2 + rating * 3).toFixed(1)),
        modules: cModules,
        quizzes: cQuizzes,
      };
    });
  }

  private findTargetLessonOrModule(
    message: string,
    myCourses: InstructorCourseHierarchy[]
  ): { courseId: string; courseTitle: string; moduleId: string; moduleTitle: string; lessonId: string; lessonTitle: string } {
    const queryNorm = normalizeMatchText(message);
    let bestCourse = myCourses[0];
    let bestModule: ModuleHierarchyItem | undefined;
    let bestLesson: LessonHierarchyItem | undefined;
    let bestScore = -1;

    for (const course of myCourses) {
      const cScore = scoreTitleMatch(queryNorm, course.title);
      if (cScore > bestScore && cScore > 0) {
        bestScore = cScore;
        bestCourse = course;
        bestModule = course.modules[0];
        bestLesson = undefined;
      }
      for (const mod of course.modules) {
        const mScore = scoreTitleMatch(queryNorm, mod.title) + (cScore > 0 ? 5 : 0);
        if (mScore > bestScore && mScore > 0) {
          bestScore = mScore;
          bestCourse = course;
          bestModule = mod;
          bestLesson = undefined;
        }
        for (const lesson of mod.lessons) {
          const lScore = scoreTitleMatch(queryNorm, lesson.title) + (mScore > 0 ? 5 : 0) + (cScore > 0 ? 5 : 0) + 10;
          if (scoreTitleMatch(queryNorm, lesson.title) > 0 && lScore > bestScore) {
            bestScore = lScore;
            bestCourse = course;
            bestModule = mod;
            bestLesson = lesson;
          }
        }
      }
    }

    if (!bestModule && bestCourse?.modules?.length) {
      bestModule = bestCourse.modules[0];
    }

    return {
      courseId: bestCourse?.id ?? '',
      courseTitle: bestCourse?.title ?? '',
      moduleId: bestModule?.id ?? '',
      moduleTitle: bestModule?.title ?? '',
      lessonId: bestLesson?.id ?? '',
      lessonTitle: bestLesson?.title ?? '',
    };
  }

  private async handleInstructorChat(
    input: AssistantChatInputDto,
    attachmentText: string,
    historyMsgs: { role: 'user' | 'assistant'; content: string }[],
    p: Principal,
    signal?: AbortSignal
  ) {
    const [myCourses, appBenchmarks] = await Promise.all([
      this.queryInstructorCoursesHierarchy(p.id),
      this.queryRankedAppCourses(p.id),
    ]);

    const systemPrompt = `Bạn là Trợ lý Giảng viên chuyên sâu trên LMS Iris.
Nhiệm vụ:
1. Thiết kế khóa học nháp mới theo yêu cầu hoặc tài liệu import.
2. Tạo bài kiểm tra / câu hỏi trắc nghiệm gắn CHÍNH XÁC vào khóa học, chương (module) hoặc bài giảng (lesson) cụ thể của giảng viên dựa trên yêu cầu và file import.
3. Phân tích & so sánh độ thịnh hành khóa học của giảng viên với các khóa học khác BÊN TRONG ỨNG DỤNG (tuyệt đối KHÔNG lấy số liệu bên ngoài app).

TUYỆT ĐỐI KHÔNG tự ý can thiệp khóa học của giảng viên khác hoặc các quyền Admin.

Cấu trúc đầy đủ khóa học, chương, bài giảng và bài kiểm tra của giảng viên hiện tại:
${JSON.stringify(myCourses)}

Bảng xếp hạng thịnh hành toàn ứng dụng (${appBenchmarks.length} khóa công khai, chỉ dùng để so sánh nội bộ):
${JSON.stringify(appBenchmarks.slice(0, 25).map(c => ({
  id: c.id,
  title: c.title,
  tag: c.tag,
  is_mine: c.is_mine,
  trending_rank: c.trending_rank,
  enrollment_rank: c.enrollment_rank,
  trending_score: c.trending_score,
  enrollment_count: c.enrollment_count,
  enrollments_week: c.enrollments_week,
  enrollments_month: c.enrollments_month,
  like_count: c.like_count,
  avg_rating: c.avg_rating,
  review_count: c.review_count,
  recent_reviews: c.recent_reviews,
})))}

Trả lời BẮT BUỘC theo JSON object có cấu trúc:
{
  "reply": "Câu trả lời tiếng Việt tự nhiên, KHÔNG viết JSON hay code vào trường reply; nêu rõ tên khóa/chương/bài giảng đích hoặc số liệu so sánh trong app",
  "proposal": null | {
    "type": "CREATE_COURSE" | "UPDATE_COURSE" | "CREATE_QUIZ",
    "summary": "Tóm tắt ngắn hành động đề xuất",
    "payload": { ... }
  }
}
- Nếu giảng viên hỏi so sánh thịnh hành / đánh giá / phân tích khóa học trong app: đặt "proposal": null và phân tích chi tiết theo số liệu thực từ appBenchmarks & myCourses (hạng trending_rank, điểm trending_score, học viên tổng/tuần/tháng, lượt thích, sao). Nếu chưa có dữ liệu hoặc khóa đang DRAFT chưa public, nói rõ thực trạng đó.
- Nếu proposal.type === "CREATE_COURSE", payload gồm: { "title": string, "description": string, "tag": string, "modules": [{ "title": string, "lessons": string[] }] }.
- Nếu proposal.type === "UPDATE_COURSE" (chỉnh sửa thông tin hoặc thêm chương/bài học cho khóa đã có, kể cả khi khóa đã có học viên đăng ký), payload gồm: { "course_id": "uuid từ myCourses", "title"?: string, "description"?: string, "tag"?: string, "add_modules"?: [{ "title": string, "lessons": string[] }] }.
- Nếu proposal.type === "CREATE_QUIZ", payload gồm: { "course_id": "uuid từ myCourses hoặc rỗng", "module_id": "uuid của chương khớp hoặc rỗng", "lesson_id": "uuid của bài giảng khớp hoặc rỗng", "title": string, "pass_threshold": 70, "max_attempts": 3, "questions": [{ "text": string, "options": [{ "text": string, "is_correct": boolean }] }] } (mỗi câu có 1 option is_correct=true). Khi giảng viên nêu tên bài giảng hoặc chương, PHẢI điền đúng course_id, module_id và lesson_id tương ứng từ myCourses!`;

    try {
      const res = await generateAssistantCompletion(this.config, {
        systemPrompt,
        messages: [...historyMsgs.slice(-6), { role: 'user', content: `${input.message}${attachmentText}` }],
        jsonMode: true,
        signal,
      });
      const unwrapped = unwrapAssistantJson(res.text);
      return {
        reply: unwrapped.reply,
        provider: res.provider,
        suggested_courses: [],
        proposal: unwrapped.proposal,
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      return this.fallbackInstructorProposal(input, myCourses, appBenchmarks);
    }
  }

  private fallbackInstructorProposal(
    input: AssistantChatInputDto,
    myCourses: InstructorCourseHierarchy[],
    appBenchmarks: AppRankedCourse[]
  ) {
    const q = input.message.toLowerCase();
    const docText = input.attachment?.content ?? '';

    // 1. Tạo trắc nghiệm gắn đúng khóa / chương / bài giảng
    if (q.includes('trắc nghiệm') || q.includes('quiz') || q.includes('câu hỏi') || q.includes('đề thi') || docText.match(/Câu\s*\d+/i)) {
      let questions = docText ? parseQuestionsFromText(docText) : [];
      if (!questions.length && docText) {
        const sentences = docText.split(/[.!?\n]+/).map(s => s.trim()).filter(s => s.length > 25).slice(0, 3);
        questions = sentences.map((s, idx) => ({
          text: `Theo tài liệu đính kèm (ý ${idx + 1}), nội dung nào sau đây được đề cập chính xác?`,
          options: [
            { text: s.slice(0, 160), is_correct: true },
            { text: 'Nội dung hoàn toàn trái ngược với tài liệu đã cung cấp', is_correct: false },
            { text: 'Tài liệu không đề cập đến chủ đề công nghệ hay kiến thức này', is_correct: false },
            { text: 'Tất cả các phương án còn lại đều không chính xác', is_correct: false },
          ],
        }));
      }
      if (!questions.length) {
        const topic = input.message.replace(/tạo|giúp|tôi|bài|kiểm tra|trắc nghiệm|quiz|câu hỏi|về|chủ đề/gi, '').trim() || 'Kiến thức trọng tâm';
        questions = [
          {
            text: `Mục tiêu cốt lõi đầu tiên khi tìm hiểu về "${topic}" là gì?`,
            options: [
              { text: `Nắm vững khái niệm nền tảng và quy trình áp dụng ${topic}`, is_correct: true },
              { text: 'Bỏ qua phần lý thuyết cơ bản và thực hành ngẫu nhiên', is_correct: false },
              { text: 'Chỉ ghi nhớ tên công cụ mà không cần hiểu cơ chế', is_correct: false },
              { text: 'Không cần kiểm thử hoặc đánh giá kết quả đầu ra', is_correct: false },
            ],
          },
          {
            text: `Thực hành tốt nhất (Best Practice) liên quan đến "${topic}" là gì?`,
            options: [
              { text: 'Chia nhỏ vấn đề, kiểm tra từng bước và chuẩn hóa dữ liệu', is_correct: true },
              { text: 'Gộp toàn bộ mã nguồn vào một file duy nhất không tách module', is_correct: false },
              { text: 'Không ghi nhận lỗi khi phát sinh ngoại lệ', is_correct: false },
              { text: 'Bỏ qua bước rà soát và kiểm định chất lượng', is_correct: false },
            ],
          },
        ];
      }

      const target = this.findTargetLessonOrModule(input.message, myCourses);
      const targetScopeLabel = target.lessonTitle
        ? `bài giảng "${target.lessonTitle}" (thuộc chương "${target.moduleTitle}", khóa "${target.courseTitle}")`
        : target.moduleTitle
          ? `chương "${target.moduleTitle}" (khóa "${target.courseTitle}")`
          : target.courseTitle
            ? `khóa "${target.courseTitle}"`
            : 'khóa học bạn chọn';

      const quizTitle = input.attachment
        ? `Kiểm tra${target.lessonTitle ? ` - ${target.lessonTitle}` : ''}: ${input.attachment.name.replace(/\.[^.]+$/, '')}`
        : target.lessonTitle
          ? `Bài kiểm tra: ${target.lessonTitle}`
          : 'Bài kiểm tra trắc nghiệm AI đề xuất';

      return {
        reply: `Tôi đã soạn đề trắc nghiệm gồm ${questions.length} câu hỏi${input.attachment ? ` từ tệp "${input.attachment.name}"` : ''} và khớp vào ${targetScopeLabel}. Bạn có thể kiểm tra lại khóa học/chương/bài giảng đích rồi nhấn "Xác nhận thực hiện" để lưu đề ngay.`,
        provider: 'local-assistant-rules',
        suggested_courses: [],
        proposal: {
          type: 'CREATE_QUIZ' as const,
          summary: `Tạo đề trắc nghiệm (${questions.length} câu) · ${target.lessonTitle || target.moduleTitle || target.courseTitle || 'Chưa chọn khóa'}`,
          payload: {
            course_id: target.courseId,
            module_id: target.moduleId,
            lesson_id: target.lessonId,
            title: quizTitle.slice(0, 180),
            pass_threshold: 70,
            max_attempts: 3,
            questions,
          },
        },
      };
    }

    // 2. So sánh độ thịnh hành trong app
    if (q.includes('thịnh hành') || q.includes('so sánh') || q.includes('xếp hạng') || q.includes('hot') || q.includes('nổi bật')) {
      if (!appBenchmarks.length) {
        return {
          reply: `Hiện chưa có khóa học công khai nào được xuất bản trong ứng dụng để xếp hạng so sánh (bạn đang có ${myCourses.length} khóa học ở trạng thái nội bộ/nháp).`,
          provider: 'local-assistant-rules',
          suggested_courses: [],
          proposal: null,
        };
      }
      const normMsg = normalizeMatchText(input.message);
      const focused = myCourses.find(c => scoreTitleMatch(normMsg, c.title) > 0) ?? myCourses[0];
      const rankEntry = focused ? appBenchmarks.find(b => b.id === focused.id) : undefined;
      const topLines = appBenchmarks.slice(0, 5).map(
        b => `• Hạng #${b.trending_rank}: ${b.title}${b.is_mine ? ' (của bạn)' : ''} — ${b.enrollment_count} HV (tuần +${b.enrollments_week}), ${b.like_count} thích, ${b.avg_rating}★, điểm thịnh hành ${b.trending_score}`
      );
      const focusSummary = focused
        ? rankEntry
          ? `Khóa "${focused.title}" của bạn hiện xếp hạng #${rankEntry.trending_rank}/${appBenchmarks.length} khóa công khai trong app (điểm thịnh hành ${rankEntry.trending_score}, ${rankEntry.enrollment_count} học viên, +${rankEntry.enrollments_week} tuần này, ${rankEntry.like_count} thích, ${rankEntry.avg_rating}★).`
          : `Khóa "${focused.title}" của bạn đang ở trạng thái ${focused.status} nên chưa nằm trong bảng xếp hạng ${appBenchmarks.length} khóa công khai.`
        : '';
      return {
        reply: `${focusSummary ? `${focusSummary}\n\n` : ''}Top khóa học thịnh hành nhất hiện có trong ứng dụng:\n${topLines.join('\n')}`,
        provider: 'local-assistant-rules',
        suggested_courses: [],
        proposal: null,
      };
    }

    // 3. Tạo khóa học mới
    if (q.includes('khóa học') || q.includes('tạo khóa') || q.includes('giáo trình') || q.includes('đề cương') || docText) {
      const cleanTopic = input.message.replace(/hãy|giúp|tôi|tạo|một|khóa học|mới|về|chủ đề/gi, '').trim() || 'Khóa học chuyên sâu mới';
      const title = cleanTopic.length > 5 ? cleanTopic.charAt(0).toUpperCase() + cleanTopic.slice(1) : 'Khóa học Thực chiến Mới';
      const lines = docText.split('\n').map(l => l.trim()).filter(l => l.length > 5).slice(0, 6);
      const modules = lines.length >= 2
        ? lines.slice(0, 3).map((line, i) => ({
            title: `Chương ${i + 1}: ${line.slice(0, 80)}`,
            lessons: [`Bài ${i + 1}.1: Tổng quan ${line.slice(0, 60)}`, `Bài ${i + 1}.2: Thực hành áp dụng`],
          }))
        : [
            { title: `Chương 1: Nền tảng ${title}`, lessons: ['Bài 1.1: Giới thiệu tổng quan', 'Bài 1.2: Cài đặt & Khởi tạo'] },
            { title: `Chương 2: Thực hành ${title}`, lessons: ['Bài 2.1: Xây dựng tính năng cốt lõi', 'Bài 2.2: Tổng kết & Đánh giá'] },
          ];

      return {
        reply: `Tôi đã thiết kế khung khóa học "${title}" gồm ${modules.length} chương và ${modules.reduce((a, m) => a + m.lessons.length, 0)} bài học ở trạng thái Bản nháp. Nhấn "Xác nhận thực hiện" để khởi tạo tự động trong tài khoản của bạn.`,
        provider: 'local-assistant-rules',
        suggested_courses: [],
        proposal: {
          type: 'CREATE_COURSE' as const,
          summary: `Tạo khóa học nháp "${title}" (${modules.length} chương)`,
          payload: {
            title: title.slice(0, 180),
            description: docText ? docText.slice(0, 400) : `Khóa học hướng dẫn bài bản về ${title}, kết hợp lý thuyết và thực hành.`,
            tag: 'CNTT & Phần mềm',
            modules,
          },
        },
      };
    }

    return {
      reply: `Xin chào Giảng viên! Bạn hiện đang quản lý ${myCourses.length} khóa học. Tôi có thể giúp bạn:\n• Tạo khóa học mới kèm chương/bài giảng tự động\n• Tạo đề thi trắc nghiệm gắn đúng vào bài giảng cụ thể từ file import (.txt, .docx)\n• So sánh độ thịnh hành khóa học của bạn với các khóa khác trong app.`,
      provider: 'local-assistant-rules',
      suggested_courses: [],
      proposal: null,
    };
  }

  private async handleAdminChat(
    input: AssistantChatInputDto,
    attachmentText: string,
    historyMsgs: { role: 'user' | 'assistant'; content: string }[],
    p: Principal,
    signal?: AbortSignal
  ) {
    const users = await this.db.query('SELECT id, email, display_name, disabled FROM users ORDER BY created_at DESC LIMIT 30');
    const courses = await this.db.query(
      `SELECT c.id, c.title, c.status, c.is_locked, u.email AS owner_email,
              COALESCE(ROUND(AVG(f.rating)::numeric, 1), 0)::float AS avg_rating,
              COUNT(DISTINCT lk.user_id)::int AS like_count,
              (SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL) AS enrollment_count,
              ((SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id AND e.revoked_at IS NULL AND e.created_at >= now() - interval '7 days')
               + (SELECT count(*)::int FROM course_likes cl WHERE cl.course_id=c.id AND cl.created_at >= now() - interval '7 days')) AS enrollments_week
       FROM courses c
       JOIN users u ON u.id = c.owner_id
       LEFT JOIN course_feedback f ON f.course_id=c.id
       LEFT JOIN course_likes lk ON lk.course_id=c.id
       GROUP BY c.id, u.email
       ORDER BY enrollment_count DESC, c.created_at DESC
       LIMIT 25`
    );
    const [{ pending_complaints }] = await this.db.query("SELECT count(*)::int AS pending_complaints FROM course_complaints WHERE status='PENDING'");

    const systemPrompt = `Bạn là Trợ lý Quản trị Hệ thống trên LMS Iris hỗ trợ Admin (${p.email}).
Danh sách người dùng: ${JSON.stringify(users)}
Danh sách khóa học trong ứng dụng (kèm số lượng đăng ký, lượt thích, sao): ${JSON.stringify(courses)}
Số khiếu nại chờ xử lý: ${pending_complaints}

Nếu Admin hỏi so sánh độ thịnh hành giữa các khóa học, CHỈ sử dụng số liệu nội bộ ở trên.
Trả lời BẮT BUỘC theo JSON object:
{
  "reply": "Phản hồi tiếng Việt rõ ràng",
  "proposal": null | {
    "type": "CREATE_ANNOUNCEMENT" | "LOCK_USER" | "UNLOCK_USER" | "LOCK_COURSE" | "UNLOCK_COURSE",
    "summary": "Tóm tắt ngắn hành động",
    "payload": { ... }
  }
}
- CREATE_ANNOUNCEMENT: { "title": string, "message": string, "target_type": "ALL" | "STUDENT" | "INSTRUCTOR" }
- LOCK_USER / UNLOCK_USER: { "user_id": "uuid", "email": string, "display_name": string, "reason": string, "days": number | null }
- LOCK_COURSE / UNLOCK_COURSE: { "course_id": "uuid", "title": string, "reason": string, "days": number | null }`;

    try {
      const res = await generateAssistantCompletion(this.config, {
        systemPrompt,
        messages: [...historyMsgs.slice(-6), { role: 'user', content: `${input.message}${attachmentText}` }],
        jsonMode: true,
        signal,
      });
      const unwrapped = unwrapAssistantJson(res.text);
      return {
        reply: unwrapped.reply,
        provider: res.provider,
        suggested_courses: [],
        proposal: unwrapped.proposal,
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      return this.fallbackAdminProposal(input, users, courses, pending_complaints);
    }
  }

  private fallbackAdminProposal(
    input: AssistantChatInputDto,
    users: { id: string; email: string; display_name: string; disabled: boolean }[],
    courses: { id: string; title: string; is_locked: boolean }[],
    pendingComplaints: number
  ) {
    const q = input.message.toLowerCase();

    // 1. Tạo thông báo hệ thống
    if (q.includes('thông báo') || q.includes('gửi tin') || q.includes('nhắc nhở') || q.includes('bảo trì')) {
      const target = q.includes('giảng viên') ? 'INSTRUCTOR' : q.includes('học viên') || q.includes('sinh viên') ? 'STUDENT' : 'ALL';
      const content = input.attachment?.content ? input.attachment.content.slice(0, 600) : input.message;
      return {
        reply: `Tôi đã chuẩn bị mẫu thông báo toàn hệ thống gửi tới nhóm đối tượng "${target === 'ALL' ? 'Tất cả người dùng' : target}". Nhấn "Xác nhận thực hiện" để phát thông báo ngay.`,
        provider: 'local-assistant-rules',
        suggested_courses: [],
        proposal: {
          type: 'CREATE_ANNOUNCEMENT' as const,
          summary: `Phát thông báo (${target})`,
          payload: {
            title: 'Thông báo từ Quản trị viên hệ thống',
            message: content,
            target_type: target,
          },
        },
      };
    }

    // 2. Khóa / Mở khóa tài khoản theo email hoặc tên
    if (q.includes('tài khoản') || q.includes('người dùng') || q.includes('user') || q.includes('@')) {
      const matchedUser = users.find(u => q.includes(u.email.toLowerCase()) || q.includes(u.display_name.toLowerCase()));
      if (matchedUser) {
        const isUnlock = q.includes('mở khóa') || q.includes('mở lại');
        const type = isUnlock ? 'UNLOCK_USER' : 'LOCK_USER';
        return {
          reply: `Đã tìm thấy tài khoản "${matchedUser.display_name}" (${matchedUser.email}). Xác nhận bên dưới để ${isUnlock ? 'mở khóa' : 'khóa'} tài khoản này.`,
          provider: 'local-assistant-rules',
          suggested_courses: [],
          proposal: {
            type,
            summary: `${isUnlock ? 'Mở khóa' : 'Khóa'} tài khoản ${matchedUser.email}`,
            payload: {
              user_id: matchedUser.id,
              email: matchedUser.email,
              display_name: matchedUser.display_name,
              reason: isUnlock ? 'Mở khóa bởi Admin qua Trợ lý AI' : 'Vi phạm quy định hệ thống',
              days: null,
            },
          },
        };
      }
    }

    // 3. Khóa / Mở khóa khóa học
    if (q.includes('khóa học') || q.includes('khoa hoc')) {
      const matchedCourse = courses.find(c => q.includes(c.title.toLowerCase()));
      if (matchedCourse) {
        const isUnlock = q.includes('mở khóa') || q.includes('mở lại');
        const type = isUnlock ? 'UNLOCK_COURSE' : 'LOCK_COURSE';
        return {
          reply: `Đã tìm thấy khóa học "${matchedCourse.title}". Nhấn "Xác nhận thực hiện" để ${isUnlock ? 'mở khóa' : 'khóa'} khóa học này.`,
          provider: 'local-assistant-rules',
          suggested_courses: [],
          proposal: {
            type,
            summary: `${isUnlock ? 'Mở khóa' : 'Khóa'} khóa học "${matchedCourse.title}"`,
            payload: {
              course_id: matchedCourse.id,
              title: matchedCourse.title,
              reason: isUnlock ? 'Mở khóa sau rà soát' : 'Tạm khóa bởi Quản trị viên qua Trợ lý AI',
            },
          },
        };
      }
    }

    return {
      reply: `Hệ thống hiện có ${users.length} người dùng, ${courses.length} khóa học và ${pendingComplaints} khiếu nại đang chờ xử lý.\nTôi có thể giúp Admin thực hiện nhanh:\n• Phát thông báo (vd: "Gửi thông báo bảo trì hệ thống lúc 22h tối nay")\n• Khóa / mở khóa tài khoản (vd: "Khóa tài khoản student@lms.example")\n• Khóa / mở khóa khóa học theo tên.`,
      provider: 'local-assistant-rules',
      suggested_courses: [],
      proposal: null,
    };
  }

  async executeProposal(input: AssistantExecuteInputDto, p: Principal) {
    const payload = input.payload ?? {};
    let result: { success: boolean; message: string; resource_id?: string };

    if (input.type === 'CREATE_COURSE') {
      if (!p.roles.includes('INSTRUCTOR') && !p.roles.includes('ADMIN')) {
        throw new ForbiddenException('Chỉ giảng viên mới có quyền tạo khóa học.');
      }
      const title = String(payload.title || '').trim();
      if (!title) throw new BadRequestException('Thiếu tiêu đề khóa học.');
      const description = String(payload.description || '').trim();
      const tag = String(payload.tag || 'CNTT & Phần mềm').trim();
      const modules = Array.isArray(payload.modules) ? payload.modules as { title?: string; lessons?: string[] }[] : [];

      const courseId = await this.db.transaction(async tx => {
        const cId = randomUUID();
        await tx.query(
          "INSERT INTO courses(id, owner_id, title, description, status, tag, access_mode) VALUES($1, $2, $3, $4, 'DRAFT', $5, 'PUBLIC')",
          [cId, p.id, title.slice(0, 200), description.slice(0, 5000), tag]
        );
        for (let mIdx = 0; mIdx < modules.length; mIdx++) {
          const mod = modules[mIdx];
          const modTitle = String(mod.title || `Chương ${mIdx + 1}`).trim().slice(0, 200);
          const mId = randomUUID();
          await tx.query('INSERT INTO modules(id, course_id, title, position) VALUES($1, $2, $3, $4)', [mId, cId, modTitle, mIdx]);
          const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
          for (let lIdx = 0; lIdx < lessons.length; lIdx++) {
            const lTitle = String(lessons[lIdx] || `Bài ${lIdx + 1}`).trim().slice(0, 200);
            await tx.query('INSERT INTO lessons(id, module_id, title, position, required) VALUES($1, $2, $3, $4, true)', [randomUUID(), mId, lTitle, lIdx]);
          }
        }
        return cId;
      });
      result = { success: true, message: `Đã tạo khóa học nháp "${title}" thành công!`, resource_id: courseId };
    } else if (input.type === 'UPDATE_COURSE') {
      if (!p.roles.includes('INSTRUCTOR') && !p.roles.includes('ADMIN')) {
        throw new ForbiddenException('Chỉ giảng viên mới có quyền cập nhật khóa học.');
      }
      const courseId = String(payload.course_id || '').trim();
      if (!courseId) throw new BadRequestException('Thiếu ID khóa học cần chỉnh sửa.');
      const nextTitle = payload.title ? String(payload.title).trim().slice(0, 200) : undefined;
      const nextDesc = payload.description !== undefined ? String(payload.description).trim().slice(0, 5000) : undefined;
      const nextTag = payload.tag ? String(payload.tag).trim() : undefined;
      const addModules = Array.isArray(payload.add_modules)
        ? payload.add_modules as { title?: string; lessons?: string[] }[]
        : [];

      const updatedTitle = await this.db.transaction(async tx => {
        const [course] = await tx.query('SELECT id, owner_id, title, is_locked FROM courses WHERE id=$1 FOR UPDATE', [courseId]);
        if (!course) throw new NotFoundException('Không tìm thấy khóa học.');
        if (course.owner_id !== p.id && !p.roles.includes('ADMIN')) {
          throw new ForbiddenException('Bạn không có quyền chỉnh sửa khóa học của giảng viên khác.');
        }
        if (course.is_locked && !p.roles.includes('ADMIN')) {
          throw new ForbiddenException('Khóa học này đang bị Quản trị viên khóa. Không thể chỉnh sửa.');
        }

        if (nextTitle || nextDesc !== undefined || nextTag) {
          await tx.query(
            `UPDATE courses
             SET title = COALESCE($1, title),
                 description = COALESCE($2, description),
                 tag = COALESCE($3, tag),
                 updated_at = now()
             WHERE id = $4`,
            [nextTitle ?? null, nextDesc ?? null, nextTag ?? null, courseId]
          );
        }

        if (addModules.length > 0) {
          const [{ next_pos }] = await tx.query(
            'SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM modules WHERE course_id=$1',
            [courseId]
          );
          let modPos = Number(next_pos || 0);
          for (const mod of addModules) {
            const modTitle = String(mod.title || `Chương ${modPos + 1}`).trim().slice(0, 200);
            const mId = randomUUID();
            await tx.query('INSERT INTO modules(id, course_id, title, position) VALUES($1, $2, $3, $4)', [mId, courseId, modTitle, modPos++]);
            const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
            for (let lIdx = 0; lIdx < lessons.length; lIdx++) {
              const lTitle = String(lessons[lIdx] || `Bài ${lIdx + 1}`).trim().slice(0, 200);
              await tx.query('INSERT INTO lessons(id, module_id, title, position, required) VALUES($1, $2, $3, $4, true)', [randomUUID(), mId, lTitle, lIdx]);
            }
          }
        }
        return nextTitle || String(course.title);
      });
      result = { success: true, message: `Đã cập nhật khóa học "${updatedTitle}" thành công!`, resource_id: courseId };
    } else if (input.type === 'CREATE_QUIZ') {
      if (!p.roles.includes('INSTRUCTOR') && !p.roles.includes('ADMIN')) {
        throw new ForbiddenException('Chỉ giảng viên mới có quyền tạo bài kiểm tra.');
      }
      const courseId = String(payload.course_id || '').trim();
      if (!courseId) throw new BadRequestException('Vui lòng chọn khóa học để lưu bài kiểm tra.');
      const moduleId = payload.module_id ? String(payload.module_id).trim() : undefined;
      const lessonId = payload.lesson_id ? String(payload.lesson_id).trim() : undefined;
      const title = String(payload.title || 'Bài kiểm tra mới').trim();
      const questions = Array.isArray(payload.questions)
        ? payload.questions as { text?: string; options?: { text?: string; is_correct?: boolean }[] }[]
        : [];
      if (!questions.length) throw new BadRequestException('Đề thi chưa có câu hỏi.');

      const quiz = await this.learning.createQuiz(
        courseId,
        {
          title,
          required: true,
          pass_threshold: Number(payload.pass_threshold || 70),
          max_attempts: Math.min(3, Math.max(1, Number(payload.max_attempts || 3))),
          module_id: moduleId || null,
          lesson_id: lessonId || null,
          questions: questions.map(q => ({
            text: String(q.text || 'Câu hỏi').trim(),
            question_type: 'MULTIPLE_CHOICE',
            options: (q.options ?? []).map(o => ({
              text: String(o.text || 'Lựa chọn').trim(),
              is_correct: Boolean(o.is_correct),
            })),
          })),
        },
        p
      );
      result = { success: true, message: `Đã tạo bài kiểm tra "${title}" (${questions.length} câu hỏi)!`, resource_id: quiz.id };
    } else if (input.type === 'CREATE_ANNOUNCEMENT') {
      if (!p.roles.includes('ADMIN')) throw new ForbiddenException('Cần quyền Quản trị viên.');
      const title = String(payload.title || 'Thông báo hệ thống').trim().slice(0, 200);
      const message = String(payload.message || '').trim();
      const targetType = ['ALL', 'INSTRUCTOR', 'STUDENT'].includes(String(payload.target_type))
        ? String(payload.target_type)
        : 'ALL';
      if (!message) throw new BadRequestException('Thiếu nội dung thông báo.');
      const id = randomUUID();
      await this.db.query(
        'INSERT INTO announcements(id, title, message, target_type, created_by) VALUES($1, $2, $3, $4, $5)',
        [id, title, message, targetType, p.id]
      );
      await this.db.query('INSERT INTO audit_logs(id, actor_id, action, resource_id) VALUES($1, $2, $3, $4)', [randomUUID(), p.id, 'ASSISTANT_ANNOUNCEMENT', id]);
      result = { success: true, message: `Đã phát thông báo "${title}" tới ${targetType}.`, resource_id: id };
    } else if (input.type === 'LOCK_USER' || input.type === 'UNLOCK_USER') {
      if (!p.roles.includes('ADMIN')) throw new ForbiddenException('Cần quyền Quản trị viên.');
      const userId = String(payload.user_id || '').trim();
      if (!userId) throw new BadRequestException('Thiếu ID tài khoản.');
      if (userId === p.id) throw new ForbiddenException('Không thể tự khóa tài khoản quản trị đang đăng nhập.');
      const lock = input.type === 'LOCK_USER';
      const reason = lock ? String(payload.reason || 'Khóa bởi Admin qua Trợ lý AI') : null;
      await this.db.transaction(async tx => {
        const res = await tx.query('UPDATE users SET disabled=$1, disabled_reason=$2, disabled_from=NULL, disabled_until=NULL WHERE id=$3 RETURNING id', [lock, reason, userId]);
        if (!res[0]?.length && !res[0]?.id) throw new NotFoundException('Không tìm thấy tài khoản.');
        if (lock) await tx.query('UPDATE sessions SET revoked_at=COALESCE(revoked_at, now()) WHERE user_id=$1', [userId]);
        await tx.query('INSERT INTO audit_logs(id, actor_id, action, resource_id) VALUES($1, $2, $3, $4)', [randomUUID(), p.id, lock ? 'ASSISTANT_LOCK_USER' : 'ASSISTANT_UNLOCK_USER', userId]);
      });
      result = { success: true, message: `Đã ${lock ? 'khóa' : 'mở khóa'} tài khoản thành công.`, resource_id: userId };
    } else if (input.type === 'LOCK_COURSE' || input.type === 'UNLOCK_COURSE') {
      if (!p.roles.includes('ADMIN')) throw new ForbiddenException('Cần quyền Quản trị viên.');
      const courseId = String(payload.course_id || '').trim();
      if (!courseId) throw new BadRequestException('Thiếu ID khóa học.');
      const lock = input.type === 'LOCK_COURSE';
      const reason = lock ? String(payload.reason || 'Tạm khóa bởi Quản trị viên') : null;
      const [c] = await this.db.query('SELECT id, title FROM courses WHERE id=$1', [courseId]);
      if (!c) throw new NotFoundException('Không tìm thấy khóa học.');
      if (lock) {
        await this.db.query("UPDATE courses SET is_locked=TRUE, status='ARCHIVED', locked_at=now(), locked_reason=$1, locked_by=$2, updated_at=now() WHERE id=$3", [reason, p.id, courseId]);
      } else {
        await this.db.query("UPDATE courses SET is_locked=FALSE, status='PUBLISHED', locked_at=NULL, scheduled_until=NULL, locked_reason=NULL, locked_by=NULL, updated_at=now() WHERE id=$1", [courseId]);
      }
      await this.db.query('INSERT INTO audit_logs(id, actor_id, action, resource_id) VALUES($1, $2, $3, $4)', [randomUUID(), p.id, lock ? 'ASSISTANT_LOCK_COURSE' : 'ASSISTANT_UNLOCK_COURSE', courseId]);
      result = { success: true, message: `Đã ${lock ? 'khóa' : 'mở khóa'} khóa học "${c.title}".`, resource_id: courseId };
    } else {
      throw new BadRequestException('Loại hành động không được hỗ trợ.');
    }

    if (input.message_id) {
      await this.db.query(
        `UPDATE assistant_messages m
         SET executed_message = $1
         FROM assistant_conversations c
         WHERE m.conversation_id = c.id AND m.id = $2 AND c.user_id = $3`,
        [result.message, input.message_id, p.id]
      );
    }

    return result;
  }
}
