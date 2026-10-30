import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import type { components } from '@lms/api-client';
import { session } from './session';
import { useTheme } from './theme';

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
    { label: 'Đề xuất khóa học', prompt: 'Đề xuất khóa học phù hợp với tôi' },
    { label: 'So sánh thịnh hành trong app', prompt: 'So sánh các khóa học thịnh hành nhất hiện nay trong ứng dụng' },
    { label: 'Theo dõi tiến độ', prompt: 'Kiểm tra tiến độ các khóa đã đăng ký' },
  ],
  INSTRUCTOR: [
    { label: 'Tạo trắc nghiệm theo bài giảng', prompt: 'Tạo bài kiểm tra trắc nghiệm gắn đúng vào bài giảng từ tài liệu đính kèm' },
    { label: 'So sánh thịnh hành trong app', prompt: 'So sánh độ thịnh hành khóa học của tôi so với các khóa học khác trong app' },
    { label: 'Tạo khóa học mới', prompt: 'Tạo khóa học mới về Lập trình TypeScript' },
  ],
  ADMIN: [
    { label: 'Phát thông báo', prompt: 'Gửi thông báo bảo trì hệ thống tới tất cả người dùng' },
    { label: 'So sánh khóa học trong app', prompt: 'Thống kê và so sánh các khóa học đang thu hút nhiều học viên nhất trong app' },
    { label: 'Tổng quan & khiếu nại', prompt: 'Kiểm tra tổng quan hệ thống và khiếu nại chờ xử lý' },
  ],
};

const ROLE_INFO: Record<'STUDENT' | 'INSTRUCTOR' | 'ADMIN', { title: string; badge: string; desc: string }> = {
  STUDENT: {
    title: 'Trợ lý Học viên',
    badge: 'Học viên',
    desc: 'Đề xuất khóa học, so sánh độ thịnh hành trong app, theo dõi tiến độ và giải thích tài liệu.',
  },
  INSTRUCTOR: {
    title: 'Trợ lý Giảng viên',
    badge: 'Giảng viên',
    desc: 'Tạo khóa học nháp, sinh đề trắc nghiệm gắn đúng bài giảng từ tệp import và so sánh xếp hạng trong app.',
  },
  ADMIN: {
    title: 'Trợ lý Quản trị viên',
    badge: 'Quản trị viên',
    desc: 'Phát thông báo toàn hệ thống, khóa/mở khóa tài khoản hoặc khóa học.',
  },
};

