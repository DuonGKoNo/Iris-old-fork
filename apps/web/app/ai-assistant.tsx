'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { components } from '@lms/api-client';
import { session } from './session';

type Course = components['schemas']['CourseDto'];
type SuggestedCourse = components['schemas']['AssistantSuggestedCourseDto'];
type Proposal = components['schemas']['AssistantProposalDto'];
type ConversationSummary = components['schemas']['AssistantConversationSummaryDto'];

interface ChatEntry {
  id: string;
  persisted?: boolean;
  role: 'user' | 'assistant';
  text: string;
  attachmentName?: string;
  provider?: string;
  suggested_courses?: SuggestedCourse[];
  proposal?: Proposal | null;
  executedMessage?: string;
}

const QUICK_PROMPTS: Record<'STUDENT' | 'INSTRUCTOR' | 'ADMIN', { label: string; prompt: string }[]> = {
  STUDENT: [
    {
      label: 'Đề xuất khóa học',
      prompt: 'Đề xuất khóa học phù hợp với tôi hiện nay',
    },
    {
      label: 'So sánh thịnh hành trong app',
      prompt: 'So sánh các khóa học thịnh hành nhất hiện nay trong ứng dụng',
    },
    {
      label: 'Theo dõi tiến độ',
      prompt: 'Tổng hợp tiến độ học các khóa tôi đã đăng ký',
    },
    {
      label: 'Lập kế hoạch 7 ngày',
      prompt: 'Lập kế hoạch học tập hiệu quả trong 7 ngày tới',
    },
  ],
  INSTRUCTOR: [
    {
      label: 'Tạo trắc nghiệm theo bài giảng',
      prompt: 'Tạo bài kiểm tra trắc nghiệm gắn đúng vào bài giảng từ tài liệu tôi đính kèm',
    },
    {
      label: 'So sánh độ thịnh hành trong app',
      prompt: 'So sánh độ thịnh hành khóa học của tôi so với các khóa học khác trong app',
    },
    {
      label: 'Tạo khóa học mới',
      prompt: 'Tạo khóa học mới về Lập trình TypeScript thực chiến',
    },
    {
      label: 'Thiết kế đề cương 3 chương',
      prompt: 'Thiết kế đề cương khóa học Next.js và NestJS gồm 3 chương',
    },
  ],
  ADMIN: [
    {
      label: 'Phát thông báo bảo trì',
      prompt: 'Gửi thông báo bảo trì hệ thống lúc 22h tối nay tới tất cả người dùng',
    },
    {
      label: 'Kiểm tra hệ thống & khiếu nại',
      prompt: 'Kiểm tra trạng thái hệ thống và khiếu nại chờ xử lý',
    },
    {
      label: 'So sánh khóa học nổi bật',
      prompt: 'Thống kê và so sánh các khóa học đang thu hút nhiều học viên nhất trong app',
    },
    {
      label: 'Khóa tài khoản vi phạm',
      prompt: 'Khóa tài khoản student@lms.example vì vi phạm nội quy',
    },
  ],
};

const ROLE_LABELS: Record<'STUDENT' | 'INSTRUCTOR' | 'ADMIN', { title: string; badge: string; desc: string }> = {
  STUDENT: {
    title: 'Trợ lý Học viên',
    badge: 'Học viên',
    desc: 'Đề xuất khóa học, so sánh độ thịnh hành trong ứng dụng, theo dõi tiến độ và giải thích tài liệu.',
  },
  INSTRUCTOR: {
    title: 'Trợ lý Giảng viên',
    badge: 'Giảng viên',
    desc: 'Tạo khóa học nháp, sinh đề trắc nghiệm gắn đúng bài giảng từ file import và so sánh xếp hạng khóa học trong app.',
  },
  ADMIN: {
    title: 'Trợ lý Quản trị viên',
    badge: 'Quản trị viên',
    desc: 'Soạn & phát thông báo toàn hệ thống, khóa/mở khóa tài khoản hoặc khóa học theo yêu cầu.',
  },
};

function SparkleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ProposalPreview({ proposal, courses }: { proposal: Proposal; courses: Course[] }) {
  const payload = (proposal.payload ?? {}) as Record<string, unknown>;

  if (proposal.type === 'CREATE_QUIZ') {
    const title = String(payload.title || 'Bài kiểm tra mới');
    const passThreshold = Number(payload.pass_threshold || 70);
    const maxAttempts = Number(payload.max_attempts || 3);
    const questions = Array.isArray(payload.questions)
      ? (payload.questions as { text?: string; options?: { text?: string; is_correct?: boolean }[] }[])
      : [];

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
          }}
        >
          <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
            {questions.length} câu hỏi · Điểm đạt: {passThreshold}% · Tối đa {maxAttempts} lượt làm
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
          {questions.map((q, qIdx) => (
            <div
              key={qIdx}
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Câu {qIdx + 1}: {String(q.text || '')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {(q.options ?? []).map((opt, oIdx) => {
                  const letter = String.fromCharCode(65 + oIdx);
                  const isCorrect = Boolean(opt.is_correct);
                  return (
                    <div
                      key={oIdx}
                      style={{
                        fontSize: '12.5px',
                        padding: '5px 8px',
                        borderRadius: '6px',
                        background: isCorrect ? 'var(--green-light)' : 'var(--bg-elevated)',
                        color: isCorrect ? 'var(--green)' : 'var(--text-secondary)',
                        border: `1px solid ${isCorrect ? 'var(--green)' : 'transparent'}`,
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <span>
                        <strong>{letter}.</strong> {String(opt.text || '')}
                      </span>
                      {isCorrect && <strong style={{ flexShrink: 0 }}>✓ Đáp án đúng</strong>}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (proposal.type === 'CREATE_COURSE') {
    const title = String(payload.title || 'Khóa học mới');
    const tag = String(payload.tag || 'CNTT & Phần mềm');
    const desc = String(payload.description || '');
    const modules = Array.isArray(payload.modules)
      ? (payload.modules as { title?: string; lessons?: string[] }[])
      : [];

    return (
      <div
        style={{
          padding: '12px',
          borderRadius: '10px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div>
          <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</div>
          <div style={{ fontSize: '12px', color: 'var(--green)', fontWeight: 600, marginTop: '2px' }}>
            Chủ đề: {tag} · {modules.length} chương
          </div>
          {desc && (
            <p style={{ margin: '6px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {desc}
            </p>
          )}
        </div>
        {modules.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
            {modules.map((mod, idx) => (
              <div
                key={idx}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: 'var(--bg-elevated)',
                  fontSize: '12.5px',
                }}
              >
                <strong style={{ color: 'var(--text-primary)' }}>{mod.title || `Chương ${idx + 1}`}</strong>
                {Array.isArray(mod.lessons) && mod.lessons.length > 0 && (
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px', color: 'var(--text-secondary)' }}>
                    {mod.lessons.map((l, lIdx) => (
                      <li key={lIdx}>{l}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (proposal.type === 'UPDATE_COURSE') {
    const courseId = String(payload.course_id || '');
    const targetCourse = courses.find(c => c.id === courseId);
    const nextTitle = payload.title ? String(payload.title) : '';
    const nextTag = payload.tag ? String(payload.tag) : '';
    const nextDesc = payload.description ? String(payload.description) : '';
    const addModules = Array.isArray(payload.add_modules)
      ? (payload.add_modules as { title?: string; lessons?: string[] }[])
      : [];

    return (
      <div
        style={{
          padding: '12px',
          borderRadius: '10px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          fontSize: '13px',
          color: 'var(--text-secondary)',
        }}
      >
        <div>
          Khóa học cần cập nhật:{' '}
          <strong style={{ color: 'var(--text-primary)' }}>{targetCourse?.title || courseId || 'Khóa học hiện tại'}</strong>
        </div>
        {nextTitle && (
          <div>
            Tên mới: <strong style={{ color: 'var(--text-primary)' }}>{nextTitle}</strong>
          </div>
        )}
        {nextTag && (
          <div>
            Chủ đề mới: <strong>{nextTag}</strong>
          </div>
        )}
        {nextDesc && <div>Mô tả mới: {nextDesc}</div>}
        {addModules.length > 0 && (
          <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <strong style={{ color: 'var(--green)', fontSize: '12px' }}>Nội dung bổ sung:</strong>
            {addModules.map((mod, idx) => (
              <div key={idx} style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--bg-elevated)', fontSize: '12px' }}>
                <strong>{mod.title || `Chương mới ${idx + 1}`}</strong>
                {Array.isArray(mod.lessons) && mod.lessons.length > 0 && (
                  <div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>
                    Bài học: {mod.lessons.join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (proposal.type === 'CREATE_ANNOUNCEMENT') {
    const targetMap: Record<string, string> = {
      ALL: 'Tất cả người dùng',
      STUDENT: 'Học viên',
      INSTRUCTOR: 'Giảng viên',
    };
    const target = String(payload.target_type || 'ALL');
    return (
      <div
        style={{
          padding: '12px',
          borderRadius: '10px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '13.5px', color: 'var(--text-primary)' }}>{String(payload.title || 'Thông báo hệ thống')}</strong>
          <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '99px', background: 'var(--green-light)', color: 'var(--green)' }}>
            Gửi tới: {targetMap[target] || target}
          </span>
        </div>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
          {String(payload.message || '')}
        </p>
      </div>
    );
  }

  if (proposal.type === 'LOCK_USER' || proposal.type === 'UNLOCK_USER') {
    const isUnlock = proposal.type === 'UNLOCK_USER';
    return (
      <div
        style={{
          padding: '10px 12px',
          borderRadius: '10px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-color)',
          fontSize: '13px',
          color: 'var(--text-secondary)',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div>
          Thao tác: <strong style={{ color: isUnlock ? 'var(--green)' : '#dc2626' }}>{isUnlock ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}</strong>
        </div>
        <div>
          Người dùng: <strong style={{ color: 'var(--text-primary)' }}>{String(payload.display_name || '')}</strong> ({String(payload.email || '')})
        </div>
        {Boolean(payload.reason) && <div>Lý do: {String(payload.reason)}</div>}
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: '10px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        fontSize: '13px',
        color: 'var(--text-secondary)',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
      }}
    >
      <div>
        Khóa học: <strong style={{ color: 'var(--text-primary)' }}>{String(payload.title || '')}</strong>
      </div>
      {Boolean(payload.reason) && <div>Lý do: {String(payload.reason)}</div>}
    </div>
  );
}

export function AiAssistant({
  roleMode,
  courses,
  onOpenCourseById,
  onCoursesChanged,
}: {
  roleMode: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN';
  courses: Course[];
  onOpenCourseById?: (courseId: string) => void;
  onCoursesChanged?: () => void;
}) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [editingActiveTitle, setEditingActiveTitle] = useState(false);
  const [editingTitleValue, setEditingTitleValue] = useState('');
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renamingConvValue, setRenamingConvValue] = useState('');

  const [showHistory, setShowHistory] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<{ name: string; content: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [quizTargetCourse, setQuizTargetCourse] = useState<Record<string, string>>({});
  const [quizTargetModule, setQuizTargetModule] = useState<Record<string, string>>({});
  const [quizTargetLesson, setQuizTargetLesson] = useState<Record<string, string>>({});
  const [modulesByCourse, setModulesByCourse] = useState<Record<string, { id: string; title: string }[]>>({});
  const [lessonsByCourse, setLessonsByCourse] = useState<Record<string, { id: string; module_id: string; title: string }[]>>({});

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeConversation = conversations.find(c => c.id === conversationId);
  const currentSessionTitle = activeConversation?.title || draftTitle || 'Phiên trò chuyện mới';

  const loadConversations = useCallback(async () => {
    try {
      const res = await session.api.GET('/api/v1/assistant/conversations', {
        params: { query: { role_mode: roleMode } },
      });
      if (res.data) {
        setConversations(res.data);
      }
    } catch {
      // ignore
    }
  }, [roleMode]);

  useEffect(() => {
    setConversationId(null);
    setDraftTitle('');
    setEditingActiveTitle(false);
    setMessages([]);
    setStatusMsg('');
    void loadConversations();
  }, [roleMode, loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, busy]);

  function resetTextareaHeight() {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }

  function autoResizeTextarea(el: HTMLTextAreaElement) {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }

  const ensureCourseStructureLoaded = useCallback(async (courseId: string) => {
    if (!courseId) return;
    if (!modulesByCourse[courseId]) {
      const res = await session.api.GET('/api/v1/courses/{id}/modules', {
        params: { path: { id: courseId } },
      });
      if (res.data) {
        setModulesByCourse(prev => ({ ...prev, [courseId]: res.data!.map(m => ({ id: m.id, title: m.title })) }));
      }
    }
    if (!lessonsByCourse[courseId]) {
      const res = await session.api.GET('/api/v1/courses/{id}/lessons', {
        params: { path: { id: courseId } },
      });
      if (res.data) {
        setLessonsByCourse(prev => ({
          ...prev,
          [courseId]: res.data!.map(l => ({ id: l.id, module_id: l.module_id, title: l.title })),
        }));
      }
    }
  }, [modulesByCourse, lessonsByCourse]);

  function hydrateQuizTargets(msgId: string, proposal?: Proposal | null) {
    if (proposal?.type !== 'CREATE_QUIZ' || !proposal?.payload) return;
    const cId = proposal.payload.course_id ? String(proposal.payload.course_id) : '';
    const mId = proposal.payload.module_id ? String(proposal.payload.module_id) : '';
    const lId = proposal.payload.lesson_id ? String(proposal.payload.lesson_id) : '';
    if (cId) {
      setQuizTargetCourse(prev => ({ ...prev, [msgId]: cId }));
      void ensureCourseStructureLoaded(cId);
    }
    if (mId) setQuizTargetModule(prev => ({ ...prev, [msgId]: mId }));
    if (lId) setQuizTargetLesson(prev => ({ ...prev, [msgId]: lId }));
  }

  async function saveTitleForSession(targetId: string | null, nextTitle: string) {
    const clean = nextTitle.trim();
    if (!clean) {
      setStatusMsg('Tên phiên không được để trống.');
      return false;
    }
    if (!targetId) {
      setDraftTitle(clean);
      setEditingActiveTitle(false);
      return true;
    }
    try {
      const res = await session.api.PATCH('/api/v1/assistant/conversations/{id}', {
        params: { path: { id: targetId } },
        body: { title: clean },
      });
      if (res.error) throw new Error(res.error.message || 'Không đổi được tên phiên.');
      if (res.data) {
        setConversations(prev => prev.map(c => (c.id === targetId ? res.data! : c)));
      }
      setEditingActiveTitle(false);
      setRenamingConvId(null);
      return true;
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Lỗi đổi tên phiên.');
      return false;
    }
  }

  async function openConversation(id: string) {
    if (busy) return;
    setLoadingHistory(true);
    setStatusMsg('');
    try {
      const res = await session.api.GET('/api/v1/assistant/conversations/{id}', {
        params: { path: { id } },
      });
      if (res.data) {
        setConversationId(res.data.id);
        setDraftTitle('');
        setEditingActiveTitle(false);
        const mapped: ChatEntry[] = res.data.messages.map(m => {
          hydrateQuizTargets(m.id, m.proposal ?? null);
          return {
            id: m.id,
            persisted: true,
            role: m.role,
            text: m.text,
            attachmentName: m.attachment_name ?? undefined,
            provider: m.provider ?? undefined,
            suggested_courses: m.suggested_courses ?? [],
            proposal: m.proposal ?? null,
            executedMessage: m.executed_message ?? undefined,
          };
        });
        setMessages(mapped);
        setShowHistory(false);
      } else {
        setStatusMsg(res.error?.message || 'Không tải được phiên trò chuyện.');
      }
    } catch {
      setStatusMsg('Lỗi tải lịch sử trò chuyện.');
    } finally {
      setLoadingHistory(false);
    }
  }

  async function removeConversation(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await session.api.DELETE('/api/v1/assistant/conversations/{id}', {
        params: { path: { id } },
      });
      setConversations(prev => prev.filter(c => c.id !== id));
      if (conversationId === id) {
        setConversationId(null);
        setDraftTitle('');
        setMessages([]);
      }
    } catch {
      setStatusMsg('Không thể xóa phiên trò chuyện.');
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMsg('');
    if (file.size > 5 * 1024 * 1024) {
      setStatusMsg('Tệp đính kèm tối đa 5 MB.');
      return;
    }
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.docx')) {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const base64 = btoa(binary);
        const res = await session.api.POST('/api/v1/assistant/extract-file', {
          body: { name: file.name, base64 },
        });
        if (res.data) {
          setAttachment({ name: res.data.name, content: res.data.content });
        } else {
          setStatusMsg(res.error?.message ?? 'Không trích xuất được nội dung file .docx.');
        }
      } else {
        const text = await file.text();
        setAttachment({ name: file.name, content: text.slice(0, 50000) });
      }
    } catch {
      setStatusMsg('Không đọc được tệp đã chọn.');
    }
  }

  async function sendMessage(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || busy) return;

    const currentAttachment = attachment;
    const userMsg: ChatEntry = {
      id: crypto.randomUUID(),
      role: 'user',
      text,
      attachmentName: currentAttachment?.name,
    };

    const historySnapshot = messages
      .slice(-8)
      .map(m => ({ role: m.role, content: m.text.slice(0, 2000) }));

    setMessages(prev => [...prev, userMsg]);
    if (!overrideText) {
      setInput('');
      resetTextareaHeight();
    }
    setAttachment(null);
    setBusy(true);
    setStatusMsg('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { data, error } = await session.api.POST('/api/v1/assistant/chat', {
        signal: controller.signal,
        body: {
          ...(conversationId ? { conversation_id: conversationId } : {}),
          ...(!conversationId && draftTitle.trim() ? { conversation_title: draftTitle.trim() } : {}),
          message: text,
          role_mode: roleMode,
          history: historySnapshot,
          ...(currentAttachment ? { attachment: currentAttachment } : {}),
        },
      });

      if (!data) {
        throw new Error(error?.message || 'Trợ lý AI tạm chưa phản hồi được.');
      }

      setConversationId(data.conversation_id);
      setDraftTitle('');
      const msgId = data.message_id || crypto.randomUUID();
      hydrateQuizTargets(msgId, data.proposal ?? null);

      setMessages(prev => [
        ...prev,
        {
          id: msgId,
          persisted: Boolean(data.message_id),
          role: 'assistant',
          text: String(data.reply || ''),
          provider: data.provider,
          suggested_courses: data.suggested_courses ?? [],
          proposal: data.proposal ?? null,
        },
      ]);
      void loadConversations();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setMessages(prev => [
          ...prev,
          { id: crypto.randomUUID(), role: 'assistant', text: 'Đã dừng phản hồi theo yêu cầu của bạn.' },
        ]);
      } else {
        setStatusMsg(err instanceof Error ? err.message : 'Lỗi kết nối trợ lý AI.');
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleNewChat() {
    if (busy) abortRef.current?.abort();
    setConversationId(null);
    setDraftTitle('');
    setEditingActiveTitle(false);
    setMessages([]);
    setAttachment(null);
    setStatusMsg('');
  }

  async function executeProposal(msg: ChatEntry) {
    if (!msg.proposal || executingId) return;
    setExecutingId(msg.id);
    setStatusMsg('');
    try {
      const payload = { ...msg.proposal.payload };
      if (msg.proposal.type === 'CREATE_QUIZ') {
        const chosenCourse = quizTargetCourse[msg.id] || String(payload.course_id || '');
        const chosenModule = quizTargetModule[msg.id] || String(payload.module_id || '');
        const chosenLesson = quizTargetLesson[msg.id] || String(payload.lesson_id || '');
        if (!chosenCourse) {
          setStatusMsg('Vui lòng chọn khóa học để lưu bài kiểm tra.');
          setExecutingId(null);
          return;
        }
        payload.course_id = chosenCourse;
        if (chosenModule) payload.module_id = chosenModule;
        else delete payload.module_id;
        if (chosenLesson) payload.lesson_id = chosenLesson;
        else delete payload.lesson_id;
      }

      const res = await session.api.POST('/api/v1/assistant/execute', {
        body: {
          ...(msg.persisted ? { message_id: msg.id } : {}),
          type: msg.proposal.type,
          payload,
        },
      });
      if (res.error) throw new Error(res.error.message || 'Thực thi thất bại.');
      const doneMsg = res.data?.message || 'Đã thực thi hành động thành công!';
      setMessages(prev => prev.map(m => (m.id === msg.id ? { ...m, executedMessage: doneMsg } : m)));
      onCoursesChanged?.();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Không thể thực hiện thao tác.');
    } finally {
      setExecutingId(null);
    }
  }

  return (
    <section
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: 'calc(100vh - 120px)',
        minHeight: '520px',
        maxWidth: '880px',
        margin: '0 auto',
        gap: '10px',
      }}
    >
      {/* Compact Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '6px 4px',
          borderBottom: '1px solid var(--border-color)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, #10b981, #047857)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <SparkleIcon size={16} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '15px', color: 'var(--text-primary)' }}>
              {ROLE_LABELS[roleMode].title}
            </strong>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '99px',
                background: 'var(--green-light)',
                color: 'var(--green)',
                border: '1px solid var(--green)',
              }}
            >
              {ROLE_LABELS[roleMode].badge}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className="secondary"
            onClick={() => setShowHistory(v => !v)}
            style={{
              padding: '6px 12px',
              fontSize: '12px',
              borderRadius: '99px',
              borderColor: showHistory ? 'var(--green)' : undefined,
              color: showHistory ? 'var(--green)' : undefined,
            }}
          >
            {showHistory ? 'Ẩn lịch sử' : 'Lịch sử chat'}
            {conversations.length > 0 ? ` · ${conversations.length}` : ''}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              className="secondary"
              onClick={handleNewChat}
              style={{ padding: '6px 12px', fontSize: '12px', borderRadius: '99px' }}
            >
              + Cuộc trò chuyện mới
            </button>
          )}
        </div>
      </div>

      {/* Session Title / Rename Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '6px 12px',
          borderRadius: '10px',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-color)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        {editingActiveTitle ? (
          <form
            style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}
            onSubmit={e => {
              e.preventDefault();
              void saveTitleForSession(conversationId, editingTitleValue);
            }}
          >
            <input
              type="text"
              value={editingTitleValue}
              onChange={e => setEditingTitleValue(e.target.value)}
              maxLength={120}
              placeholder="Nhập tên phiên trò chuyện…"
              autoFocus
              style={{
                flex: 1,
                height: '32px',
                padding: '0 10px',
                borderRadius: '8px',
                border: '1px solid var(--green)',
                background: 'var(--input-bg)',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            />
            <button type="submit" className="primary" style={{ padding: '6px 12px', fontSize: '12px', borderRadius: '8px' }}>
              Lưu tên
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setEditingActiveTitle(false)}
              style={{ padding: '6px 10px', fontSize: '12px', borderRadius: '8px' }}
            >
              Hủy
            </button>
          </form>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', flexShrink: 0 }}>Tên phiên:</span>
              <strong
                style={{
                  fontSize: '13px',
                  color: 'var(--text-primary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {currentSessionTitle}
              </strong>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setEditingTitleValue(activeConversation?.title || draftTitle || '');
                setEditingActiveTitle(true);
              }}
              style={{ fontSize: '12px', fontWeight: 600, color: 'var(--green)', padding: '2px 8px' }}
            >
              {conversationId || draftTitle ? 'Đổi tên phiên' : 'Đặt tên phiên'}
            </button>
          </>
        )}
      </div>

      {/* Collapsible Persistent History Panel */}
      {showHistory && (
        <div
          style={{
            padding: '12px',
            borderRadius: '14px',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-color)',
            maxHeight: '240px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Các phiên trò chuyện gần đây ({ROLE_LABELS[roleMode].badge})
            </span>
            {loadingHistory && <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Đang tải…</span>}
          </div>

          {conversations.length === 0 ? (
            <p style={{ margin: '4px 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
              Chưa có cuộc trò chuyện nào được lưu ở chế độ này.
            </p>
          ) : (
            conversations.map(conv => {
              const active = conv.id === conversationId;
              const isRenaming = renamingConvId === conv.id;
              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    if (!isRenaming) void openConversation(conv.id);
                  }}
                  role="button"
                  tabIndex={0}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    cursor: isRenaming ? 'default' : 'pointer',
                    background: active ? 'var(--green-light)' : 'var(--bg-surface)',
                    border: `1px solid ${active ? 'var(--green)' : 'var(--border-color)'}`,
                  }}
                >
                  {isRenaming ? (
                    <form
                      style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%' }}
                      onClick={e => e.stopPropagation()}
                      onSubmit={e => {
                        e.preventDefault();
                        void saveTitleForSession(conv.id, renamingConvValue);
                      }}
                    >
                      <input
                        type="text"
                        value={renamingConvValue}
                        onChange={e => setRenamingConvValue(e.target.value)}
                        maxLength={120}
                        autoFocus
                        style={{
                          flex: 1,
                          height: '30px',
                          padding: '0 8px',
                          borderRadius: '6px',
                          border: '1px solid var(--green)',
                          background: 'var(--input-bg)',
                          color: 'var(--text-primary)',
                          fontSize: '12.5px',
                        }}
                      />
                      <button type="submit" className="primary" style={{ padding: '4px 10px', fontSize: '11.5px', borderRadius: '6px' }}>
                        Lưu
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setRenamingConvId(null)}
                        style={{ padding: '4px 8px', fontSize: '11.5px', borderRadius: '6px' }}
                      >
                        Hủy
                      </button>
                    </form>
                  ) : (
                    <>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: '13px',
                            fontWeight: active ? 700 : 600,
                            color: 'var(--text-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {conv.title}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {new Date(conv.updated_at).toLocaleString('vi-VN')} · {conv.message_count} tin nhắn
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setRenamingConvId(conv.id);
                            setRenamingConvValue(conv.title);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--green)',
                            cursor: 'pointer',
                            fontSize: '12px',
                            padding: '2px 6px',
                            fontWeight: 600,
                          }}
                        >
                          Đổi tên
                        </button>
                        <button
                          type="button"
                          onClick={e => void removeConversation(conv.id, e)}
                          title="Xóa phiên chat này"
                          aria-label="Xóa phiên chat"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#dc2626',
                            cursor: 'pointer',
                            fontSize: '15px',
                            padding: '2px 6px',
                            fontWeight: 700,
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {statusMsg && (
        <p className="notice" style={{ margin: 0, flexShrink: 0 }}>
          {statusMsg}
        </p>
      )}

      {/* Main Chat Area */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '8px 4px',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {messages.length === 0 ? (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px 12px',
              textAlign: 'center',
              gap: '24px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', maxWidth: '580px' }}>
              <div
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '16px',
                  background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 8px 24px rgba(16, 185, 129, 0.25)',
                }}
              >
                <SparkleIcon size={26} />
              </div>
              <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
                Xin chào! Tôi có thể giúp gì hôm nay?
              </h1>
              <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: 'var(--text-muted)' }}>
                {ROLE_LABELS[roleMode].desc}
              </p>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '10px',
                width: '100%',
                maxWidth: '680px',
              }}
            >
              {QUICK_PROMPTS[roleMode].map(item => (
                <button
                  key={item.prompt}
                  type="button"
                  disabled={busy}
                  onClick={() => void sendMessage(item.prompt)}
                  style={{
                    textAlign: 'left',
                    padding: '14px 16px',
                    borderRadius: '14px',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--green)' }}>
                    {item.label}
                  </span>
                  <span style={{ fontSize: '13px', lineHeight: 1.45, color: 'var(--text-secondary)' }}>
                    {item.prompt}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '12px' }}>
            {messages.map(m =>
              m.role === 'user' ? (
                <div
                  key={m.id}
                  style={{
                    alignSelf: 'flex-end',
                    maxWidth: '78%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-end',
                    gap: '6px',
                  }}
                >
                  {m.attachmentName && (
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '4px 10px',
                        borderRadius: '99px',
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Tệp: {m.attachmentName}
                    </span>
                  )}
                  <div
                    style={{
                      padding: '12px 16px',
                      borderRadius: '20px 20px 6px 20px',
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      fontSize: '14.5px',
                      lineHeight: 1.6,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {m.text}
                  </div>
                </div>
              ) : (
                <div
                  key={m.id}
                  style={{
                    alignSelf: 'flex-start',
                    width: '100%',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '14px',
                  }}
                >
                  <div
                    style={{
                      width: '30px',
                      height: '30px',
                      borderRadius: '99px',
                      background: 'linear-gradient(135deg, #10b981, #047857)',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '2px',
                    }}
                  >
                    <SparkleIcon size={15} />
                  </div>

                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div
                      style={{
                        whiteSpace: 'pre-wrap',
                        fontSize: '15px',
                        lineHeight: 1.7,
                        color: 'var(--text-primary)',
                      }}
                    >
                      {m.text}
                    </div>

                    {/* Student suggested courses */}
                    {m.suggested_courses && m.suggested_courses.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {m.suggested_courses.map(sc => (
                          <div
                            key={sc.id}
                            style={{
                              padding: '12px 14px',
                              borderRadius: '12px',
                              background: 'var(--bg-elevated)',
                              border: '1px solid var(--border-color)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '12px',
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ fontSize: '14px', display: 'block', color: 'var(--text-primary)' }}>
                                {sc.title}
                              </strong>
                              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                {sc.tag} · {sc.avg_rating > 0 ? `${sc.avg_rating} ★` : 'Mới'} ·{' '}
                                {sc.user_enrolled ? 'Đã đăng ký' : 'Chưa đăng ký'}
                              </span>
                            </div>
                            {onOpenCourseById && (
                              <button
                                type="button"
                                className="primary"
                                style={{ padding: '7px 14px', fontSize: '12px', borderRadius: '99px', flexShrink: 0 }}
                                onClick={() => onOpenCourseById(sc.id)}
                              >
                                Mở khóa học
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Instructor / Admin Action Proposal (Human-friendly Preview) */}
                    {m.proposal && (
                      <div
                        style={{
                          padding: '14px',
                          borderRadius: '14px',
                          background: 'var(--bg-elevated)',
                          border: '1px solid var(--green)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '10px',
                        }}
                      >
                        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--green)' }}>
                          Đề xuất thao tác: {m.proposal.summary}
                        </div>

                        {m.proposal.type === 'CREATE_QUIZ' && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                            <select
                              value={quizTargetCourse[m.id] || ''}
                              onChange={e => {
                                const val = e.target.value;
                                setQuizTargetCourse(prev => ({ ...prev, [m.id]: val }));
                                setQuizTargetModule(prev => ({ ...prev, [m.id]: '' }));
                                setQuizTargetLesson(prev => ({ ...prev, [m.id]: '' }));
                                void ensureCourseStructureLoaded(val);
                              }}
                              style={{
                                flex: '1 1 170px',
                                height: '36px',
                                borderRadius: '8px',
                                border: '1px solid var(--border-color)',
                                padding: '0 10px',
                                fontSize: '13px',
                                background: 'var(--input-bg)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <option value="">-- Chọn khóa học --</option>
                              {courses.map(c => (
                                <option key={c.id} value={c.id}>
                                  {c.title}
                                </option>
                              ))}
                            </select>

                            {quizTargetCourse[m.id] && (
                              <>
                                <select
                                  value={quizTargetModule[m.id] || ''}
                                  onChange={e => {
                                    setQuizTargetModule(prev => ({ ...prev, [m.id]: e.target.value }));
                                    setQuizTargetLesson(prev => ({ ...prev, [m.id]: '' }));
                                  }}
                                  style={{
                                    flex: '1 1 150px',
                                    height: '36px',
                                    borderRadius: '8px',
                                    border: '1px solid var(--border-color)',
                                    padding: '0 10px',
                                    fontSize: '13px',
                                    background: 'var(--input-bg)',
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  <option value="">-- Chọn chương (tùy chọn) --</option>
                                  {(modulesByCourse[quizTargetCourse[m.id]] ?? []).map(mod => (
                                    <option key={mod.id} value={mod.id}>
                                      {mod.title}
                                    </option>
                                  ))}
                                </select>

                                <select
                                  value={quizTargetLesson[m.id] || ''}
                                  onChange={e => {
                                    const lid = e.target.value;
                                    setQuizTargetLesson(prev => ({ ...prev, [m.id]: lid }));
                                    const found = (lessonsByCourse[quizTargetCourse[m.id]] ?? []).find(l => l.id === lid);
                                    if (found) {
                                      setQuizTargetModule(prev => ({ ...prev, [m.id]: found.module_id }));
                                    }
                                  }}
                                  style={{
                                    flex: '1 1 170px',
                                    height: '36px',
                                    borderRadius: '8px',
                                    border: '1px solid var(--border-color)',
                                    padding: '0 10px',
                                    fontSize: '13px',
                                    background: 'var(--input-bg)',
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  <option value="">-- Gắn bài giảng (tùy chọn) --</option>
                                  {(lessonsByCourse[quizTargetCourse[m.id]] ?? [])
                                    .filter(l => !quizTargetModule[m.id] || l.module_id === quizTargetModule[m.id])
                                    .map(lesson => (
                                      <option key={lesson.id} value={lesson.id}>
                                        {lesson.title}
                                      </option>
                                    ))}
                                </select>
                              </>
                            )}
                          </div>
                        )}

                        <ProposalPreview proposal={m.proposal} courses={courses} />

                        {m.executedMessage ? (
                          <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--green)' }}>
                            ✓ {m.executedMessage}
                          </div>
                        ) : (
                          <div>
                            <button
                              type="button"
                              className="primary"
                              disabled={executingId === m.id}
                              onClick={() => void executeProposal(m)}
                              style={{ padding: '8px 16px', fontSize: '13px', borderRadius: '99px' }}
                            >
                              {executingId === m.id ? 'Đang thực hiện…' : 'Xác nhận thực hiện'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {m.provider && (
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {m.provider}
                      </div>
                    )}
                  </div>
                </div>
              ),
            )}

            {busy && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '99px',
                    background: 'linear-gradient(135deg, #10b981, #047857)',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <SparkleIcon size={15} />
                </div>
                <span style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
                  Đang suy nghĩ và soạn câu trả lời…
                </span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Unified Gemini / ChatGPT Style Pill Composer */}
      <form
        onSubmit={e => {
          e.preventDefault();
          void sendMessage();
        }}
        style={{
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div
          style={{
            borderRadius: '24px',
            border: '1px solid var(--border-color)',
            background: 'var(--bg-elevated)',
            padding: '12px 14px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.08)',
          }}
        >
          {attachment && (
            <div
              style={{
                alignSelf: 'flex-start',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '5px 10px',
                borderRadius: '99px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                fontSize: '12px',
                color: 'var(--text-primary)',
              }}
            >
              <span>
                <strong>{attachment.name}</strong> ({attachment.content.length} ký tự)
              </span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="Xóa tệp đính kèm"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#dc2626',
                  cursor: 'pointer',
                  fontWeight: 700,
                  padding: '0 2px',
                  fontSize: '14px',
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            placeholder={`Hỏi ${ROLE_LABELS[roleMode].title}…`}
            value={input}
            onChange={e => {
              setInput(e.target.value);
              autoResizeTextarea(e.target);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: '15px',
              lineHeight: 1.5,
              resize: 'none',
              minHeight: '26px',
              maxHeight: '160px',
              padding: '2px 4px',
            }}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.csv,.json,.srt,.vtt,.docx"
                style={{ display: 'none' }}
                onChange={handleFileSelect}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                  padding: '6px 12px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  borderRadius: '99px',
                  cursor: busy ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>+ Đính kèm tệp</span>
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {busy ? (
                <button
                  type="button"
                  onClick={handleStop}
                  title="Dừng phản hồi"
                  aria-label="Dừng phản hồi"
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '99px',
                    border: 'none',
                    background: '#dc2626',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    fontSize: '12px',
                    fontWeight: 700,
                  }}
                >
                  ■
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  title="Gửi yêu cầu"
                  aria-label="Gửi yêu cầu"
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '99px',
                    border: 'none',
                    background: input.trim() ? 'var(--green)' : 'var(--border-color)',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: input.trim() ? 'pointer' : 'not-allowed',
                    fontSize: '16px',
                    fontWeight: 700,
                  }}
                >
                  ↑
                </button>
              )}
            </div>
          </div>
        </div>

        <p style={{ margin: 0, textAlign: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
          Nhấn Enter để gửi · Shift + Enter để xuống dòng · Hỗ trợ .txt, .md, .csv, .json, .docx
        </p>
      </form>
    </section>
  );
}
