// The scene date → the kind of traffic day (traffic/traffic_by_day_design.md TD1), the same rules as step 1i's
// day_profiles.py: weekday (Mon–Thu), friday, saturday, sunday, holiday (federal holidays traffic notices, observed
// dates) and 'eve' days (day after Thanksgiving, Dec 24, Dec 31: driven on Saturday's profile). School day (the
// school-bus runs): a weekday or Friday that is no holiday / eve, outside June 1 – the 3rd Monday of August and
// Dec 22 – Jan 2 — a simple rule, not a district calendar. Dates are 00:00 UTC Dates of the calendar day.

const DAY = 86400e3;
const ymd = (y, m, d) => Date.UTC(y, m - 1, d);

/** n-th weekday (0 = Sunday) of a month (1–12); n = -1: the last. */
function nth(y, m, wd, n) {
  if (n < 0) { const last = ymd(y, m + 1, 0); return last - ((new Date(last).getUTCDay() - wd + 7) % 7) * DAY; }
  const first = ymd(y, m, 1);
  return first + (((wd - new Date(first).getUTCDay() + 7) % 7) + 7 * (n - 1)) * DAY;
}

const observed = (t) => { const w = new Date(t).getUTCDay(); return w === 6 ? t - DAY : w === 0 ? t + DAY : t; };

/** Map time (ms) → [kind, name] for a year's holidays and eves. */
export function holidays(y) {
  const h = new Map(), tg = nth(y, 11, 4, 4);
  for (const [t, n] of [[tg + DAY, "day after Thanksgiving"], [ymd(y, 12, 24), "Christmas Eve"], [ymd(y, 12, 31), "New Year's Eve"]]) h.set(t, ["eve", n]);
  for (const [t, n] of [[observed(ymd(y, 1, 1)), "New Year's Day"], [nth(y, 1, 1, 3), "Martin Luther King Jr. Day"],
    [nth(y, 2, 1, 3), "Presidents' Day"], [nth(y, 5, 1, -1), "Memorial Day"], [observed(ymd(y, 6, 19)), "Juneteenth"],
    [observed(ymd(y, 7, 4)), "Independence Day"], [nth(y, 9, 1, 1), "Labor Day"], [tg, "Thanksgiving"],
    [observed(ymd(y, 12, 25)), "Christmas Day"]]) h.set(t, ["holiday", n]);
  return h;
}

const KIND = ["sunday", "weekday", "weekday", "weekday", "weekday", "friday", "saturday"];

/** day (Date) → {kind, profile (which measured profile drives it), name (holiday / eve or ""), school}. */
export function dayType(day) {
  const t = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()), y = day.getUTCFullYear();
  const h = holidays(y + 1).get(t) ?? holidays(y).get(t);   // Jan 1 on a Saturday: observed Dec 31
  const kind = h ? h[0] : KIND[day.getUTCDay()];
  const summer = t >= ymd(y, 6, 1) && t < nth(y, 8, 1, 3), winter = t >= ymd(y, 12, 22) || t <= ymd(y, 1, 2);
  return { kind, profile: kind === "eve" ? "saturday" : kind, name: h ? h[1] : "",
           school: (kind === "weekday" || kind === "friday") && !summer && !winter };
}

/** Smoke test (dates checked against the 2023–2026 calendars). */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`day_type: ${m}`); };
  const d = (s) => dayType(new Date(`${s}T00:00:00Z`));
  ok(d("2023-09-01").kind === "friday" && d("2023-09-01").school, "Fri 2023-09-01, a school day");
  ok(d("2023-09-04").name === "Labor Day" && !d("2023-09-04").school, "Labor Day 2023");
  ok(d("2023-01-02").name === "New Year's Day", "Jan 1 2023 a Sunday → observed Monday");
  ok(d("2026-07-03").name === "Independence Day" && d("2026-07-04").kind === "saturday", "July 4 2026 a Saturday → Friday");
  ok(d("2024-11-28").name === "Thanksgiving" && d("2024-11-29").profile === "saturday", "Thanksgiving + the day after");
  ok(d("2024-05-27").name === "Memorial Day" && d("2025-01-20").name === "Martin Luther King Jr. Day", "Mondays");
  ok(d("2024-12-25").kind === "holiday" && d("2024-12-24").kind === "eve" && d("2024-12-31").kind === "eve", "Christmas, eves");
  ok(d("2024-07-08").kind === "weekday" && !d("2024-07-08").school, "summer: no school buses");
  ok(d("2021-12-31").name === "New Year's Day", "Jan 1 2022 a Saturday → observed Fri Dec 31");
  ok(d("2024-01-10").school && d("2024-01-13").kind === "saturday", "January term, Saturday");
  return "OK day_type";
}