function MobileProposalPreview({ proposal, courses }: { proposal: Proposal; courses: Course[] }) {
  const { colors } = useTheme();
  const payload = (proposal.payload ?? {}) as Record<string, unknown>;

  if (proposal.type === 'CREATE_QUIZ') {
    const title = String(payload.title || 'Bài kiểm tra mới');
    const passThreshold = Number(payload.pass_threshold || 70);
    const maxAttempts = Number(payload.max_attempts || 3);
    const questions = Array.isArray(payload.questions)
      ? (payload.questions as { text?: string; options?: { text?: string; is_correct?: boolean }[] }[])
      : [];

    return (
      <View style={{ gap: 8 }}>
        <View style={[styles.previewBox, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}>
          <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>{title}</Text>
          <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
            {questions.length} câu hỏi · Điểm đạt {passThreshold}% · Tối đa {maxAttempts} lượt
          </Text>
        </View>
        {questions.map((q, qIdx) => (
          <View key={qIdx} style={[styles.previewBox, { backgroundColor: colors.cardElevated, borderColor: colors.border, gap: 5 }]}>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>
              Câu {qIdx + 1}: {String(q.text || '')}
            </Text>
            {(q.options ?? []).map((opt, oIdx) => {
              const letter = String.fromCharCode(65 + oIdx);
              const isCorrect = Boolean(opt.is_correct);
              return (
                <View
                  key={oIdx}
                  style={{
                    paddingVertical: 5,
                    paddingHorizontal: 8,
                    borderRadius: 6,
                    backgroundColor: isCorrect ? colors.primaryLight : colors.card,
                    borderWidth: 1,
                    borderColor: isCorrect ? colors.primary : colors.border,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <Text style={{ flex: 1, fontSize: 12, color: isCorrect ? colors.primary : colors.textSecondary }}>
                    {letter}. {String(opt.text || '')}
                  </Text>
                  {isCorrect && (
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>✓ Đúng</Text>
                  )}
                </View>
              );
            })}
          </View>
        ))}
      </View>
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
      <View style={[styles.previewBox, { backgroundColor: colors.cardElevated, borderColor: colors.border, gap: 6 }]}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{title}</Text>
        <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.primary }}>
          Chủ đề: {tag} · {modules.length} chương
        </Text>
        {desc ? <Text style={{ fontSize: 12, color: colors.textSecondary }}>{desc}</Text> : null}
        {modules.map((mod, idx) => (
          <View key={idx} style={{ padding: 8, borderRadius: 8, backgroundColor: colors.card }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{mod.title || `Chương ${idx + 1}`}</Text>
            {Array.isArray(mod.lessons) && mod.lessons.length > 0 && (
              <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
                • {mod.lessons.join('\n• ')}
              </Text>
            )}
          </View>
        ))}
      </View>
    );
  }

  if (proposal.type === 'UPDATE_COURSE') {
    const courseId = String(payload.course_id || '');
    const targetCourse = courses.find(c => c.id === courseId);
    const addModules = Array.isArray(payload.add_modules)
      ? (payload.add_modules as { title?: string; lessons?: string[] }[])
      : [];
    return (
      <View style={[styles.previewBox, { backgroundColor: colors.cardElevated, borderColor: colors.border, gap: 5 }]}>
        <Text style={{ fontSize: 12.5, color: colors.text }}>
          Khóa học: <Text style={{ fontWeight: '700' }}>{targetCourse?.title || courseId || 'Hiện tại'}</Text>
        </Text>
        {Boolean(payload.title) && (
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>Tên mới: {String(payload.title)}</Text>
        )}
        {Boolean(payload.description) && (
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>Mô tả mới: {String(payload.description)}</Text>
        )}
        {addModules.map((mod, idx) => (
          <Text key={idx} style={{ fontSize: 12, color: colors.textSecondary }}>
            + {mod.title || `Chương ${idx + 1}`}
            {Array.isArray(mod.lessons) && mod.lessons.length > 0 ? `: ${mod.lessons.join(', ')}` : ''}
          </Text>
        ))}
      </View>
    );
  }

  if (proposal.type === 'CREATE_ANNOUNCEMENT') {
    return (
      <View style={[styles.previewBox, { backgroundColor: colors.cardElevated, borderColor: colors.border, gap: 4 }]}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{String(payload.title || 'Thông báo hệ thống')}</Text>
        <Text style={{ fontSize: 11.5, color: colors.primary, fontWeight: '600' }}>
          Đối tượng: {String(payload.target_type || 'ALL')}
        </Text>
        <Text style={{ fontSize: 12.5, color: colors.textSecondary }}>{String(payload.message || '')}</Text>
      </View>
    );
  }

  if (proposal.type === 'LOCK_USER' || proposal.type === 'UNLOCK_USER') {
    const isUnlock = proposal.type === 'UNLOCK_USER';
    return (
      <View style={[styles.previewBox, { backgroundColor: colors.cardElevated, borderColor: colors.border, gap: 4 }]}>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: isUnlock ? colors.primary : '#dc2626' }}>
          {isUnlock ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
        </Text>
        <Text style={{ fontSize: 12.5, color: colors.text }}>
          {String(payload.display_name || '')} ({String(payload.email || '')})
        </Text>
        {Boolean(payload.reason) && (
          <Text style={{ fontSize: 12, color: colors.textMuted }}>Lý do: {String(payload.reason)}</Text>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.previewBox, { backgroundColor: colors.cardElevated, borderColor: colors.border, gap: 4 }]}>
      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{String(payload.title || '')}</Text>
      {Boolean(payload.reason) && (
        <Text style={{ fontSize: 12, color: colors.textMuted }}>Lý do: {String(payload.reason)}</Text>
      )}
    </View>
  );
}

export function AiAssistantView({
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
  const { colors } = useTheme();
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
      return;
    }
    if (!targetId) {
      setDraftTitle(clean);
      setEditingActiveTitle(false);
      return;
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
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Lỗi đổi tên phiên.');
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
        setMessages(
          res.data.messages.map(m => {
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
          }),
        );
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

  async function removeConversation(id: string) {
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

  async function handlePickFile() {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/*', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/json'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.length) return;
      const file = res.assets[0];
      if (file.size && file.size > 5 * 1024 * 1024) {
        setStatusMsg('Tệp đính kèm tối đa 5 MB.');
        return;
      }

      const fetched = await fetch(file.uri);
      const blob = await fetched.blob();
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('READ_ERR'));
        reader.readAsDataURL(blob);
      });

      const extractRes = await session.api.POST('/api/v1/assistant/extract-file', {
        body: { name: file.name || 'tai-lieu.txt', base64 },
      });
      if (extractRes.data) {
        setAttachment({ name: extractRes.data.name, content: extractRes.data.content });
        setStatusMsg('');
      } else {
        setStatusMsg(extractRes.error?.message || 'Không đọc được nội dung tệp.');
      }
    } catch {
      setStatusMsg('Không chọn hoặc đọc được tệp đã chọn.');
    }
  }

  async function sendMessage(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || busy) return;

    const currentAttachment = attachment;
    const userMsg: ChatEntry = {
      id: randomUUID(),
      role: 'user',
      text,
      attachmentName: currentAttachment?.name,
    };

    const historySnapshot = messages
      .slice(-8)
      .map(m => ({ role: m.role, content: m.text.slice(0, 2000) }));

    setMessages(prev => [...prev, userMsg]);
    if (!overrideText) setInput('');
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
      if (!data) throw new Error(error?.message || 'Trợ lý AI chưa phản hồi được.');

      setConversationId(data.conversation_id);
      setDraftTitle('');
      const msgId = data.message_id || randomUUID();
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
          { id: randomUUID(), role: 'assistant', text: 'Đã dừng phản hồi theo yêu cầu của bạn.' },
        ]);
      } else {
        setStatusMsg(err instanceof Error ? err.message : 'Lỗi kết nối trợ lý AI.');
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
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
    <View style={{ gap: 12 }}>
      {/* Compact Top Bar */}
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <View style={[styles.aiAvatar, { backgroundColor: colors.primary }]}>
            <Text style={styles.aiAvatarIcon}>✦</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              {ROLE_INFO[roleMode].title}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TouchableOpacity
            style={[
              styles.newChatBtn,
              {
                backgroundColor: showHistory ? colors.primaryLight : colors.cardElevated,
                borderColor: showHistory ? colors.primary : colors.border,
              },
            ]}
            onPress={() => setShowHistory(v => !v)}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: showHistory ? colors.primary : colors.text }}>
              {showHistory ? 'Ẩn lịch sử' : 'Lịch sử'}
              {conversations.length > 0 ? ` · ${conversations.length}` : ''}
            </Text>
          </TouchableOpacity>

          {messages.length > 0 && (
            <TouchableOpacity
              style={[styles.newChatBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}
              onPress={handleNewChat}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.text }}>+ Mới</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Session Title / Rename Bar */}
      <View style={[styles.sessionBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {editingActiveTitle ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <TextInput
              value={editingTitleValue}
              onChangeText={setEditingTitleValue}
              placeholder="Nhập tên phiên chat…"
              placeholderTextColor={colors.textMuted}
              maxLength={120}
              style={[styles.renameInput, { backgroundColor: colors.inputBg, borderColor: colors.primary, color: colors.text }]}
            />
            <TouchableOpacity
              style={[styles.smallBtn, { backgroundColor: colors.primary }]}
              onPress={() => void saveTitleForSession(conversationId, editingTitleValue)}
            >
              <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '700' }}>Lưu</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.smallBtn, { backgroundColor: colors.cardElevated }]}
              onPress={() => setEditingActiveTitle(false)}
            >
              <Text style={{ color: colors.text, fontSize: 11.5 }}>Hủy</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '600', color: colors.text }} numberOfLines={1}>
              Phiên: {currentSessionTitle}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setEditingTitleValue(activeConversation?.title || draftTitle || '');
                setEditingActiveTitle(true);
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                {conversationId || draftTitle ? 'Đổi tên' : 'Đặt tên'}
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Collapsible Persistent History Panel */}
      {showHistory && (
        <View style={[styles.historyBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>
              Lịch sử trò chuyện ({ROLE_INFO[roleMode].badge})
            </Text>
            {loadingHistory && <ActivityIndicator size="small" color={colors.primary} />}
          </View>

          {conversations.length === 0 ? (
            <Text style={{ fontSize: 12, color: colors.textMuted, paddingVertical: 4 }}>
              Chưa có cuộc trò chuyện nào được lưu.
            </Text>
          ) : (
            <View style={{ gap: 6 }}>
              {conversations.map(conv => {
                const active = conv.id === conversationId;
                const isRenaming = renamingConvId === conv.id;
                return (
                  <View
                    key={conv.id}
                    style={[
                      styles.historyItem,
                      {
                        backgroundColor: active ? colors.primaryLight : colors.cardElevated,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    {isRenaming ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <TextInput
                          value={renamingConvValue}
                          onChangeText={setRenamingConvValue}
                          maxLength={120}
                          style={[styles.renameInput, { backgroundColor: colors.inputBg, borderColor: colors.primary, color: colors.text }]}
                        />
                        <TouchableOpacity
                          style={[styles.smallBtn, { backgroundColor: colors.primary }]}
                          onPress={() => void saveTitleForSession(conv.id, renamingConvValue)}
                        >
                          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Lưu</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.smallBtn, { backgroundColor: colors.card }]}
                          onPress={() => setRenamingConvId(null)}
                        >
                          <Text style={{ color: colors.text, fontSize: 11 }}>Hủy</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <>
                        <TouchableOpacity style={{ flex: 1 }} onPress={() => void openConversation(conv.id)}>
                          <Text style={{ fontSize: 13, fontWeight: active ? '700' : '600', color: colors.text }} numberOfLines={1}>
                            {conv.title}
                          </Text>
                          <Text style={{ fontSize: 10.5, color: colors.textMuted, marginTop: 2 }}>
                            {new Date(conv.updated_at).toLocaleString('vi-VN')} · {conv.message_count} tin nhắn
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setRenamingConvId(conv.id);
                            setRenamingConvValue(conv.title);
                          }}
                          style={{ paddingHorizontal: 6 }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>Sửa</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => void removeConversation(conv.id)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Text style={{ fontSize: 14, fontWeight: '700', color: '#dc2626', paddingLeft: 4 }}>✕</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}

      {statusMsg ? (
        <View style={[styles.errorBanner, { backgroundColor: colors.card, borderColor: '#dc2626' }]}>
          <Text style={{ color: '#dc2626', fontSize: 12 }}>{statusMsg}</Text>
        </View>
      ) : null}

      {/* Empty Welcome State vs Chat Stream */}
      {messages.length === 0 ? (
        <View style={styles.emptyWrap}>
          <View style={[styles.emblem, { backgroundColor: colors.primary }]}>
            <Text style={styles.emblemIcon}>✦</Text>
          </View>
          <Text style={[styles.welcomeHeading, { color: colors.text }]}>
            Xin chào! Tôi có thể giúp gì?
          </Text>
          <Text style={[styles.welcomeSub, { color: colors.textMuted }]}>
            {ROLE_INFO[roleMode].desc}
          </Text>

          <View style={{ width: '100%', gap: 10, marginTop: 8 }}>
            {QUICK_PROMPTS[roleMode].map(item => (
              <TouchableOpacity
                key={item.prompt}
                disabled={busy}
                style={[styles.promptCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                onPress={() => void sendMessage(item.prompt)}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary, marginBottom: 3 }}>
                  {item.label}
                </Text>
                <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>{item.prompt}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : (
        <View style={{ gap: 18, paddingVertical: 4 }}>
          {messages.map(m =>
            m.role === 'user' ? (
              <View key={m.id} style={{ alignItems: 'flex-end', gap: 5 }}>
                {m.attachmentName ? (
                  <View style={[styles.attachTag, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>Tệp: {m.attachmentName}</Text>
                  </View>
                ) : null}
                <View style={[styles.userBubble, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}>
                  <Text style={{ fontSize: 14.5, lineHeight: 21, color: colors.text }}>{m.text}</Text>
                </View>
              </View>
            ) : (
              <View key={m.id} style={styles.assistantRow}>
                <View style={[styles.aiAvatarSmall, { backgroundColor: colors.primary }]}>
                  <Text style={styles.aiAvatarSmallIcon}>✦</Text>
                </View>

                <View style={{ flex: 1, gap: 10 }}>
                  <Text style={{ fontSize: 15, lineHeight: 22, color: colors.text }}>{m.text}</Text>

                  {m.suggested_courses && m.suggested_courses.length > 0 && (
                    <View style={{ gap: 8 }}>
                      {m.suggested_courses.map(sc => (
                        <View key={sc.id} style={[styles.subCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                          <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>{sc.title}</Text>
                          <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 2 }}>
                            {sc.tag} · {sc.avg_rating > 0 ? `${sc.avg_rating} ★` : 'Mới'} ·{' '}
                            {sc.user_enrolled ? 'Đã đăng ký' : 'Chưa đăng ký'}
                          </Text>
                          {onOpenCourseById && (
                            <TouchableOpacity
                              style={[styles.pillPrimaryBtn, { backgroundColor: colors.primary, marginTop: 8 }]}
                              onPress={() => onOpenCourseById(sc.id)}
                            >
                              <Text style={styles.actionBtnText}>Mở khóa học</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      ))}
                    </View>
                  )}

                  {m.proposal && (
                    <View style={[styles.subCard, { backgroundColor: colors.card, borderColor: colors.primary, gap: 8 }]}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>
                        Đề xuất thao tác: {m.proposal.summary}
                      </Text>

                      {m.proposal.type === 'CREATE_QUIZ' && (
                        <View style={{ gap: 6 }}>
                          <Text style={{ fontSize: 11.5, color: colors.textMuted }}>Chọn khóa học lưu đề:</Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                            <View style={{ flexDirection: 'row', gap: 6 }}>
                              {courses.map(c => {
                                const active = (quizTargetCourse[m.id] || '') === c.id;
                                return (
                                  <TouchableOpacity
                                    key={c.id}
                                    style={[
                                      styles.miniPill,
                                      {
                                        backgroundColor: active ? colors.primary : colors.cardElevated,
                                        borderColor: active ? colors.primary : colors.border,
                                      },
                                    ]}
                                    onPress={() => {
                                      setQuizTargetCourse(prev => ({ ...prev, [m.id]: c.id }));
                                      setQuizTargetModule(prev => ({ ...prev, [m.id]: '' }));
                                      setQuizTargetLesson(prev => ({ ...prev, [m.id]: '' }));
                                      void ensureCourseStructureLoaded(c.id);
                                    }}
                                  >
                                    <Text style={{ fontSize: 11.5, color: active ? '#fff' : colors.text }}>{c.title}</Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          </ScrollView>

                          {quizTargetCourse[m.id] && (modulesByCourse[quizTargetCourse[m.id]] ?? []).length > 0 && (
                            <>
                              <Text style={{ fontSize: 11, color: colors.textMuted }}>Chọn chương (tùy chọn):</Text>
                              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                  {(modulesByCourse[quizTargetCourse[m.id]] ?? []).map(mod => {
                                    const active = (quizTargetModule[m.id] || '') === mod.id;
                                    return (
                                      <TouchableOpacity
                                        key={mod.id}
                                        style={[
                                          styles.miniPill,
                                          {
                                            backgroundColor: active ? colors.primary : colors.cardElevated,
                                            borderColor: active ? colors.primary : colors.border,
                                          },
                                        ]}
                                        onPress={() => {
                                          setQuizTargetModule(prev => ({ ...prev, [m.id]: active ? '' : mod.id }));
                                          setQuizTargetLesson(prev => ({ ...prev, [m.id]: '' }));
                                        }}
                                      >
                                        <Text style={{ fontSize: 11.5, color: active ? '#fff' : colors.text }}>
                                          {mod.title}
                                        </Text>
                                      </TouchableOpacity>
                                    );
                                  })}
                                </View>
                              </ScrollView>
                            </>
                          )}

                          {quizTargetCourse[m.id] && (lessonsByCourse[quizTargetCourse[m.id]] ?? []).length > 0 && (
                            <>
                              <Text style={{ fontSize: 11, color: colors.textMuted }}>Gắn vào bài giảng (tùy chọn):</Text>
                              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                  {(lessonsByCourse[quizTargetCourse[m.id]] ?? [])
                                    .filter(l => !quizTargetModule[m.id] || l.module_id === quizTargetModule[m.id])
                                    .map(lesson => {
                                      const active = (quizTargetLesson[m.id] || '') === lesson.id;
                                      return (
                                        <TouchableOpacity
                                          key={lesson.id}
                                          style={[
                                            styles.miniPill,
                                            {
                                              backgroundColor: active ? colors.primary : colors.cardElevated,
                                              borderColor: active ? colors.primary : colors.border,
                                            },
                                          ]}
                                          onPress={() => {
                                            setQuizTargetLesson(prev => ({ ...prev, [m.id]: active ? '' : lesson.id }));
                                            if (!active) {
                                              setQuizTargetModule(prev => ({ ...prev, [m.id]: lesson.module_id }));
                                            }
                                          }}
                                        >
                                          <Text style={{ fontSize: 11.5, color: active ? '#fff' : colors.text }}>
                                            {lesson.title}
                                          </Text>
                                        </TouchableOpacity>
                                      );
                                    })}
                                </View>
                              </ScrollView>
                            </>
                          )}
                        </View>
                      )}

                      <MobileProposalPreview proposal={m.proposal} courses={courses} />

                      {m.executedMessage ? (
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.primary }}>
                          ✓ {m.executedMessage}
                        </Text>
                      ) : (
                        <TouchableOpacity
                          disabled={executingId === m.id}
                          style={[styles.pillPrimaryBtn, { backgroundColor: colors.primary }]}
                          onPress={() => void executeProposal(m)}
                        >
                          <Text style={styles.actionBtnText}>
                            {executingId === m.id ? 'Đang thực hiện…' : 'Xác nhận thực hiện'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}

                  {m.provider ? (
                    <Text style={{ fontSize: 10.5, color: colors.textMuted }}>{m.provider}</Text>
                  ) : null}
                </View>
              </View>
            ),
          )}

          {busy && (
            <View style={styles.assistantRow}>
              <View style={[styles.aiAvatarSmall, { backgroundColor: colors.primary }]}>
                <Text style={styles.aiAvatarSmallIcon}>✦</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ fontSize: 13.5, color: colors.textMuted }}>Đang suy nghĩ…</Text>
              </View>
            </View>
          )}
        </View>
      )}

      {/* Unified Pill Composer */}
      <View style={[styles.composerPill, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {attachment && (
          <View style={[styles.attachmentChip, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}>
            <Text style={{ fontSize: 12, color: colors.text, flex: 1 }} numberOfLines={1}>
              {attachment.name}
            </Text>
            <TouchableOpacity onPress={() => setAttachment(null)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#dc2626', marginLeft: 8 }}>✕</Text>
            </TouchableOpacity>
          </View>
        )}

        <TextInput
          multiline
          placeholder={`Hỏi ${ROLE_INFO[roleMode].title}…`}
          placeholderTextColor={colors.textMuted}
          value={input}
          onChangeText={setInput}
          style={[styles.pillInput, { color: colors.text }]}
        />

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
          <TouchableOpacity
            disabled={busy}
            style={[styles.attachBtn, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}
            onPress={() => void handlePickFile()}
          >
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.text }}>＋ Đính kèm</Text>
          </TouchableOpacity>

          {busy ? (
            <TouchableOpacity
              style={[styles.circleBtn, { backgroundColor: '#dc2626' }]}
              onPress={() => abortRef.current?.abort()}
            >
              <Text style={styles.circleBtnText}>■</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              disabled={!input.trim()}
              style={[
                styles.circleBtn,
                { backgroundColor: input.trim() ? colors.primary : colors.border },
              ]}
              onPress={() => void sendMessage()}
            >
              <Text style={styles.circleBtnSendText}>↑</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  aiAvatar: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiAvatarIcon: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  aiAvatarSmall: {
    width: 28,
    height: 28,
    borderRadius: 99,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  aiAvatarSmallIcon: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  headerTitle: { fontSize: 15, fontWeight: '700' },
  newChatBtn: { paddingVertical: 6, paddingHorizontal: 11, borderRadius: 99, borderWidth: 1 },
  sessionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
  },
  renameInput: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 8,
    fontSize: 12.5,
  },
  smallBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 7,
  },
  historyBox: { padding: 12, borderRadius: 14, borderWidth: 1 },
  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  errorBanner: { padding: 10, borderRadius: 12, borderWidth: 1 },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 10,
  },
  emblem: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emblemIcon: { color: '#ffffff', fontSize: 22, fontWeight: '700' },
  welcomeHeading: { fontSize: 21, fontWeight: '800', textAlign: 'center' },
  welcomeSub: { fontSize: 13, lineHeight: 19, textAlign: 'center', paddingHorizontal: 8 },
  promptCard: {
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  attachTag: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 99,
    borderWidth: 1,
  },
  userBubble: {
    maxWidth: '84%',
    paddingVertical: 11,
    paddingHorizontal: 15,
    borderRadius: 20,
    borderBottomRightRadius: 6,
    borderWidth: 1,
  },
  assistantRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  subCard: { padding: 12, borderRadius: 12, borderWidth: 1 },
  previewBox: { padding: 10, borderRadius: 10, borderWidth: 1 },
  miniPill: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1 },
  pillPrimaryBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 99,
    alignSelf: 'flex-start',
    alignItems: 'center',
  },
  actionBtnText: { color: '#ffffff', fontSize: 12.5, fontWeight: '700' },
  composerPill: {
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 6,
  },
  attachmentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 99,
    borderWidth: 1,
    maxWidth: '90%',
  },
  pillInput: {
    minHeight: 42,
    maxHeight: 120,
    fontSize: 15,
    lineHeight: 21,
    textAlignVertical: 'top',
    paddingHorizontal: 4,
  },
  attachBtn: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 99,
    borderWidth: 1,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  circleBtnSendText: { color: '#ffffff', fontSize: 17, fontWeight: '800', lineHeight: 20 },
});
