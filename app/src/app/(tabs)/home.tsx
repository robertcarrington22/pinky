// Home: your New York as a diary. A sentence about your time here, then every place
// you've been, newest first, grouped by month, with what you wrote there. Plain and calm;
// your words carry it. Everything opens on the map.
import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/Text";
import { Icon } from "@/components/Glyph";
import { Photo } from "@/components/Photo";
import { Postmark, Quote, ScoreChip } from "@/components/Signature";
import { MOVED_IN } from "@/data/seed";
import { useStore } from "@/data/store";
import { openOnMap } from "@/features/map/openOnMap";
import { useTabBarHeight } from "@/features/tabs/TabBar";
import { Empty } from "@/features/sheet/ui";
import { monthName, shortDate } from "@/lib/dates";
import { heat } from "@/lib/heat";
import { kindLabel } from "@/lib/kinds";
import { neighborhoodById } from "@/lib/neighborhoods";
import type { Place } from "@/lib/types";
import { categoryLabel, fonts, radius, usePalette } from "@/theme";

type Entry = {
  key: string;
  place: Place;
  score: number | null;
  on: string;
  said?: string;
  photo?: string;
};

const NUMBERS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
];

function monthsSince(iso: string, now = new Date()): number {
  const [y, m] = iso.split("-").map(Number);
  return Math.max(1, (now.getFullYear() - y) * 12 + now.getMonth() + 1 - m);
}

