'use client';
import { useCallback, useEffect, useState } from 'react';
import type { components } from '@lms/api-client';
import { session } from './session';

type StudioAnalytics = components['schemas']['InstructorStudioAnalyticsDto'];
type Course = components['schemas']['CourseDto'];

export function InstructorStudio({
  courses,
  onOpenCourse,
}: {
  courses: Course[];
  onOpenCourse?: (course: Course) => void;
}) {
  const [days, setDays] = useState<number>(30);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [data, setData] = useState<StudioAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await session.api.GET('/api/v1/instructor/analytics/studio', {
        params: {
          query: {
            days: String(days),
            ...(selectedCourseId ? { course_id: selectedCourseId } : {}),
          },
        } as never,
      });
      if (res.data) {
        setData(res.data);
      } else if (res.error) {
        setError(res.error.message || 'Chưa tải được dữ liệu Studio.');
      }
    } catch {
      setError('Không thể kết nối máy chủ để tải dữ liệu Studio.');
    } finally {
      setLoading(false);
    }
  }, [days, selectedCourseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxEnroll = Math.max(1, ...(data?.daily_series.map(d => d.enrollments) ?? [1]));
  const maxWatch = Math.max(1, ...(data?.daily_series.map(d => d.watch_minutes) ?? [1]));

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="panel" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '16px' }}>
        <div>
          <p className="eyebrow" style={{ margin: '0 0 4px' }}>INSTRUCTOR STUDIO</p>
          <h1 style={{ margin: 0, fontSize: '24px' }}>Phân tích số liệu bài giảng</h1>
          <p className="small" style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>
            Theo dõi lượt đăng ký, thời lượng xem, mức giữ chân học viên trên từng video và kết quả bài kiểm tra.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <select
            value={selectedCourseId}
            onChange={e => setSelectedCourseId(e.target.value)}
            style={{
              height: '38px',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              padding: '0 10px',
              background: 'var(--input-bg)',
              color: 'var(--text-primary)',
              fontSize: '13px',
            }}
            aria-label="Chọn khóa học phân tích"
          >
            <option value="">Tất cả khóa học của tôi ({courses.length})</option>
            {courses.map(c => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>

          <div style={{ display: 'flex', gap: '6px' }}>
            {[7, 30, 90, 365].map(d => (
              <button
                key={d}
                type="button"
                className={days === d ? 'primary' : 'secondary'}
                onClick={() => setDays(d)}
                style={{ padding: '7px 12px', fontSize: '12px', borderRadius: '8px' }}
              >
                {d === 365 ? '1 năm' : `${d} ngày`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <p className="notice">{error}</p>}

      {loading && !data ? (
        <div className="panel" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
          Đang tổng hợp số liệu Studio…
        </div>
      ) : data ? (
        <>
          {/* KPI Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '14px' }}>
            {[
              { label: 'Tổng học viên', value: data.overview.total_enrollments, sub: `+${data.overview.new_enrollments} trong ${data.days} ngày` },
              { label: 'Tổng giờ xem', value: `${data.overview.total_watch_hours} giờ`, sub: 'Từ các phiên phát hợp lệ' },
              { label: 'Hoàn thành TB', value: `${data.overview.avg_completion_rate}%`, sub: `Trên ${data.overview.total_courses} khóa học` },
              { label: 'Điểm Quiz TB', value: data.overview.avg_quiz_score !== null ? `${data.overview.avg_quiz_score}/100` : 'Chưa có', sub: 'Điểm tốt nhất đã nộp' },
              { label: 'Đánh giá TB', value: data.overview.avg_rating > 0 ? `${data.overview.avg_rating} ★` : 'Chưa có', sub: `${data.overview.total_likes} lượt thích` },
            ].map(card => (
              <div key={card.label} className="panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{card.label}</span>
                <strong style={{ fontSize: '24px', color: 'var(--text-primary)' }}>{card.value}</strong>
                <span style={{ fontSize: '12px', color: 'var(--green)' }}>{card.sub}</span>
              </div>
            ))}
          </div>

          {/* Daily Chart */}
          <div className="panel" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px' }}>Xu hướng đăng ký & Thời lượng xem theo ngày</h3>
                <p className="small" style={{ margin: '2px 0 0', color: 'var(--text-muted)' }}>
                  Hiển thị {data.daily_series.length} ngày gần nhất · Cột xanh lá: Đăng ký mới · Cột xanh dương: Phút xem
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '160px', paddingTop: '16px', overflowX: 'auto' }}>
              {data.daily_series.map(pt => (
                <div
                  key={pt.date}
                  title={`${pt.date}: ${pt.enrollments} đăng ký · ${pt.watch_minutes} phút xem`}
                  style={{ flex: '1 0 18px', minWidth: '18px', display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: '4px' }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: '120px', width: '100%', justifyContent: 'center' }}>
                    <div
                      style={{
                        width: '45%',
                        maxWidth: '12px',
                        height: `${Math.max(4, Math.round((pt.enrollments / maxEnroll) * 116))}px`,
                        background: 'var(--green)',
                        borderRadius: '3px 3px 0 0',
                        opacity: pt.enrollments > 0 ? 1 : 0.2,
                      }}
                    />
                    <div
                      style={{
                        width: '45%',
                        maxWidth: '12px',
                        height: `${Math.max(4, Math.round((pt.watch_minutes / maxWatch) * 116))}px`,
                        background: '#3b82f6',
                        borderRadius: '3px 3px 0 0',
                        opacity: pt.watch_minutes > 0 ? 1 : 0.2,
                      }}
                    />
                  </div>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{pt.date}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Courses Breakdown */}
          <div className="panel" style={{ padding: '20px' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px' }}>Hiệu suất theo khóa học</h3>
            {data.courses_breakdown.length === 0 ? (
              <p className="small" style={{ color: 'var(--text-muted)' }}>Chưa có dữ liệu khóa học.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-color)', textAlign: 'left', color: 'var(--text-muted)' }}>
                      <th style={{ padding: '10px 8px' }}>Khóa học</th>
                      <th style={{ padding: '10px 8px' }}>Trạng thái</th>
                      <th style={{ padding: '10px 8px' }}>Học viên</th>
                      <th style={{ padding: '10px 8px' }}>Hoàn thành</th>
                      <th style={{ padding: '10px 8px' }}>Giờ xem</th>
                      <th style={{ padding: '10px 8px' }}>Đánh giá</th>
                      <th style={{ padding: '10px 8px' }}>Thích</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.courses_breakdown.map(c => {
                      const matched = courses.find(item => item.id === c.course_id);
                      return (
                        <tr key={c.course_id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                          <td style={{ padding: '10px 8px', fontWeight: 600 }}>
                            {matched && onOpenCourse ? (
                              <button type="button" className="text-button" style={{ padding: 0, textAlign: 'left' }} onClick={() => onOpenCourse(matched)}>
                                {c.title}
                              </button>
                            ) : c.title}
                          </td>
                          <td style={{ padding: '10px 8px' }}>{c.status === 'PUBLISHED' ? 'Đã xuất bản' : c.status === 'DRAFT' ? 'Bản nháp' : 'Lưu trữ'}</td>
                          <td style={{ padding: '10px 8px' }}>{c.enrolled}</td>
                          <td style={{ padding: '10px 8px' }}>{c.completed} ({c.completion_rate}%)</td>
                          <td style={{ padding: '10px 8px' }}>{c.watch_hours} giờ</td>
                          <td style={{ padding: '10px 8px', color: '#f59e0b' }}>{c.avg_rating > 0 ? `${c.avg_rating} ★` : 'Mới'}</td>
                          <td style={{ padding: '10px 8px' }}>{c.like_count}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Lessons Retention Breakdown (YouTube Studio style) */}
          <div className="panel" style={{ padding: '20px' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: '16px' }}>Phân tích giữ chân theo từng bài giảng (Video Retention)</h3>
            <p className="small" style={{ margin: '0 0 14px', color: 'var(--text-muted)' }}>
              Đo số người đã xem, tỷ lệ hoàn thành ≥ 90% và tỷ lệ giữ chân trung bình trên thời lượng video.
            </p>
            {data.lessons_breakdown.length === 0 ? (
              <p className="small" style={{ color: 'var(--text-muted)' }}>Chưa có bài giảng nào có dữ liệu video.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {data.lessons_breakdown.map(l => (
                  <div key={l.lesson_id} style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', display: 'grid', gridTemplateColumns: 'minmax(180px, 2fr) 1fr 1fr minmax(140px, 1.4fr)', gap: '12px', alignItems: 'center' }}>
                    <div>
                      <strong style={{ fontSize: '14px', display: 'block' }}>{l.lesson_title}</strong>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{l.course_title}</span>
                    </div>
                    <div style={{ fontSize: '13px' }}>
                      <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>Người xem</span>
                      <strong>{l.viewers}</strong> <span className="small" style={{ color: 'var(--text-muted)' }}>({l.completed_count} xong)</span>
                    </div>
                    <div style={{ fontSize: '13px' }}>
                      <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>Xem TB / Thời lượng</span>
                      <strong>{Math.floor(l.avg_watched_sec / 60)}:{String(l.avg_watched_sec % 60).padStart(2, '0')}</strong> / {Math.floor(l.duration_sec / 60)}:{String(l.duration_sec % 60).padStart(2, '0')}
                    </div>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Giữ chân</span>
                        <strong style={{ color: 'var(--green)' }}>{l.retention_rate}%</strong>
                      </div>
                      <div style={{ height: '7px', borderRadius: '99px', background: 'var(--border-color)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${l.retention_rate}%`, background: 'var(--green)', borderRadius: '99px' }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
