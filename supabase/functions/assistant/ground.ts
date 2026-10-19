// Grounding: the model writes the words, the database owns the facts. Before an answer
// leaves the server, every score it quotes is checked against what the database says:
//   - "Mo's 9", "Priya gave it a 10": that friend went to this pick and scored it that.
//   - "you gave it an 8", "your 9": your own visit on this pick says so.
//   - "Like Lilia (your 9.4)": Lilia is on your map with that score.
//   - Ratings, hours, booking and prices exist only if the model actually searched the web.
// A wrong claim is never shown: the line is rewritten from the facts, or dropped.
// Pure (no Deno or network), so ground_test.ts covers it and the eval reuses it.

export type Friendly = { id: string; name: string; score: number; note: string | null };
export type Fact = {
  place_id: string | null;
  yours: { status: "been" | "want"; score: number | null } | null;
  friends: Friendly[];
};
export type Claimable = {
  name: string;
  why: string;
  like: string;
  reviews: string;
  review_note: string;
  hours: string;
  booking: string;
  cost_pp: number | null;
  cost_note: string;
  fit: string;
};
export type GroundContext = {
  /** Display names of everyone they follow ("Mo Khan"); first names are matched too. */
  friendNames: string[];
  /** Their own scored places, from the snapshot. */
  been: { name: string; score: number | null }[];
  /** Did the model run web_search or web_fetch on this question? */
  webUsed: boolean;
};

/** The five boroughs, roughly; picks outside are dropped. */
export function inNyc(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat > 40.47 && lat < 40.92 && lng > -74.27 && lng < -73.68;
}

/** Great-circle distance in metres. */
export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Walking pace about 4.8 km/h (80 m a minute), at least a minute. */
export const walkMinutes = (m: number) => Math.max(1, Math.round(m / 80));

export const fmtScore = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// A score in prose: 10, 9.4 or 8, not "10 min", "2 friends", "9%", "8-course" or a year.
const SCORE = String.raw`(10(?:\.0)?|\d\.\d|\d)(?!\w)(?!\s*(?:min\b|minutes?\b|m\b|km\b|%|am\b|pm\b|people|stars?\b|blocks?\b|friends?\b|places?\b|picks?\b|spots?\b|nights?\b|times\b|visits?\b|drinks?\b|glasses\b|courses?\b|dishes\b|plates\b|reviews?\b|\$|-))`;
const same = (a: number, b: number) => Math.abs(a - b) < 0.05;
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\u2019']/g, "'").trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Names a friend can go by in prose: "Mo Khan" and "Mo". */
function namesOf(full: string): string[] {
  const first = full.trim().split(/\s+/)[0];
  return [...new Set([full.trim(), first])].filter((n) => n.length >= 2);
}

/** Every "<friend> ... <score>" claim in a line: [{ friend, score }]. */
export function friendClaims(text: string, friendNames: string[]): { friend: string; score: number }[] {
  const out: { friend: string; score: number }[] = [];
  for (const full of friendNames) {
    for (const n of namesOf(full)) {
      // "Mo's 9", "Mo gave it a 9.2", "Mo: 10", "a 9 from Mo" (the last within a few words).
      const after = new RegExp(String.raw`\b${escape(n)}(?:['\u2019]s)?\b[^.;!?]{0,22}?\b${SCORE}`, "gi");
      const before = new RegExp(String.raw`\b${SCORE}\s+(?:from|by)\s+${escape(n)}\b`, "gi");
      for (const m of text.matchAll(after)) out.push({ friend: full, score: Number(m[1]) });
      for (const m of text.matchAll(before)) out.push({ friend: full, score: Number(m[1]) });
    }
  }
  // "Mo Khan's 9" also matches as "Mo's"; keep one per friend and score.
  const seen = new Set<string>();
  return out.filter((c) => !seen.has(`${c.friend}|${c.score}`) && seen.add(`${c.friend}|${c.score}`));
}

/** "you gave it an 8", "your 9", "you scored it 7.5", "your own 10". */
export function yourClaims(text: string): number[] {
  // The score ends the phrase ("your 9.", "your 9, and"), so "your 2 favorite bars" isn't one.
  const end = String.raw`(?=\s*(?:$|[^\w\s]|(?:and|at|but|for|from|in|last|on|this|with)\b))`;
  const re = new RegExp(String.raw`\b(?:you\s+(?:gave|scored|rated)\s+(?:it\s+)?(?:an?\s+)?|your\s+(?:own\s+)?)${SCORE}${end}`, "gi");
  return [...text.matchAll(re)].map((m) => Number(m[1]));
}

/** "Like Lilia (your 9.4)": [{ place: "Lilia", score: 9.4 }]. */
export function anchorClaims(text: string): { place: string; score: number }[] {
  const re = new RegExp(String.raw`(?:like\s+)?([^,(;]+?)\s*\(\s*your\s+${SCORE}\s*\)`, "gi");
  return [...text.matchAll(re)].map((m) => ({ place: m[1].replace(/^like\s+/i, "").trim(), score: Number(m[2]) }));
}