export default function Home() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const bottom = useTabBarHeight();
  const meId = useStore((s) => s.meId);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const thoughts = useStore((s) => s.thoughts);

  const view = useMemo(() => {
    const mine = visits.filter(
      (v) => v.userId === meId && places.has(v.placeId),
    );
    const been = mine.filter((v) => v.status === "been");
    const want = mine
      .filter((v) => v.status === "want")
      .sort((a, b) => (b.listedOn ?? "").localeCompare(a.listedOn ?? ""));
    const score = new Map(been.map((v) => [v.placeId, v.score]));
    // One entry per thing you wrote, plus places you scored without writing anything.
    const entries: Entry[] = thoughts
      .filter(
        (t) =>
          t.userId === meId && places.has(t.placeId) && score.has(t.placeId),
      )
      .map((t) => ({
        key: t.id,
        place: places.get(t.placeId)!,
        score: score.get(t.placeId) ?? null,
        on: t.visitedOn,
        said: t.body || undefined,
        photo: t.photo,
      }));
    const wrote = new Set(entries.map((e) => e.place.id));
    for (const v of been) {
      if (wrote.has(v.placeId)) continue;
      entries.push({
        key: `v:${v.placeId}`,
        place: places.get(v.placeId)!,
        score: v.score,
        on: (v.firstVisitedOn ?? v.updatedAt).slice(0, 10),
      });
    }
    entries.sort((a, b) => b.on.localeCompare(a.on));
    const months: { name: string; entries: Entry[] }[] = [];
    for (const e of entries.slice(0, 40)) {
      const name = monthName(e.on);
      const last = months[months.length - 1];
      if (last?.name === name) last.entries.push(e);
      else months.push({ name, entries: [e] });
    }
    const hoods = new Map<string, { n: number; best: number }>();
    for (const v of been) {
      const id = places.get(v.placeId)!.neighborhoodId;
      const h = hoods.get(id) ?? { n: 0, best: 0 };
      hoods.set(id, { n: h.n + 1, best: Math.max(h.best, v.score ?? 0) });
    }
    return {
      been,
      want,
      months,
      hoods: [...hoods.entries()].sort((a, b) => b[1].n - a[1].n),
    };
  }, [visits, places, thoughts, meId]);

  const months = monthsSince(MOVED_IN);

  return (
    <ScrollView
      style={{ backgroundColor: p.bg }}
      contentContainerStyle={{
        paddingTop: insets.top + 18,
        paddingBottom: bottom + 32,
      }}
    >
      <View style={styles.head}>
        <Text style={[styles.title, { color: p.ink }]}>Your New York</Text>
        <Text style={[styles.lede, { color: p.ink2 }]}>
          {NUMBERS[months] ?? months} {months === 1 ? "month" : "months"},{" "}
          {view.been.length} places, {view.hoods.length} neighborhoods.
        </Text>
      </View>

      <Pressable
        onPress={() => openOnMap({ ask: true })}
        style={({ pressed }) => [
          styles.ask,
          { backgroundColor: p.fill, opacity: pressed ? 0.7 : 1 },
        ]}
        accessibilityRole="button"
      >
        <Icon name="creation" size={18} color={p.accent} />
        <Text style={[styles.askText, { color: p.ink2 }]}>
          Where should I go tonight?
        </Text>
      </Pressable>

      <Pressable
        onPress={() => openOnMap({ list: true })}
        style={({ pressed }) => [
          styles.list,
          { borderColor: p.hairline, opacity: pressed ? 0.7 : 1 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Your list, ${view.want.length} to try`}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.listTitle, { color: p.ink }]}>Your list</Text>
          <Text style={[styles.listSub, { color: p.ink2 }]} numberOfLines={1}>
            {view.want.length} to try
            {view.want.length > 0
              ? ` · ${view.want
                  .slice(0, 2)
                  .map((v) => places.get(v.placeId)?.name)
                  .join(", ")}`
              : ""}
          </Text>
        </View>
        <Icon name="chevron-right" size={22} color={p.ink3} />
      </Pressable>

      {view.months.length === 0 && (
        <Empty>
          Press and hold anywhere on the map to add the first place you loved.
        </Empty>
      )}
      {view.months.map((m) => (
        <View key={m.name}>
          <Text style={[styles.month, { color: p.ink3 }]}>{m.name}</Text>
          {m.entries.map((e) => (
            <Pressable
              key={e.key}
              onPress={() => openOnMap({ place: e.place.id })}
              style={({ pressed }) => [
                styles.entry,
                { borderBottomColor: p.hairline },
                pressed && { backgroundColor: p.fill },
              ]}
            >
              <View style={styles.entryRow}>
                <View style={{ flex: 1 }}>
                  <View style={styles.entryHead}>
                    <ScoreChip score={e.score} size="sm" />
                    <Text
                      style={[styles.entryName, { color: p.ink }]}
                      numberOfLines={1}
                    >
                      {e.place.name}
                    </Text>
                    <Postmark>{shortDate(e.on)}</Postmark>
                  </View>
                  {e.said ? (
                    <Quote style={styles.entryQuote}>{e.said}</Quote>
                  ) : (
                    <Text style={[styles.entryMeta, { color: p.ink2 }]}>
                      {[
                        kindLabel(
                          e.place.kind,
                          e.place.category,
                          categoryLabel,
                        ),
                        neighborhoodById(e.place.neighborhoodId)?.name,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  )}
                </View>
                {e.photo && <Photo uri={e.photo} size={56} />}
              </View>
            </Pressable>
          ))}
        </View>
      ))}

      {view.hoods.length > 0 && (
        <Text style={[styles.month, { color: p.ink3 }]}>
          Neighborhoods you know
        </Text>
      )}
      <View style={styles.chips}>
        {view.hoods.slice(0, 14).map(([id, h]) => {
          const hood = neighborhoodById(id);
          if (!hood) return null;
          return (
            <Pressable
              key={id}
              onPress={() => openOnMap({ hood: id })}
              style={({ pressed }) => [
                styles.chip,
                { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <View
                style={[styles.chipDot, { backgroundColor: heat(h.best).fill }]}
              />
              <Text style={[styles.chipName, { color: p.ink }]}>
                {hood.name}
              </Text>
              <Text style={[styles.chipCount, { color: p.ink3 }]}>{h.n}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 20 },
  title: {
    ...fonts.display,
    fontSize: 36,
    lineHeight: 41,
    letterSpacing: -1.4,
  },
  lede: { fontSize: 16, lineHeight: 22, marginTop: 4 },
  ask: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 20,
    marginTop: 18,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: radius.pill,
  },
  askText: { fontSize: 15.5 },
  list: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 20,
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  listTitle: { ...fonts.display, fontSize: 19, letterSpacing: -0.3 },
  listSub: { fontSize: 13.5, marginTop: 1 },
  month: {
    paddingHorizontal: 20,
    marginTop: 26,
    marginBottom: 2,
    fontSize: 13.5,
    fontWeight: "600",
  },
  entry: {
    marginHorizontal: 20,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  entryRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  entryHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  entryName: { flex: 1, fontSize: 17, letterSpacing: -0.2 },
  entryQuote: { marginTop: 6 },
  entryMeta: { fontSize: 13.5, marginTop: 4, marginLeft: 0 },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 20,
    marginTop: 8,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  chipName: { fontSize: 14, fontWeight: "600" },
  chipCount: { fontSize: 13.5 },
});
