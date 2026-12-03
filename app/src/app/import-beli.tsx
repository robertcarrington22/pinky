// Import from Beli (Robert, Dec 2, 2026; set like the Ledger place card Dec 3). /import-beli: how to record, then Pinky reads the
// recording on the phone, finds each place in New York, and shows the list before anything is
// added: the sure ones ticked, the close ones asked about ("Is this the one?"), the rest said
// plainly (outside New York, couldn't find, skipped by the recording). One tap adds them.
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, SectionList, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Glyph';
import { Postmark } from '@/components/Signature';
import { Text } from '@/components/Text';
import { useStore } from '@/data/store';
import { canImportBeli, matchRows, pickRecordings, readRecordings, saveMatches, stopReading, type Match } from '@/features/import/beliImport';
import { isWantList, missingRanks, type BeliRow } from '@/lib/beli';
import { shortDate } from '@/lib/dates';
import { heatText } from '@/lib/heat';
import { formatScore } from '@/lib/score';
import { fonts, radius, usePalette } from '@/theme';

type Stage = 'intro' | 'reading' | 'finding' | 'review' | 'saving' | 'done';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const runs = (r: [number, number][]) =>
  r
    .slice(0, 3)
    .map(([a, b]) => (a === b ? `#${a}` : `#${a}–${b}`))
    .join(', ') + (r.length > 3 ? ` and ${r.length - 3} more` : '');

