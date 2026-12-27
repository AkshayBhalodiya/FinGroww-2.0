import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AcademyCourseDto, NewsArticleDto, QuarterlyResultDto } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { useSession } from '../src/components/ui';
import { MobileErrorBanner, MobileLoader, StatusBadge } from '../src/components/MobilePrimitives';
import { BarList, Meter, SplitBar } from '../src/components/MobileCharts';

type Segment = 'news' | 'results' | 'academy';
const CATEGORIES = ['', 'MARKETS', 'COMPANY', 'ECONOMY', 'IPO'] as const;
const pct = (n?: number) => (n === undefined ? '-' : `${n >= 0 ? '+' : ''}${n}%`);
const tone = (n?: number) => ((n ?? 0) >= 0 ? colors.bullish : colors.bearish);

export default function DiscoverScreen() {
  const [segment, setSegment] = useState<Segment>('news');
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Remount the sections after signing in or out; tab screens otherwise keep the old result.
  const signedIn = useSession();
  const [refreshing, setRefreshing] = useState(false);

  function onRefresh() {
    setRefreshing(true);
    setReloadKey((k) => k + 1);
    setTimeout(() => setRefreshing(false), 600);
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandPrimary} />}
    >
      <View style={styles.tabs}>
        {([['news', 'News'], ['results', 'Results'], ['academy', 'Academy']] as const).map(([k, label]) => (
          <Pressable key={k} onPress={() => { setSegment(k); setError(null); }} style={[styles.tab, segment === k && styles.tabActive]}>
            <Text style={[styles.tabText, segment === k && { color: colors.textPrimary }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {error && <MobileErrorBanner message={error} />}
      {segment === 'news' && <News key={`n${reloadKey}${signedIn}`} onError={setError} />}
      {segment === 'results' && <Results key={`r${reloadKey}${signedIn}`} onError={setError} />}
      {segment === 'academy' && <Academy key={`a${reloadKey}${signedIn}`} onError={setError} />}
    </ScrollView>
  );
}

function News({ onError }: { onError: (m: string | null) => void }) {
  const [category, setCategory] = useState<string>('');
  const [items, setItems] = useState<NewsArticleDto[] | null>(null);
  useEffect(() => {
    setItems(null);
    mobileApiClient.listNews({ category: category || undefined }).then((r) => setItems(r.data)).catch((e) => onError((e as Error).message));
  }, [category, onError]);
  return (
    <>
      <Text style={styles.note}>Sample headlines (CURATED_NEWS_FEED), not a live news wire.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
        {CATEGORIES.map((c) => (
          <Pressable key={c || 'all'} onPress={() => setCategory(c)} style={[styles.chip, category === c && styles.chipActive]}>
            <Text style={[styles.chipText, category === c && { color: colors.textPrimary }]}>{c || 'All'}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {!items && <MobileLoader label="Loading news..." />}
      {items && items.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.title}>Sentiment of these headlines</Text>
          <SplitBar parts={[
            { label: 'Positive', value: items.filter((n) => n.sentiment === 'POSITIVE').length, color: colors.bullish },
            { label: 'Neutral', value: items.filter((n) => n.sentiment === 'NEUTRAL').length, color: colors.textMuted },
            { label: 'Negative', value: items.filter((n) => n.sentiment === 'NEGATIVE').length, color: colors.bearish },
          ]} />
        </View>
      )}
      {items?.map((n) => (
        <View key={n.id} style={styles.card}>
          <Text style={styles.muted}>{n.source} · {ago(n.publishedAt)}</Text>
          <Text style={styles.title}>{n.title}</Text>
          <Text style={styles.muted}>{n.summary}</Text>
          <View style={styles.rowWrap}>
            <StatusBadge label={n.sentiment} tone={n.sentiment === 'POSITIVE' ? 'bullish' : n.sentiment === 'NEGATIVE' ? 'bearish' : 'info'} />
            {n.instrumentTags.map((t) => <Text key={t} style={styles.tag}>{t}</Text>)}
          </View>
        </View>
      ))}
    </>
  );
}

function ago(iso: string): string {
  const h = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 3600000));
  return h < 1 ? 'just now' : h < 24 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
}

function Results({ onError }: { onError: (m: string | null) => void }) {
  const [rows, setRows] = useState<QuarterlyResultDto[] | null>(null);
  useEffect(() => {
    mobileApiClient.listResults().then((r) => setRows(r.data)).catch((e) => onError((e as Error).message));
  }, [onError]);
  if (!rows) return <MobileLoader label="Loading results..." />;
  return (
    <>
      <Text style={styles.note}>Sample results calendar (CURATED_MVP_FEED); confirm with exchange filings.</Text>
      {rows.some((r) => r.status === 'DECLARED') && (
        <View style={styles.card}>
          <Text style={styles.title}>Profit (PAT) growth, year on year</Text>
          <BarList diverging format={(v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%'} rows={rows.filter((r) => r.patYoYPercent !== undefined).map((r) => ({ label: r.symbol, value: r.patYoYPercent as number }))} />
          <Text style={[styles.title, { marginTop: 8 }]}>Revenue growth, year on year</Text>
          <BarList diverging format={(v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%'} rows={rows.filter((r) => r.revenueYoYPercent !== undefined).map((r) => ({ label: r.symbol, value: r.revenueYoYPercent as number }))} />
        </View>
      )}
      {rows.map((r) => (
        <View key={r.id} style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>{r.symbol} <Text style={styles.muted}>{r.quarter}</Text></Text>
            {r.verdict ? (
              <StatusBadge label={r.verdict} tone={r.verdict === 'BEAT' ? 'bullish' : r.verdict === 'MISS' ? 'bearish' : 'warning'} />
            ) : (
              <StatusBadge label="Upcoming" tone="info" />
            )}
          </View>
          <Text style={styles.muted}>{r.company} · {r.resultDate}</Text>
          {r.status === 'DECLARED' && (
            <Text style={styles.tabular}>
              Revenue ₹{r.revenueCr?.toLocaleString('en-IN')} Cr <Text style={{ color: tone(r.revenueYoYPercent) }}>{pct(r.revenueYoYPercent)}</Text>
              {'  ·  '}PAT ₹{r.patCr?.toLocaleString('en-IN')} Cr <Text style={{ color: tone(r.patYoYPercent) }}>{pct(r.patYoYPercent)}</Text>
            </Text>
          )}
        </View>
      ))}
    </>
  );
}

function Academy({ onError }: { onError: (m: string | null) => void }) {
  const [courses, setCourses] = useState<AcademyCourseDto[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ lessonId: string; correct: boolean } | null>(null);

  useEffect(() => {
    mobileApiClient.listAcademyCourses().then((r) => setCourses(r.data)).catch((e) => onError((e as Error).message));
  }, [onError]);

  async function answer(lessonId: string, idx?: number) {
    onError(null);
    try {
      const res = (await mobileApiClient.answerAcademyLesson(lessonId, idx)).data;
      setFeedback({ lessonId, correct: res.correct });
      setCourses((cur) => cur?.map((c) => (c.id === res.course.id ? res.course : c)) ?? cur);
    } catch (e) {
      onError((e as Error).message);
    }
  }

  if (!courses) return <MobileLoader label="Loading academy..." />;
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.title}>Your learning progress</Text>
        {courses.map((c) => (
          <Meter key={c.id} label={c.title} value={c.progressPercent} display={c.completedLessons + '/' + c.totalLessons + ' lessons'} color={c.progressPercent === 100 ? colors.bullish : colors.brandPrimary} />
        ))}
      </View>
      {courses.map((c) => (
        <View key={c.id} style={styles.card}>
          <Text style={styles.title}>{c.title}</Text>
          <Text style={styles.muted}>{c.level} · {c.description}</Text>
          <View style={styles.bar}><View style={[styles.barFill, { width: `${c.progressPercent}%` }]} /></View>
          <Text style={styles.muted}>{c.completedLessons}/{c.totalLessons} lessons · {c.progressPercent}%</Text>
          {c.lessons.map((l) => {
            const open = openId === l.id;
            return (
              <View key={l.id} style={styles.lesson}>
                <Pressable onPress={() => { setOpenId(open ? null : l.id); setFeedback(null); }} style={styles.rowBetween}>
                  <Text style={styles.strong}>{l.completed ? '✓ ' : '○ '}{l.title}</Text>
                  <Text style={styles.muted}>{l.minutes} min</Text>
                </Pressable>
                {open && (
                  <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
                    {l.body.map((p, i) => <Text key={i} style={styles.body}>{p}</Text>)}
                    {l.quiz ? (
                      <View style={styles.quiz}>
                        <Text style={styles.strong}>{l.quiz.question}</Text>
                        {l.quiz.options.map((o, i) => (
                          <Pressable key={i} onPress={() => void answer(l.id, i)} style={styles.option}>
                            <Text style={styles.strong}>{o}</Text>
                          </Pressable>
                        ))}
                        {feedback?.lessonId === l.id && (
                          <Text style={{ color: feedback.correct ? colors.bullish : colors.bearish, fontWeight: '700' }}>
                            {feedback.correct ? 'Correct — lesson completed.' : 'Not quite. Re-read the lesson and try again.'}
                          </Text>
                        )}
                      </View>
                    ) : (
                      !l.completed && (
                        <Pressable onPress={() => void answer(l.id)} style={styles.primaryBtn}>
                          <Text style={styles.primaryText}>Mark complete</Text>
                        </Pressable>
                      )
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ))}
      <Text style={styles.muted}>Educational content only; not investment advice.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: radii.full, backgroundColor: colors.bgSurface },
  tabActive: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: tints.brand },
  tabText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
  note: { color: colors.warning, fontSize: 12 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radii.full, backgroundColor: colors.bgElevated },
  chipActive: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: tints.brand },
  chipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: colors.bgSurface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderSubtle, padding: spacing.lg, gap: spacing.sm },
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  strong: { color: colors.textPrimary, fontWeight: '700', flexShrink: 1 },
  muted: { color: colors.textSecondary, fontSize: 12 },
  body: { color: colors.textSecondary, lineHeight: 20 },
  tabular: { color: colors.textPrimary, fontVariant: ['tabular-nums'], fontSize: 13 },
  tag: { color: colors.info, fontSize: 12, fontWeight: '700' },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.bgElevated },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.bullish },
  lesson: { borderTopWidth: 1, borderTopColor: colors.borderSubtle, paddingTop: spacing.sm },
  quiz: { backgroundColor: colors.bgElevated, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
  option: { borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: radii.md, padding: spacing.md },
  primaryBtn: { alignSelf: 'flex-start', backgroundColor: colors.brandPrimary, borderRadius: radii.full, paddingVertical: 8, paddingHorizontal: 14 },
  primaryText: { color: colors.textPrimary, fontWeight: '800' },
});
