import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { components } from '@lms/api-client';
import { session } from './session';
import { useTheme } from './theme';

type StudioAnalytics = components['schemas']['InstructorStudioAnalyticsDto'];
type AdminOverview = components['schemas']['AdminAnalyticsOverviewDto'];
type Course = components['schemas']['CourseDto'];

export function InstructorStudioView({
  courses,
  onOpenCourse,
}: {
  courses: Course[];
  onOpenCourse?: (course: Course) => void;
}) {
  const { colors } = useTheme();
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
      if (res.data) setData(res.data);
      else if (res.error) setError(res.error.message || 'Chưa tải được dữ liệu Studio.');
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }, [days, selectedCourseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxEnroll = Math.max(1, ...(data?.daily_series.map(d => d.enrollments) ?? [1]));

  return (
    <View style={{ gap: 14 }}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.eyebrow, { color: colors.primary }]}>INSTRUCTOR STUDIO</Text>
        <Text style={[styles.title, { color: colors.text }]}>Phân tích số liệu bài giảng</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          Theo dõi lượt đăng ký, thời lượng xem và mức giữ chân học viên trên từng video.
        </Text>

        {/* Timeframe filter */}
        <View style={styles.pillRow}>
          {[7, 30, 90, 365].map(d => {
            const active = days === d;
            return (
              <TouchableOpacity
                key={d}
                style={[
                  styles.pill,
                  { backgroundColor: active ? colors.primary : colors.cardElevated, borderColor: active ? colors.primary : colors.border },
                ]}
                onPress={() => setDays(d)}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#fff' : colors.text }}>
                  {d === 365 ? '1 năm' : `${d} ngày`}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Course filter */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={[
                styles.pill,
                { backgroundColor: !selectedCourseId ? colors.primary : colors.cardElevated, borderColor: !selectedCourseId ? colors.primary : colors.border },
              ]}
              onPress={() => setSelectedCourseId('')}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: !selectedCourseId ? '#fff' : colors.text }}>
                Tất cả ({courses.length})
              </Text>
            </TouchableOpacity>
            {courses.map(c => {
              const active = selectedCourseId === c.id;
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[
                    styles.pill,
                    { backgroundColor: active ? colors.primary : colors.cardElevated, borderColor: active ? colors.primary : colors.border },
                  ]}
                  onPress={() => setSelectedCourseId(c.id)}
                >
                  <Text style={{ fontSize: 12, fontWeight: '600', color: active ? '#fff' : colors.text }} numberOfLines={1}>
                    {c.title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      </View>

      {error ? (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: '#dc2626' }]}>
          <Text style={{ color: '#dc2626', fontSize: 13 }}>{error}</Text>
        </View>
      ) : null}

      {loading && !data ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
      ) : data ? (
        <>
          {/* KPIs */}
          <View style={styles.kpiGrid}>
            {[
              { label: 'Tổng học viên', value: String(data.overview.total_enrollments), sub: `+${data.overview.new_enrollments} mới` },
              { label: 'Tổng giờ xem', value: `${data.overview.total_watch_hours}h`, sub: 'Thời lượng hợp lệ' },
              { label: 'Hoàn thành TB', value: `${data.overview.avg_completion_rate}%`, sub: `${data.overview.total_courses} khóa học` },
              { label: 'Điểm Quiz TB', value: data.overview.avg_quiz_score !== null ? `${data.overview.avg_quiz_score}` : '--', sub: 'Thang điểm 100' },
              { label: 'Đánh giá TB', value: data.overview.avg_rating > 0 ? `${data.overview.avg_rating} ★` : 'Mới', sub: `${data.overview.total_likes} lượt thích` },
            ].map(item => (
              <View key={item.label} style={[styles.kpiBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>{item.label}</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]}>{item.value}</Text>
                <Text style={[styles.kpiSub, { color: colors.primary }]}>{item.sub}</Text>
              </View>
            ))}
          </View>

          {/* Daily Trend Bars */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Đăng ký mới ({data.daily_series.slice(-10).length} ngày gần nhất)</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 96, gap: 6, marginTop: 10 }}>
              {data.daily_series.slice(-10).map(pt => (
                <View key={pt.date} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                  <View
                    style={{
                      width: '70%',
                      height: Math.max(4, Math.round((pt.enrollments / maxEnroll) * 68)),
                      backgroundColor: colors.primary,
                      borderRadius: 4,
                      opacity: pt.enrollments > 0 ? 1 : 0.25,
                    }}
                  />
                  <Text style={{ fontSize: 9, color: colors.textMuted, marginTop: 4 }}>{pt.date}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Courses Breakdown */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Hiệu suất từng khóa học</Text>
            {data.courses_breakdown.length === 0 ? (
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 6 }}>Chưa có dữ liệu khóa học.</Text>
            ) : (
              data.courses_breakdown.map(c => {
                const matched = courses.find(item => item.id === c.course_id);
                return (
                  <TouchableOpacity
                    key={c.course_id}
                    disabled={!matched || !onOpenCourse}
                    onPress={() => matched && onOpenCourse?.(matched)}
                    style={[styles.rowCard, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{c.title}</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>
                      {c.enrolled} học viên · Hoàn thành {c.completion_rate}% · {c.watch_hours}h xem · {c.like_count} thích
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}
          </View>

          {/* Video Retention Breakdown */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Giữ chân học viên theo bài giảng</Text>
            {data.lessons_breakdown.length === 0 ? (
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 6 }}>Chưa có dữ liệu người xem video.</Text>
            ) : (
              data.lessons_breakdown.map(l => (
                <View key={l.lesson_id} style={[styles.rowCard, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, flex: 1 }}>{l.lesson_title}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>{l.retention_rate}%</Text>
                  </View>
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                    {l.course_title} · {l.viewers} người xem ({l.completed_count} hoàn thành)
                  </Text>
                  <View style={{ height: 6, borderRadius: 4, backgroundColor: colors.border, marginTop: 8, overflow: 'hidden' }}>
                    <View style={{ height: '100%', width: `${l.retention_rate}%`, backgroundColor: colors.primary }} />
                  </View>
                </View>
              ))
            )}
          </View>
        </>
      ) : null}
    </View>
  );
}

export function AdminAnalyticsView() {
  const { colors } = useTheme();
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await session.api.GET('/api/v1/admin/analytics/overview', {
        params: { query: { days: String(days) } } as never,
      });
      if (res.data) setData(res.data);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} />;
  if (!data) return null;

  const totalSessions = Math.max(1, data.platform_split.web_sessions + data.platform_split.mobile_sessions);
  const webPct = Math.round((data.platform_split.web_sessions / totalSessions) * 100);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 12 }]}>
      <Text style={[styles.eyebrow, { color: colors.primary }]}>PHÂN TÍCH HỆ THỐNG</Text>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Thống kê người dùng App & Web</Text>

      <View style={styles.pillRow}>
        {[7, 30, 90, 365].map(d => {
          const active = days === d;
          return (
            <TouchableOpacity
              key={d}
              style={[
                styles.pill,
                { backgroundColor: active ? colors.primary : colors.cardElevated, borderColor: active ? colors.primary : colors.border },
              ]}
              onPress={() => setDays(d)}
            >
              <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#fff' : colors.text }}>
                {d === 365 ? '1 năm' : `${d} ngày`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={[styles.kpiGrid, { marginTop: 12 }]}>
        {[
          { label: 'Phiên hoạt động', value: String(data.kpis.active_users), sub: `+${data.kpis.new_users} user mới` },
          { label: 'Tổng đăng ký', value: String(data.kpis.total_enrollments), sub: `+${data.kpis.new_enrollments} trong kỳ` },
          { label: 'Giờ học toàn sàn', value: `${data.kpis.total_watch_hours}h`, sub: `${data.kpis.published_courses} khóa mở` },
          { label: 'Tương tác AI', value: String(data.kpis.total_ai_chats), sub: `${data.kpis.ai_chats_period} lượt trong kỳ` },
        ].map(item => (
          <View key={item.label} style={[styles.kpiBox, { backgroundColor: colors.cardElevated, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>{item.label}</Text>
            <Text style={[styles.kpiValue, { color: colors.text }]}>{item.value}</Text>
            <Text style={[styles.kpiSub, { color: colors.primary }]}>{item.sub}</Text>
          </View>
        ))}
      </View>

      <View style={{ marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: colors.cardElevated, borderWidth: 1, borderColor: colors.border }}>
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 4 }}>
          Tỷ lệ Web vs App Mobile
        </Text>
        <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 6 }}>
          Web: {data.platform_split.web_users} user ({data.platform_split.web_sessions} phiên) · App: {data.platform_split.mobile_users} user ({data.platform_split.mobile_sessions} phiên)
        </Text>
        <View style={{ height: 7, borderRadius: 4, backgroundColor: '#3b82f6', overflow: 'hidden' }}>
          <View style={{ width: `${webPct}%`, height: '100%', backgroundColor: colors.primary }} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, borderWidth: 1, padding: 14 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7, marginBottom: 4 },
  title: { fontSize: 18, fontWeight: '800' },
  subtitle: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  pill: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiBox: { width: '48%', borderRadius: 10, borderWidth: 1, padding: 12 },
  kpiLabel: { fontSize: 11, fontWeight: '700' },
  kpiValue: { fontSize: 20, fontWeight: '800', marginTop: 4 },
  kpiSub: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  rowCard: { marginTop: 10, borderRadius: 10, borderWidth: 1, padding: 12 },
});
