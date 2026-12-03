// Import from Beli (Robert, Dec 2, 2026). /import-beli: how to record, then Pinky reads the
// recording on the phone, finds each place in New York, and shows the list before anything is
// added: the sure ones ticked, the close ones asked about ("Is this the one?"), the rest said
// plainly (outside New York, couldn't find, skipped by the recording). One tap adds them.
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, SectionList, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { useStore } from '@/data/store';
import { canImportBeli, matchRows, pickRecordings, readRecordings, saveMatches, stopReading, type Match } from '@/features/import/beliImport';
import { isWantList, missingRanks, type BeliRow } from '@/lib/beli';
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

  const mine = useMemo(() => new Set(visits.filter((v) => v.userId === meId).map((v) => v.placeId)), [visits, meId]);
  const want = isWantList(rows);

  const start = async () => {
    setProblem(null);
    const uris = await pickRecordings().catch(() => []);
    if (!uris.length) return;
    setStage('reading');
    setProgress(0);
    let read: BeliRow[];
    try {
      read = await readRecordings(uris, setProgress);
    } catch {
      setStage('intro');
      setProblem('Pinky couldn’t read that video. Try recording it again.');
      return;
    }
    // A second recording fills in what the first skipped: the rank decides which row is which.
    const merged = new Map(rows.map((r) => [r.rank, r]));
    for (const r of read) if (!merged.has(r.rank) || r.seen > merged.get(r.rank)!.seen) merged.set(r.rank, r);
    const all = [...merged.values()].sort((a, b) => a.rank - b.rank);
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

  const back = (
    <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
      <Pressable
        onPress={() => {
          if (stage === 'reading') stopReading();
          router.back();
        }}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <Glass style={styles.backGlass} intensity={60}>
          <Icon name="chevron-left" size={24} color={p.ink} />
        </Glass>
      </Pressable>
    </View>
  );

  if (!canImportBeli) {
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <View style={styles.pad}>
          <Text style={[styles.title, { color: p.ink }]}>Bring your Beli list</Text>
          <Text style={[styles.body, { color: p.ink2 }]}>This needs the newest Pinky on iPhone. Update from the App Store, then come back here.</Text>
        </View>
      </View>
    );
  }

  if (stage === 'intro') {
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <View style={styles.pad}>
          <Text style={[styles.kicker, { color: p.ink3 }]}>From Beli</Text>
          <Text style={[styles.title, { color: p.ink }]}>Bring your list with you</Text>
          <Text style={[styles.body, { color: p.ink2 }]}>
            Record your screen while you scroll your Beli list. Pinky reads the recording right here on your phone, finds each place, and keeps your scores. The video never leaves your phone.
          </Text>
          <View style={styles.steps}>
            <Step n="1" text="In Beli, open Your Lists and pick Been (or Want to Try)." />
            <Step n="2" text="Start a screen recording from Control Center." />
            <Step n="3" text="Scroll to the bottom at an easy pace, about a screen a second, then stop the recording." />
          </View>
          {problem ? <Text style={[styles.problem, { color: p.ink }]}>{problem}</Text> : null}
        </View>
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable onPress={start} accessibilityRole="button" style={({ pressed }) => [styles.button, { backgroundColor: p.ink, opacity: pressed ? 0.85 : 1 }]}>
            <Text style={[styles.buttonText, { color: p.bg }]}>Choose the recording</Text>
          </Pressable>
          <Text style={[styles.fine, { color: p.ink3 }]}>Only the places you add are saved. Their visit dates stay blank, so nothing shows up as new to your friends.</Text>
        </View>
      </View>
    );
  }

  if (stage === 'reading' || stage === 'finding' || stage === 'saving') {
    const words =
      stage === 'reading'
        ? { title: 'Reading your list', body: 'On your phone, frame by frame.' }
        : stage === 'finding'
          ? { title: 'Finding your places', body: `${plural(rows.length, 'row')} from Beli, matched to New York.` }
          : { title: 'Adding them to your map', body: plural(chosen.length, 'place') };
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <Animated.View entering={FadeIn.duration(240)} style={[styles.pad, styles.center]}>
          <Text style={[styles.title, { color: p.ink }]}>{words.title}</Text>
          <Text style={[styles.body, { color: p.ink2 }]}>{words.body}</Text>
          {stage !== 'saving' ? (
            <View style={[styles.track, { backgroundColor: p.fill }]}>
              <View style={[styles.bar, { backgroundColor: p.ink, width: `${Math.round(progress * 100)}%` }]} />
            </View>
          ) : null}
        </Animated.View>
      </View>
    );
  }

  if (stage === 'done') {
    return (
      <View style={[styles.fill, { backgroundColor: p.bg }]}>
        {back}
        <Animated.View entering={FadeIn.duration(300)} style={[styles.pad, styles.center]}>
          <Text style={[styles.big, { color: p.ink }]}>{added}</Text>
          <Text style={[styles.title, { color: p.ink }]}>{added === 1 ? 'place is on your map' : want ? 'places are on your list' : 'places are on your map'}</Text>
          <Text style={[styles.body, { color: p.ink2 }]}>
            {want ? 'They’re on your list, waiting.' : 'Your Beli scores came with them. Change any of them on the place card.'}
          </Text>
        </Animated.View>
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable onPress={() => router.replace('/')} accessibilityRole="button" style={({ pressed }) => [styles.button, { backgroundColor: p.ink, opacity: pressed ? 0.85 : 1 }]}>
            <Text style={[styles.buttonText, { color: p.bg }]}>See your map</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // Review.
  const notes = [
    already.length ? `${already.length} already on your map` : null,
    outside.length ? `${outside.length} outside New York aren’t on Pinky yet` : null,
    lost.length ? `${plural(lost.length, 'place')} Pinky couldn’t find` : null,
  ].filter(Boolean) as string[];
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
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        ListHeaderComponent={
          <View style={styles.pad}>
            <Text style={[styles.kicker, { color: p.ink3 }]}>From Beli</Text>
            <Text style={[styles.title, { color: p.ink }]}>Pinky found {plural(sure.length + check.length, 'place')}</Text>
            {notes.length ? <Text style={[styles.body, { color: p.ink2 }]}>{notes.join(' · ')}.</Text> : null}
            {gaps.length ? (
              <View style={[styles.gap, { backgroundColor: p.fill }]}>
                <Text style={[styles.gapText, { color: p.ink }]}>
                  The recording went by {runs(gaps)} too fast to read. Record just that part again and Pinky adds it to this list.
                </Text>
                <Pressable onPress={start} hitSlop={8} accessibilityRole="button">
                  <Text style={[styles.link, { color: p.ink }]}>Add a recording</Text>
                </Pressable>
              </View>
            ) : null}
            {problem ? <Text style={[styles.problem, { color: p.ink }]}>{problem}</Text> : null}
          </View>
        }
        renderSectionHeader={({ section }) => <Text style={[styles.section, { color: p.ink3 }]}>{section.title}</Text>}
        renderItem={({ item: m, section }) => {
          const on = !!picked.get(m.row.rank);
          const score = want ? null : m.row.score;
          return (
            <Pressable
              onPress={() => toggle(m.row.rank)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={[styles.row, { borderBottomColor: p.hairline, opacity: on ? 1 : 0.55 }]}
            >
              <Icon name={on ? 'check-circle' : 'circle-outline'} size={22} color={on ? p.ink : p.ink3} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: p.ink }]} numberOfLines={1}>
                  {m.poi!.name}
                </Text>
                <Text style={[styles.meta, { color: p.ink2 }]} numberOfLines={1}>
                  {section.key === 'check' ? `On Beli: ${m.row.name}${m.row.area ? ` · ${m.row.area}` : ''}` : [m.row.cuisine, m.row.area?.split(',')[0]].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {score !== null ? <Text style={[styles.score, { color: heatText(score, p.bg, p.ink) }]}>{formatScore(score)}</Text> : null}
            </Pressable>
          );
        }}
        ListFooterComponent={
          lost.length ? (
            <View style={styles.pad}>
              <Text style={[styles.section, styles.flush, { color: p.ink3 }]}>Couldn’t find</Text>
              <Text style={[styles.body, { color: p.ink2 }]}>{lost.map((m) => m.row.name).join(', ')}. Add any of them from search.</Text>
            </View>
          ) : null
        }
      />
      <View style={[styles.bottom, styles.floating, { paddingBottom: insets.bottom + 16, backgroundColor: p.bg, borderTopColor: p.hairline }]}>
        <Pressable
          onPress={save}
          disabled={!chosen.length}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, { backgroundColor: p.ink, opacity: !chosen.length ? 0.35 : pressed ? 0.85 : 1 }]}
        >
          <Text style={[styles.buttonText, { color: p.bg }]}>{chosen.length ? `Add ${plural(chosen.length, 'place')}` : 'Pick the places to add'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Step({ n, text }: { n: string; text: string }) {
  const p = usePalette();
  return (
    <View style={styles.step}>
      <Text style={[styles.stepN, { color: p.ink }]}>{n}</Text>
      <Text style={[styles.stepText, { color: p.ink }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', marginHorizontal: 14 },
  backGlass: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: 24, paddingTop: 18 },
  center: { flex: 1, justifyContent: 'center', paddingBottom: 80 },
  kicker: { fontSize: 14, marginBottom: 6 },
  title: { ...fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1 },
  big: { ...fonts.display, fontSize: 96, lineHeight: 98, letterSpacing: -4 },
  body: { fontSize: 16, lineHeight: 23, marginTop: 12 },
  steps: { marginTop: 26, gap: 18 },
  step: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  stepN: { ...fonts.display, fontSize: 30, lineHeight: 32, width: 22 },
  stepText: { fontSize: 16.5, lineHeight: 23, flex: 1, paddingTop: 4 },
  problem: { fontSize: 15, lineHeight: 21, marginTop: 20 },
  bottom: { paddingHorizontal: 20, paddingTop: 12, gap: 10, marginTop: 'auto' },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth },
  button: { height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 17 },
  fine: { fontSize: 13, lineHeight: 18, textAlign: 'center', paddingHorizontal: 8 },
  track: { height: 4, borderRadius: 2, marginTop: 26, overflow: 'hidden' },
  bar: { height: 4, borderRadius: 2 },
  gap: { marginTop: 18, padding: 14, borderRadius: radius.md, gap: 8 },
  gapText: { fontSize: 15, lineHeight: 21 },
  link: { fontSize: 15, textDecorationLine: 'underline' },
  section: { paddingHorizontal: 24, marginTop: 26, marginBottom: 4, fontSize: 13.5 },
  flush: { paddingHorizontal: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 22, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { ...fonts.display, fontSize: 20, lineHeight: 24, letterSpacing: -0.3 },
  meta: { fontSize: 13.5, marginTop: 2 },
  score: { ...fonts.display, fontSize: 24, lineHeight: 28, letterSpacing: -0.6 },
});
