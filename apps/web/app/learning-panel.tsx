'use client';
import { useCallback, useEffect, useState } from 'react';
import type { components } from '@lms/api-client';
import { session } from './session';

type Transcript = components['schemas']['TranscriptDto'];
type Chat = components['schemas']['ChatDto'];
type Summary = components['schemas']['SummaryDto'];
type Status = components['schemas']['AiStatusDto'];
type Citation = components['schemas']['CitationDto'];

export const timestamp = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function LearningPanel({
  lessonId,
  mediaId,
  owner,
  seek,
}: {
  lessonId: string;
  mediaId: string;
  owner: boolean;
  seek: (sec: number) => void;
}) {
  const [tab, setTab] = useState<'summary' | 'transcript' | 'chat'>('summary');
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState<Chat[]>([]);
  const [question, setQuestion] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [segments, setSegments] = useState<Transcript['segments']>([]);

  const load = useCallback(async () => {
    const [a, t, s, h] = await Promise.all([
      session.api.GET('/api/v1/lessons/{id}/ai-status', { params: { path: { id: lessonId } } }),
      session.api.GET('/api/v1/lessons/{id}/transcript', { params: { path: { id: lessonId } } }),
      session.api.GET('/api/v1/lessons/{id}/summary', { params: { path: { id: lessonId } } }),
      session.api.GET('/api/v1/me/conversations', { params: { query: { lesson_id: lessonId, limit: 20 } } }),
    ]);
    if (a.data) setStatus(a.data);
    if (t.data) setTranscript(t.data);
    if (s.data) {
      setSummary(prev => (s.data!.status === 'READY' || prev?.status !== 'READY' ? s.data! : prev));
    }
    if (h.data) setHistory(h.data);
  }, [lessonId]);

  useEffect(() => {
    setTranscript(null);
    setSummary(null);
    setStatus(null);
    setHistory([]);
    setMessage('');
    void load().catch(() => {});
    const timer = setInterval(() => void load().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Chưa kết nối được.');
    } finally {
      setBusy(false);
    }
  }

  const hasReadySource = Boolean(status?.index_id || status?.transcript_id || transcript);

  const sources = (citations: Citation[]) => (
    <div className="sources">
      {citations.map(c => (
        <button
          key={c.chunk_id}
          type="button"
          className="source"
          title={c.excerpt}
          onClick={() =>
            c.media_version === mediaId
              ? seek(c.start_sec)
              : setMessage('Nguồn này thuộc bản video cũ; nội dung trích dẫn vẫn được giữ trong lịch sử.')
          }
        >
          <span>{timestamp(c.start_sec)}</span>
          <small>{c.excerpt.slice(0, 95)}…</small>
        </button>
      ))}
    </div>
  );

  return (
    <section className="learning-panel">
      <div className="learning-tabs" role="tablist" aria-label="Hỗ trợ bài học">
        {(
          [
            ['summary', 'Tóm tắt'],
            ['transcript', 'Transcript'],
            ['chat', 'Hỏi trợ giảng AI'],
          ] as const
        ).map(([id, title]) => (
          <button
            role="tab"
            aria-selected={tab === id}
            key={id}
            className={tab === id ? 'selected' : ''}
            onClick={() => setTab(id)}
          >
            {title}
          </button>
        ))}
      </div>

      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}

      {owner && !status?.transcript_id && (
        <button
          className="text-button"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              const { error } = await session.api.POST('/api/v1/lessons/{id}/ai-process', {
                params: { path: { id: lessonId } },
              });
              if (error) throw new Error(error.message);
            })
          }
        >
          Tạo transcript và AI từ video
        </button>
      )}

      {status?.tasks.some(t => t.status === 'FAILED') && (
        <p className="notice">
          Một bước xử lý nền gặp lỗi. Bạn vẫn có thể xem video, nhấn “Tạo tóm tắt AI ngay” hoặc bấm thử lại bên dưới.
        </p>
      )}

      {owner &&
        status?.tasks
          .filter(t => t.status === 'FAILED')
          .map(t => (
            <button
              key={t.id}
              className="text-button"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const r = await session.api.POST('/api/v1/ai-tasks/{id}/retry', {
                    params: { path: { id: t.id } },
                  });
                  if (r.error) throw new Error(r.error.message);
                })
              }
            >
              Thử lại bước {t.stage}
            </button>
          ))}

      {owner && tab === 'transcript' && (
        <label className="file-label">
          Nhập phụ đề SRT/VTT
          <input
            type="file"
            accept=".srt,.vtt,text/vtt"
            disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              void act(async () => {
                if (file.size > 1000000) throw new Error('Phụ đề tối đa 1 MB.');
                const r = await session.api.POST('/api/v1/lessons/{id}/subtitles', {
                  params: { path: { id: lessonId } },
                  body: {
                    content: await file.text(),
                    language: transcript?.language ?? 'vi',
                    expected_transcript_id: transcript?.id,
                  },
                });
                if (r.error) throw new Error(r.error.message);
              });
            }}
          />
        </label>
      )}

      {tab === 'summary' && (
        <div className="row" style={{ marginBottom: '10px', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const r = await session.api.POST('/api/v1/lessons/{id}/summary/generate', {
                  params: { path: { id: lessonId } },
                });
                if (r.error) throw new Error(r.error.message);
                if (r.data) setSummary(r.data);
              })
            }
          >
            {busy ? 'Đang tóm tắt…' : summary?.status === 'READY' ? 'Tạo lại tóm tắt AI' : 'Tạo tóm tắt AI ngay'}
          </button>
        </div>
      )}

      {tab === 'summary' && (
        <div className="study-content">
          {summary?.status === 'READY' ? (
            summary.sections.map((s, i) => (
              <article className="summary-section" key={i}>
                <span className="eyebrow">{i === 0 ? 'NỘI DUNG CHÍNH' : `PHẦN ${i + 1}`}</span>
                <p className="answer-text">{s.answer}</p>
                {sources(s.citations)}
              </article>
            ))
          ) : (
            <div className="study-empty">
              <h4>Tóm tắt đang được chuẩn bị</h4>
              <p>Bạn có thể nhấn “Tạo tóm tắt AI ngay” ở trên hoặc xem video trong lúc chờ.</p>
            </div>
          )}
        </div>
      )}

      {tab === 'transcript' && (
        <div>
          {transcript ? (
            <>
              <div className="row">
                <p className="small">
                  Phiên bản {transcript.version} · {transcript.language.toUpperCase()} · Nhấn thời gian để mở đoạn giảng.
                </p>
                {owner && (
                  <button
                    className="text-button"
                    onClick={() => {
                      setSegments(transcript.segments.map(s => ({ ...s })));
                      setEditing(!editing);
                    }}
                  >
                    {editing ? 'Hủy chỉnh sửa' : 'Sửa transcript'}
                  </button>
                )}
              </div>
              <div className="transcript-list">
                {(editing ? segments : transcript.segments).map((s, i) => (
                  <div className="transcript-line" key={i}>
                    <button className="text-button" onClick={() => seek(s.start_sec)}>
                      {timestamp(s.start_sec)}
                    </button>
                    {editing ? (
                      <textarea
                        aria-label={`Đoạn ${i + 1}`}
                        value={s.text}
                        onChange={e =>
                          setSegments(items => items.map((v, j) => (i === j ? { ...v, text: e.target.value } : v)))
                        }
                      />
                    ) : (
                      <p>{s.text}</p>
                    )}
                  </div>
                ))}
              </div>
              {editing && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const { error } = await session.api.POST('/api/v1/lessons/{id}/transcript-versions', {
                        params: { path: { id: lessonId } },
                        body: {
                          expected_transcript_id: transcript.id,
                          language: transcript.language,
                          segments,
                        },
                      });
                      if (error) throw new Error(error.message);
                      setEditing(false);
                    })
                  }
                >
                  Lưu phiên bản mới
                </button>
              )}
            </>
          ) : (
            <p className="small">Đang nhận dạng lời giảng. Transcript sẽ xuất hiện sau khi xử lý xong.</p>
          )}
        </div>
      )}

      {tab === 'chat' && (
        <div>
          <p className="small">
            Câu trả lời dựa trên nguồn của bài này. Nhấn mốc thời gian để kiểm tra lại trong video.
          </p>
          <div className="chat-history">
            {!history.length && (
              <div className="study-empty">
                <h4>Học sâu hơn qua từng câu hỏi</h4>
                <p>Thử hỏi “Bài này có những nội dung chính nào?”</p>
              </div>
            )}
            {history.map(h => (
              <article className="chat-turn" key={h.id}>
                <p className="question-text">{h.question}</p>
                <p className="answer-text">{h.answer}</p>
                {h.evidence_status === 'INSUFFICIENT' && (
                  <span className="badge">Chưa đủ thông tin trong nguồn</span>
                )}
                {sources(h.citations)}
              </article>
            ))}
          </div>
          <form
            className="chat-form"
            onSubmit={e => {
              e.preventDefault();
              void act(async () => {
                const { data, error } = await session.api.POST('/api/v1/lessons/{id}/chat', {
                  params: { path: { id: lessonId } },
                  body: {
                    question: question.trim(),
                    request_key: crypto.randomUUID(),
                    conversation_id: history.at(-1)?.conversation_id,
                  },
                });
                if (!data) throw new Error(error?.message || 'Chưa nhận được phản hồi từ Trợ giảng AI.');
                setHistory(items => [...items, data]);
                setQuestion('');
              });
            }}
          >
            <label className="sr-only" htmlFor={`question-${lessonId}`}>
              Câu hỏi về bài giảng
            </label>
            <textarea
              id={`question-${lessonId}`}
              placeholder="Bạn muốn hiểu rõ điều gì trong bài?"
              maxLength={1500}
              value={question}
              onChange={e => setQuestion(e.target.value)}
              required
            />
            <button disabled={busy || !hasReadySource || !question.trim()}>
              {busy ? 'Đang đọc nguồn…' : 'Gửi câu hỏi'}
            </button>
          </form>
          {!hasReadySource && (
            <p className="small">Transcript đang được tạo từ video; bạn có thể hỏi ngay khi có transcript.</p>
          )}
        </div>
      )}
    </section>
  );
}