export default function ImportBeli() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const visits = useStore((s) => s.visits);
  const [stage, setStage] = useState<Stage>('intro');
  const [progress, setProgress] = useState(0);
  const [rows, setRows] = useState<BeliRow[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  // rank -> in or out. Sure ones start in, "Is this the one?" ones start out.
  const [picked, setPicked] = useState<Map<number, boolean>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  // Stop pressed while reading: the cancelled read ends quietly.
  const stopped = useRef(false);

  const mine = useMemo(() => new Set(visits.filter((v) => v.userId === meId).map((v) => v.placeId)), [visits, meId]);
  const want = isWantList(rows);

  const start = async () => {
    setProblem(null);
    const uris = await pickRecordings().catch(() => []);
    if (!uris.length) return;
    setStage('reading');
    setProgress(0);
    stopped.current = false;
    let read: BeliRow[];
    try {
      read = await readRecordings(uris, setProgress);
    } catch {
      if (stopped.current) return;
      setStage('intro');
      setProblem('Pinky couldn’t read that video. Try recording it again.');
      return;
    }
    // A second recording fills in what the first skipped: the rank decides which row is which.
    const merged = new Map(rows.map((r) => [r.rank, r]));
    for (const r of read) if (!merged.has(r.rank) || r.seen > merged.get(r.rank)!.seen) merged.set(r.rank, r);
    const all = [...merged.values()].sort((a, b) => a.rank - b.rank);
    if (stopped.current) return;
    if (!all.length) {
      setStage('intro');
      setProblem('Pinky didn’t find a Beli list in that video. Record your Been list while you scroll through it, then try again.');
      return;
    }
    setRows(all);
    setStage('finding');
    setProgress(0);
    const found = await matchRows(all, setProgress).catch(() => null);
    if (!found) {
      setStage('intro');
      setProblem('Pinky couldn’t reach New York’s places just now. Check your connection and try again.');
      return;
    }
    setMatches(found);
    setPicked((prev) => {
      const next = new Map<number, boolean>();
      for (const m of found) if (m.poi) next.set(m.row.rank, prev.get(m.row.rank) ?? m.sure === 'sure');
      return next;
    });
    setStage('review');
  };

  const onMap = (m: Match) => !!m.poi?.placeId && mine.has(m.poi.placeId);
  const sure = matches.filter((m) => m.poi && m.sure === 'sure' && !onMap(m));
  const check = matches.filter((m) => m.poi && m.sure === 'check' && !onMap(m));
  const already = matches.filter((m) => m.poi && onMap(m));
  const outside = matches.filter((m) => m.outside);
  const lost = matches.filter((m) => !m.outside && !m.poi);
  const chosen = [...sure, ...check].filter((m) => picked.get(m.row.rank));
  const gaps = missingRanks(rows);

  const toggle = (rank: number) => {
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    setPicked((prev) => new Map(prev).set(rank, !prev.get(rank)));
  };

  const save = async () => {
    setStage('saving');
    try {
      const n = await saveMatches(chosen, want);
      setAdded(n);
      setStage('done');
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setStage('review');
      setProblem('Pinky couldn’t add them just now. Check your connection and try again; nothing was lost.');
    }
  };

  const stop = () => {
    stopped.current = true;
    stopReading();
    setStage('intro');
  };
  const again = () => {
    setRows([]);
    setMatches([]);
    setPicked(new Map());
    setProblem(null);
    setStage('intro');
  };

  const back = (
    <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
      <Pressable
        onPress={() => {
          if (stage === 'reading') stop();
          router.back();
        }}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={({ pressed }) => [styles.backBtn, { backgroundColor: p.fill, opacity: pressed ? 0.6 : 1 }]}
      >
        <Icon name="chevron-left" size={22} color={p.ink} />
      </Pressable>
    </View>
  );

  if (!canImportBeli) {
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <View style={styles.pad}>
          <Text style={[styles.kicker, { color: p.ink2 }]}>Import · from Beli</Text>
          <Text style={[styles.title, { color: p.ink }]}>Bring your list with you</Text>
          <Text style={[styles.body, { color: p.ink2 }]}>This needs the newest Pinky on iPhone. Update from the App Store, then come back here.</Text>
        </View>
      </View>
    );
  }

  // 1. How to record: steps as Ledger rows, one ink button.
  if (stage === 'intro') {
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <View style={styles.pad}>
          <Animated.View entering={FadeInDown.duration(280)}>
            <Text style={[styles.kicker, { color: p.ink2 }]}>Import · from Beli</Text>
            <Text style={[styles.title, { color: p.ink }]}>Bring your list with you</Text>
            <View style={styles.mark}>
              <Postmark>Read on your phone · never uploaded</Postmark>
            </View>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(60).duration(280)} style={[styles.rows, { borderTopColor: p.hairline }]}>
            <StepRow icon="record-circle-outline" text="Start a screen recording from Control Center." />
            <StepRow icon="gesture-swipe-up" text="Open your Been list in Beli (or Want to Try) and scroll to the bottom, about a screen a second." />
            <StepRow icon="movie-open-outline" text="Stop the recording, come back here and pick the video." />
          </Animated.View>
          {problem ? <Text style={[styles.problem, { color: p.ink }]}>{problem}</Text> : null}
        </View>
        <Animated.View entering={FadeInDown.delay(120).duration(280)} style={[styles.panel, styles.dock, { backgroundColor: p.fill, marginBottom: insets.bottom + 14 }]}>
          <Text style={[styles.panelText, { color: p.ink2 }]}>Your scores come too. Want to Try lists land on your list. Visit dates stay blank, so nothing shows up as new to friends.</Text>
          <InkButton icon="movie-open-outline" label="Pick the recording" onPress={start} />
        </Animated.View>
      </View>
    );
  }

  // 2. Reading, finding, adding: one big number, a thin bar, the names as they arrive.
  if (stage === 'reading' || stage === 'finding' || stage === 'saving') {
    const pct = Math.round(progress * 100);
    const big = stage === 'reading' ? `${pct}%` : stage === 'finding' ? String(rows.length) : String(chosen.length);
    const mark = stage === 'reading' ? 'Reading on your phone' : stage === 'finding' ? `Finding · ${pct}%` : 'Adding';
    const line = stage === 'reading' ? 'of the recording read' : stage === 'finding' ? 'places read, now finding each one in New York' : 'places going on your map';
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <Animated.View entering={FadeIn.duration(240)} style={styles.pad}>
          <View style={{ marginTop: 28 }}>
            <Postmark>{mark}</Postmark>
          </View>
          <Text style={[styles.big, { color: p.ink }]}>{big}</Text>
          <Text style={[styles.body, styles.tight, { color: p.ink2 }]}>{line}</Text>
          {stage !== 'saving' ? (
            <View style={[styles.track, { backgroundColor: p.hairline }]}>
              <View style={[styles.bar, { backgroundColor: p.ink, width: `${pct}%` }]} />
            </View>
          ) : null}
          {stage === 'finding' && (
            <View style={[styles.rows, { borderTopColor: p.hairline, marginTop: 18 }]}>
              {rows.slice(0, 6).map((r, i) => (
                <Animated.View key={r.rank} entering={FadeInDown.delay(60 * i).duration(260)} style={[styles.row, { borderBottomColor: p.hairline }]}>
                  <Text style={[styles.rowName, { color: i < 3 ? p.ink : p.ink3 }]} numberOfLines={1}>
                    {r.name}
                  </Text>
                  {r.score !== null ? <Text style={[styles.rowScore, { color: i < 3 ? heatText(r.score, p.bg, p.ink) : p.ink3 }]}>{formatScore(r.score)}</Text> : null}
                </Animated.View>
              ))}
            </View>
          )}
        </Animated.View>
        {stage === 'reading' && (
          <View style={[styles.dock, { marginBottom: insets.bottom + 14 }]}>
            <OutlineButton label="Stop" onPress={stop} />
          </View>
        )}
      </View>
    );
  }

  // 4. Done: the number, the words, see your map or add another.
  if (stage === 'done') {
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <Animated.View entering={FadeInDown.duration(300)} style={styles.pad}>
          <View style={{ marginTop: 40 }}>
            <Postmark>{`Added · ${shortDate(new Date().toISOString())}`}</Postmark>
          </View>
          <Text style={[styles.big, { color: p.ink }]}>{added}</Text>
          <Text style={[styles.title, { color: p.ink }]}>{added === 1 ? (want ? 'place on your list' : 'place on your map') : want ? 'places on your list' : 'places on your map'}</Text>
          <Text style={[styles.body, { color: p.ink2 }]}>
            {want ? 'Waiting for you. Friends won’t see them as visits.' : 'With your Beli scores. Friends won’t see them as new visits. Change any score on the place card.'}
          </Text>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(80).duration(280)} style={[styles.panel, styles.dock, styles.pair, { backgroundColor: p.fill, marginBottom: insets.bottom + 14 }]}>
          <View style={{ flex: 1 }}>
            <InkButton icon="map-outline" label="See your map" onPress={() => router.replace('/')} />
          </View>
          <View style={{ flex: 1 }}>
            <OutlineButton label="Add another" onPress={again} />
          </View>
        </Animated.View>
      </View>
    );
  }

  // 3. Review: a postmark of the counts, then Ledger rows with ticks on the right.
  const mark = [
    check.length ? `${check.length} to check` : null,
    sure.length ? `${sure.length} sure` : null,
    already.length ? `${already.length} on your map` : null,
    outside.length ? `${outside.length} outside NY` : null,
    lost.length ? `${lost.length} not found` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const sections = [
    ...(check.length ? [{ key: 'check', title: 'Is this the one?', data: check }] : []),
    ...(sure.length ? [{ key: 'sure', title: want ? 'Your Want to Try list' : 'Your places', data: sure }] : []),
  ];

  return (
    <View style={[styles.fill, { backgroundColor: p.bg }]}>
      {back}
      <SectionList
        sections={sections}
        keyExtractor={(m) => String(m.row.rank)}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
        ListHeaderComponent={
          <Animated.View entering={FadeInDown.duration(280)} style={styles.pad}>
            <Postmark>{mark}</Postmark>
            <Text style={[styles.title, styles.reviewTitle, { color: p.ink }]}>
              {check.length ? 'Is this the one?' : `Pinky found ${plural(sure.length, 'place')}`}
            </Text>
            {check.length ? <Text style={[styles.body, styles.tight, { color: p.ink2 }]}>Close, but not certain. Tick the ones that are right.</Text> : null}
            {gaps.length ? (
              <View style={[styles.panel, { backgroundColor: p.fill, marginTop: 16 }]}>
                <Text style={[styles.panelText, { color: p.ink }]}>
                  The recording went by {runs(gaps)} too fast to read. Record just that part again and Pinky adds it to this list.
                </Text>
                <OutlineButton label="Add a recording" onPress={start} />
              </View>
            ) : null}
            {problem ? <Text style={[styles.problem, { color: p.ink }]}>{problem}</Text> : null}
          </Animated.View>
        }
        renderSectionHeader={({ section }) =>
          section.key === 'check' ? <View style={{ height: 8 }} /> : <Text style={[styles.section, { color: p.ink2 }]}>{section.title}</Text>
        }
        renderItem={({ item: m, section, index }) => {
          const on = !!picked.get(m.row.rank);
          const score = want ? null : m.row.score;
          const first = index === 0;
          return (
            <Pressable
              onPress={() => toggle(m.row.rank)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${m.poi!.name}${section.key === 'check' ? `, Beli says ${m.row.name}` : ''}`}
              style={({ pressed }) => [styles.row, styles.inset, { borderBottomColor: p.hairline, borderTopColor: p.hairline, borderTopWidth: first ? StyleSheet.hairlineWidth : 0, opacity: pressed ? 0.6 : 1 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowName, { color: p.ink }]} numberOfLines={1}>
                  {m.poi!.name}
                </Text>
                <Text style={[styles.rowSub, { color: p.ink3 }]} numberOfLines={1}>
                  {section.key === 'check'
                    ? `Beli says ${m.row.name}${m.poi!.address ? ` · ${m.poi!.address}` : ''}`
                    : [m.row.cuisine, m.row.area?.split(',')[0]].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {score !== null ? <Text style={[styles.rowScore, { color: heatText(score, p.bg, p.ink) }]}>{formatScore(score)}</Text> : null}
              <View style={[styles.tick, on ? { backgroundColor: p.ink, borderColor: p.ink } : { borderColor: p.ink3 }]}>
                {on ? <Icon name="check" size={14} color={p.bg} /> : null}
              </View>
            </Pressable>
          );
        }}
        ListFooterComponent={
          lost.length || outside.length ? (
            <View style={styles.pad}>
              {lost.length ? (
                <>
                  <Text style={[styles.section, styles.flush, { color: p.ink2 }]}>Couldn’t find</Text>
                  <Text style={[styles.small, { color: p.ink2 }]}>{lost.map((m) => m.row.name).join(', ')}. Add any of them from search.</Text>
                </>
              ) : null}
              {outside.length ? (
                <>
                  <Text style={[styles.section, styles.flush, { color: p.ink2 }]}>Outside New York</Text>
                  <Text style={[styles.small, { color: p.ink2 }]}>{outside.map((m) => m.row.name).join(', ')}. Pinky is New York only for now.</Text>
                </>
              ) : null}
            </View>
          ) : null
        }
      />
      <View style={[styles.dock, styles.floating, { paddingBottom: insets.bottom + 14 }]}>
        <InkButton label={chosen.length ? `Add ${plural(chosen.length, 'place')}` : 'Tick the places to add'} onPress={save} disabled={!chosen.length} />
      </View>
    </View>
  );
}

/** A step, as a Ledger row: outline icon, words. */
function StepRow({ icon, text }: { icon: IconName; text: string }) {
  const p = usePalette();
  return (
    <View style={[styles.row, styles.step, { borderBottomColor: p.hairline }]}>
      <Icon name={icon} size={18} color={p.ink2} />
      <Text style={[styles.stepText, { color: p.ink }]}>{text}</Text>
    </View>
  );
}

function InkButton({ label, onPress, icon, disabled }: { label: string; onPress: () => void; icon?: IconName; disabled?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, { backgroundColor: p.ink, opacity: disabled ? 0.35 : pressed ? 0.85 : 1 }]}
    >
      {icon ? <Icon name={icon} size={17} color={p.bg} /> : null}
      <Text style={[styles.buttonText, { color: p.bg }]}>{label}</Text>
    </Pressable>
  );
}

function OutlineButton({ label, onPress }: { label: string; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.button, styles.outline, { borderColor: p.ink3, opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[styles.buttonText, { color: p.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', marginHorizontal: 14 },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: 20, paddingTop: 16 },
  kicker: { fontSize: 13.5, lineHeight: 18 },
  title: { ...fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, marginTop: 4 },
  reviewTitle: { marginTop: 6 },
  mark: { marginTop: 10 },
  big: { ...fonts.display, fontSize: 88, lineHeight: 92, letterSpacing: -3.4, marginTop: 6, fontVariant: ['tabular-nums'] },
  body: { fontSize: 15.5, lineHeight: 22, marginTop: 10 },
  tight: { marginTop: 4 },
  small: { fontSize: 14, lineHeight: 20 },
  rows: { marginTop: 22, borderTopWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  inset: { marginHorizontal: 20 },
  step: { minHeight: 54, alignItems: 'flex-start' },
  stepText: { flex: 1, fontSize: 14.5, lineHeight: 20 },
  rowName: { ...fonts.display, fontSize: 19, lineHeight: 23, letterSpacing: -0.3, flex: 1 },
  rowSub: { fontSize: 12.5, marginTop: 1 },
  rowScore: { ...fonts.display, fontSize: 19, lineHeight: 23, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  problem: { fontSize: 14.5, lineHeight: 20, marginTop: 18 },
  panel: { padding: 14, borderRadius: radius.md, gap: 10 },
  panelText: { fontSize: 13.5, lineHeight: 19 },
  dock: { marginTop: 'auto', marginHorizontal: 16 },
  pair: { flexDirection: 'row', gap: 8 },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 0, marginHorizontal: 0, paddingHorizontal: 16, paddingTop: 10 },
  button: { height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  outline: { borderWidth: StyleSheet.hairlineWidth },
  buttonText: { fontSize: 15.5 },
  track: { height: 3, borderRadius: 2, marginTop: 18, overflow: 'hidden' },
  bar: { height: 3, borderRadius: 2 },
  section: { paddingHorizontal: 20, marginTop: 24, marginBottom: 6, fontSize: 13.5 },
  flush: { paddingHorizontal: 0 },
});
