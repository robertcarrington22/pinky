// npx deno@2 test supabase/functions/plus-billing/
import { assertEquals } from "jsr:@std/assert@1";

import { entitlementState, userIds } from "./index.ts";

const A = "6f1c2b9e-1111-4a2b-8c3d-000000000001";
const B = "6f1c2b9e-2222-4a2b-8c3d-000000000002";

Deno.test("no entitlement: not subscribed", () => {
  assertEquals(entitlementState(undefined), { until: null, lifetime: false });
});

Deno.test("subscription: its expiry, or the grace period when later", () => {
  assertEquals(entitlementState({ expires_date: "2027-01-01T00:00:00Z" }).until, "2027-01-01T00:00:00.000Z");
  assertEquals(
    entitlementState({ expires_date: "2027-01-01T00:00:00Z", grace_period_expires_date: "2027-01-17T00:00:00Z" }).until,
    "2027-01-17T00:00:00.000Z",
  );
  // Expired stays a past date (plus_take compares it with now()).
  assertEquals(entitlementState({ expires_date: "2020-01-01T00:00:00Z" }).until, "2020-01-01T00:00:00.000Z");
});

Deno.test("no expiry: lifetime", () => {
  assertEquals(entitlementState({ expires_date: null }), { until: null, lifetime: true });
});

Deno.test("user ids: Pinky uuids from every id field, anonymous ids dropped", () => {
  assertEquals(
    userIds({ app_user_id: A, original_app_user_id: "$RCAnonymousID:abc", aliases: [A, "$RCAnonymousID:abc"] }),
    [A],
  );
  assertEquals(userIds({ type: "TRANSFER", transferred_from: [A], transferred_to: [B.toUpperCase()] }), [A, B]);
  assertEquals(userIds({ type: "TEST", app_user_id: "test_user" }), []);
});
