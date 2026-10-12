import { assertEquals } from "jsr:@std/assert@1";

import { hoursLine, nycClock, openAt, type Week } from "./hours.ts";

const week: Week = { mon: [], tue: [["17:00", "22:30"]], fri: [["12:00", "15:00"], ["17:30", "02:00"]], sat: [["17:30", "02:00"]] };

Deno.test("open at a moment, including past midnight", () => {
  assertEquals(openAt(week, { dow: 2, minutes: 19 * 60 }), true); // Tue 7pm
  assertEquals(openAt(week, { dow: 2, minutes: 23 * 60 }), false); // Tue 11pm
  assertEquals(openAt(week, { dow: 5, minutes: 16 * 60 }), false); // Fri 4pm, between lunch and dinner
  assertEquals(openAt(week, { dow: 6, minutes: 60 }), true); // Sat 1am, Friday's late night
  assertEquals(openAt(week, { dow: 1, minutes: 19 * 60 }), false); // closed Mondays
  assertEquals(openAt(null, { dow: 1, minutes: 0 }), null);
});

Deno.test("the hours line says what matters then", () => {
  assertEquals(hoursLine(week, { dow: 2, minutes: 16 * 60 }), "Opens 5pm");
  assertEquals(hoursLine(week, { dow: 2, minutes: 19 * 60 }), "Open till 10:30pm");
  assertEquals(hoursLine(week, { dow: 1, minutes: 19 * 60 }), "Closed Mondays");
  assertEquals(hoursLine(week, { dow: 6, minutes: 23 * 60 }), "Open till 2am");
  assertEquals(hoursLine(week, { dow: 2, minutes: 23 * 60 }), "Closed by then");
  assertEquals(hoursLine({}, { dow: 2, minutes: 0 }), "");
});

Deno.test("New York's clock", () => {
  // 2026-10-12 23:30 UTC is Monday 7:30pm in New York (EDT).
  assertEquals(nycClock(new Date(Date.UTC(2026, 9, 12, 23, 30))), { dow: 1, minutes: 19 * 60 + 30 });
});