/** The line we can stand behind when the model's line claimed something false. */
export function factualWhy(fact: Fact | undefined): string {
  if (fact?.yours?.status === "been" && fact.yours.score !== null) return `You gave it ${fmtScore(fact.yours.score)}.`;
  const fr = fact?.friends ?? [];
  if (fr.length) {
    const top = fr.slice(0, 2).map((f) => `${f.name.split(/\s+/)[0]} ${fmtScore(f.score)}`);
    return fr.length === 1 ? `${fr[0].name.split(/\s+/)[0]} gave it ${fmtScore(fr[0].score)}.` : `Friends who went: ${top.join(", ")}.`;
  }
  if (fact?.yours?.status === "want") return "It's on your list.";
  return "";
}

/**
 * Check one pick's claims against the facts. Returns the pick to show and what was fixed
 * (for the logs and the eval). Never adds a claim; only keeps, rewrites from facts, or blanks.
 */
export function groundPick<P extends Claimable>(pick: P, fact: Fact | undefined, ctx: GroundContext): { pick: P; fixes: string[] } {
  const fixes: string[] = [];
  const out = { ...pick };
  const friendsHere = fact?.friends ?? [];

  // Friends' scores on this place.
  const badFriend = friendClaims(out.why, ctx.friendNames).some(
    (c) => !friendsHere.some((f) => fold(f.name) === fold(c.friend) && same(f.score, c.score)),
  );
  // Their own score on this place.
  const mine = fact?.yours?.status === "been" ? fact.yours.score : null;
  const badMine = yourClaims(out.why).some((s) => mine === null || !same(mine, s));
  if (badFriend || badMine) {
    fixes.push(badFriend ? "why:friend_score" : "why:your_score");
    out.why = factualWhy(fact);
  }

  // The anchor must be a real place on their map with that score.
  const anchors = anchorClaims(out.like);
  const badAnchor = anchors.some((a) => !ctx.been.some((b) => b.score !== null && fold(b.name) === fold(a.place) && same(b.score, a.score)));
  const friendInLike = friendClaims(out.like, ctx.friendNames).length > 0;
  const looseScore = yourClaims(out.like).length > anchors.length;
  if (badAnchor || friendInLike || looseScore) {
    fixes.push("like:anchor");
    out.like = "";
  }

  // Anything only the web can know.
  if (!ctx.webUsed) {
    for (const k of ["reviews", "review_note", "hours", "booking", "cost_note"] as const) {
      if (out[k]) {
        fixes.push(`${k}:no_web`);
        out[k] = "";
      }
    }
    if (out.cost_pp !== null) {
      fixes.push("cost_pp:no_web");
      out.cost_pp = null;
      out.fit = "unknown";
    }
  }
  return { pick: out, fixes };
}

/**
 * Pinky+ is for places they haven't been (Robert, Oct 13, 2026: "that's why a user would use
 * pinky+"). Their own places are anchors ("Like Lilia, your 10"), not picks, unless the ask is
 * to go back somewhere, for a favorite, or for showing visitors around.
 */
const FAMILIAR =
  /\b(again|go back|back to|return to|revisit|my (usual|regular|go-?to|spot|spots|places?|favou?rites?|faves?)|(a|one of my) favou?rites?|favou?rite (spot|place)|somewhere i(['’]ve| have) been|i(['’]ve| have) been|a place i (know|love)|old faithful|comfort spot)\b/i;
const VISITORS = /\b(parents|mom|dad|family|visiting|visitors?|in town|show (them|him|her|my)|showing)\b/i;

export function wantsFamiliar(question: string, occasion?: string | null): boolean {
  return FAMILIAR.test(question) || VISITORS.test(question) || (!!occasion && VISITORS.test(occasion));
}

// Memory comes only from the person's own words (docs/SECURITY.md S-10). A friend's note or a
// web page can't plant a line: the model may propose "loves Joe's Bar" after reading one, but
// a line is kept only when most of its words are words the person used in this conversation.
const FILLER = new Set(
  "the a an and or but to of in on at for with from by is are was be been being i im i'm me my mine you your they them their he she it its this that these those not no don't doesn't dont doesnt do does did very really just so too also always never usually prefer prefers likes like love loves want wants hate hates".split(" "),
);
const stem = (w: string) => w.replace(/(['’]s|ing|ed|es|s)$/, "");
const words = (s: string) =>
  s.toLowerCase().replace(/[’]/g, "'").split(/[^a-z0-9']+/).map((w) => w.replace(/^'+|'+$/g, "")).filter((w) => w && !FILLER.has(w) && (w.length > 2 || /\d/.test(w)));
const sameWord = (a: string, b: string) => {
  const x = stem(a), y = stem(b);
  return x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)));
};

/** The `remember` lines whose words the person said (at least half of each line's content words). */
export function ownWords(lines: string[], said: string[]): { kept: string[]; dropped: number } {
  const theirs = said.flatMap(words);
  const kept = lines.filter((line) => {
    const ws = words(line);
    if (!ws.length) return false;
    const hits = ws.filter((w) => theirs.some((t) => sameWord(w, t))).length;
    return hits * 2 >= ws.length;
  });
  return { kept, dropped: lines.length - kept.length };
}
