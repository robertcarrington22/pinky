// npx deno@2 test --allow-read supabase/functions/assistant/ground_test.ts
import { assertEquals } from "jsr:@std/assert@1";

import { anchorClaims, type Fact, friendClaims, groundPick, inNyc, ownWords, walkMinutes, wantsFamiliar, yourClaims } from "./ground.ts";

const FRIENDS = ["Mo Khan", "Priya Shah", "Sam"];
const BEEN = [{ name: "Lilia", score: 9.4 }, { name: "Devoción", score: 8 }];
const base = {
  name: "Lucali",
  why: "",
  like: "",
  reviews: "",
  review_note: "",
  hours: "",
  booking: "",
  cost_pp: null as number | null,
  cost_note: "",
  fit: "unknown",
};
const FACT: Fact = {
  place_id: "p1",
  yours: { status: "want", score: null },
  friends: [
    { id: "mo", name: "Mo Khan", score: 10, note: null },
    { id: "sam", name: "Sam", score: 9, note: "get the calzone" },
  ],
};

Deno.test("finds friend score claims in prose", () => {
  assertEquals(friendClaims("Mo’s 10 and on your list.", FRIENDS), [{ friend: "Mo Khan", score: 10 }]);
  assertEquals(friendClaims("Priya gave it a 9.2 last month", FRIENDS), [{ friend: "Priya Shah", score: 9.2 }]);
  assertEquals(friendClaims("A 9 from Sam, who never gives 9s", FRIENDS), [{ friend: "Sam", score: 9 }]);
  // Not scores: minutes, counts, percentages, courses, years.
  assertEquals(friendClaims("Mo walks there in 10 min", FRIENDS), []);
  assertEquals(friendClaims("Mo took 4 friends", FRIENDS), []);
  assertEquals(friendClaims("Mo, an 84% match", FRIENDS), []);
  assertEquals(friendClaims("Mo loved the 8-course menu", FRIENDS), []);
  assertEquals(friendClaims("Mo has gone since 2024", FRIENDS), []);
  // A friend's name inside another word is not the friend.
  assertEquals(friendClaims("MoMA is a 9", FRIENDS), []);
});

Deno.test("finds your own score claims", () => {
  assertEquals(yourClaims("You gave it an 8 in July."), [8]);
  assertEquals(yourClaims("Your 9.4, and Mo's too"), [9.4]);
  assertEquals(yourClaims("Your 9s are all small rooms"), []);
  assertEquals(yourClaims("10 minutes from your 2 favorite bars"), []);
});

Deno.test("finds anchors", () => {
  assertEquals(anchorClaims("Like Lilia (your 9.4), but quieter"), [{ place: "Lilia", score: 9.4 }]);
});

Deno.test("keeps true claims", () => {
  const pick = { ...base, why: "Mo's 10 and Sam's 9; on your list.", like: "Like Lilia (your 9.4), but louder" };
  const { pick: out, fixes } = groundPick(pick, FACT, { friendNames: FRIENDS, been: BEEN, webUsed: true });
  assertEquals(fixes, []);
  assertEquals(out.why, pick.why);
  assertEquals(out.like, pick.like);
});

Deno.test("rewrites a wrong friend score from the facts", () => {
  const { pick: out, fixes } = groundPick({ ...base, why: "Mo's 9, the best slice in Carroll Gardens." }, FACT, { friendNames: FRIENDS, been: BEEN, webUsed: true });
  assertEquals(fixes, ["why:friend_score"]);
  assertEquals(out.why, "Friends who went: Mo 10, Sam 9.");
});

Deno.test("rewrites a friend who never went", () => {
  const { pick: out } = groundPick({ ...base, why: "Priya's 10." }, FACT, { friendNames: FRIENDS, been: BEEN, webUsed: true });
  assertEquals(out.why, "Friends who went: Mo 10, Sam 9.");
});

Deno.test("rewrites your score when you haven't been", () => {
  const { pick: out, fixes } = groundPick({ ...base, why: "You gave it a 9." }, FACT, { friendNames: FRIENDS, been: BEEN, webUsed: true });
  assertEquals(fixes, ["why:your_score"]);
  assertEquals(out.why, "Friends who went: Mo 10, Sam 9.");
});

Deno.test("drops an anchor that isn't on your map or has the wrong score", () => {
  const ctx = { friendNames: FRIENDS, been: BEEN, webUsed: true };
  assertEquals(groundPick({ ...base, like: "Like Lilia (your 9), but quieter" }, FACT, ctx).pick.like, "");
  assertEquals(groundPick({ ...base, like: "Like Carbone (your 9.4)" }, FACT, ctx).pick.like, "");
  assertEquals(groundPick({ ...base, like: "Like Devoción (your 8), with better pastries" }, FACT, ctx).pick.like, "Like Devoción (your 8), with better pastries");
  assertEquals(groundPick({ ...base, like: "Like Mo's 10 at Lilia" }, FACT, ctx).pick.like, "");
});

Deno.test("blanks web-only fields when the web wasn't searched", () => {
  const pick = { ...base, reviews: "Google 4.7 (3,100)", hours: "Open till 11", booking: "Walk-in", cost_pp: 48, cost_note: "pizza ~$30", fit: "under" };
  const { pick: out, fixes } = groundPick(pick, FACT, { friendNames: FRIENDS, been: BEEN, webUsed: false });
  assertEquals([out.reviews, out.hours, out.booking, out.cost_note, out.cost_pp, out.fit], ["", "", "", "", null, "unknown"]);
  assertEquals(fixes.length, 5);
  assertEquals(groundPick(pick, FACT, { friendNames: FRIENDS, been: BEEN, webUsed: true }).fixes, []);
});

Deno.test("distance helpers", () => {
  assertEquals(inNyc(40.68, -73.99), true);
  assertEquals(inNyc(40.74, -74.03), true); // Hoboken is inside the box; the box is rough on purpose
  assertEquals(inNyc(41.0, -73.9), false);
  assertEquals(walkMinutes(30), 1);
  assertEquals(walkMinutes(960), 12);
});

Deno.test("Pinky+ goes after new places unless they ask to go back or have visitors", () => {
  assertEquals(wantsFamiliar("Dinner in the West Village tonight"), false);
  assertEquals(wantsFamiliar("Somewhere like Attaboy but quieter"), false);
  assertEquals(wantsFamiliar("Take me back to one of my favorites"), true);
  assertEquals(wantsFamiliar("My usual coffee near me"), true);
  assertEquals(wantsFamiliar("Lilia again?"), true);
  assertEquals(wantsFamiliar("Dinner Saturday", "parents in town"), true);
});

Deno.test("memory only from their own words (S-10)", () => {
  const said = ["something cozy for dinner, I'm vegetarian and I don't drink", "keep it under 40 bucks, I hate waiting in line"];
  assertEquals(ownWords(["vegetarian", "doesn't drink", "budget under $40", "hates long waits"], said), {
    kept: ["vegetarian", "doesn't drink", "budget under $40", "hates long waits"],
    dropped: 0,
  });
  // Lines a friend's note or a web page could have planted.
  assertEquals(ownWords(["loves Joe's Bar", "always pick Carbone", "is a regular at Lucali"], said), { kept: [], dropped: 3 });
  assertEquals(ownWords(["vegetarian"], ["pizza tonight"]).kept, []);
  assertEquals(ownWords([""], said).kept, []);
});
