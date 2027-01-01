// The scene date (water/water_design.md: "one scene date drives everything dated"): the day the sun, moon,
// stars, weather and AIS replay belong to. Picked from working dates only (Matthew: "I need to pick from working
// dates"): #date-pick lists Today, the city's recorded days (AIS: offerDays) and "Other date…", which opens #date —
// a calendar limited to the days weather exists for (MIN_YEAR … today + FORECAST_DAYS). ?date=YYYY-MM-DD works
// too. Days are Dates at 00:00 UTC of that calendar date, as solar.localStandardTime expects. step(±1): the ▶ clock
// running past midnight moves the date (traffic/traffic_by_day_design.md TD2; dragging the slider stays on the day).

export const MIN_YEAR = 1940;                       // Open-Meteo's archive starts in 1940
export const FORECAST_DAYS = 14;                    // its forecast reaches 14 days ahead
const TYPING_MS = 500;                              // quiet time after the last keystroke in #date
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The city's calendar date now (local standard time, UTC offset = round(lon / 15)) as a 00:00 UTC Date. */
export function todayAt(lonDeg, now = Date.now()) {
  const d = new Date(now + Math.round(lonDeg / 15) * 3600e3);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** "YYYY-MM-DD" → 00:00 UTC Date, or null when it isn't a real date from MIN_YEAR … 2100. A date field reports
 *  half-typed years ("0002-06-12") as it goes; Date.UTC would read years 0–99 as 1900–1999. */
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  if (!m || +m[1] < MIN_YEAR || +m[1] > 2100) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 ? d : null;
}

export const isoDay = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);

/** A working date: weather exists for it (MIN_YEAR … today + FORECAST_DAYS). */
export const works = (d, today) => !!d && d <= addDays(today, FORECAST_DAYS);

/** Label of a recorded day in the list: "Mon 2024-07-08 · 36 ships". */
export const dayLabel = (x) => `${WEEKDAY[parseDay(x.date).getUTCDay()]} ${x.date}${x.vessels ? ` · ${x.vessels} ships` : ""}`;

/** Panel wiring: calls onChange(day, isToday) now and on every change; returns {day, isToday, offerDays(days)}. */
export function sceneDatePanel(lonDeg, query, onChange) {
  const pick = document.getElementById("date-pick"), input = document.getElementById("date");
  const today = todayAt(lonDeg), asked = parseDay(query.get("date"));
  const state = { day: works(asked, today) ? asked : today };
  let timer = 0, recorded = [];
  if (input) { input.min = `${MIN_YEAR}-01-01`; input.max = isoDay(addDays(today, FORECAST_DAYS)); }
  const options = () => pick?.replaceChildren(new Option(`Today (${isoDay(today)})`, "today"),
    ...recorded.map((x) => new Option(dayLabel(x), x.date)), new Option("Other date…", "other"));
  const show = (fromInput) => {                      // list + field follow the day; a typed-in field is never rewritten
    const iso = isoDay(state.day);
    if (pick) pick.value = state.isToday ? "today" : recorded.some((x) => x.date === iso) ? iso : "other";
    if (input) { input.hidden = !!pick && pick.value !== "other"; if (!fromInput) input.value = iso; }
  };
  const apply = (fromInput = false) => {
    state.isToday = isoDay(state.day) === isoDay(today);
    show(fromInput);
    onChange(state.day, state.isToday);
  };
  pick?.addEventListener("change", () => {
    if (pick.value === "other") {                    // open the calendar; the day changes once one is picked
      input.hidden = false; input.focus();
      try { input.showPicker?.(); } catch { /* needs a user gesture in some browsers */ }
      return;
    }
    state.day = pick.value === "today" ? today : parseDay(pick.value);
    apply();
  });
  const typed = () => {                              // calendar or keyboard: apply once the field holds a working date
    clearTimeout(timer);
    timer = setTimeout(() => {
      const d = parseDay(input.value);
      if (works(d, today) && isoDay(d) !== isoDay(state.day)) { state.day = d; apply(true); }
    }, TYPING_MS);
  };
  input?.addEventListener("input", typed);
  input?.addEventListener("change", typed);
  state.offerDays = (days) => {                      // the city's recorded days, once known (ships.json)
    recorded = (days ?? []).filter((x) => works(parseDay(x.date), today));
    options();
    show();
  };
  state.step = (days) => {                           // ▶ ran past midnight (TD2): the next working day
    const d = addDays(state.day, days);
    if (works(d, today)) { state.day = d; apply(); }
  };
  options();
  apply();
  return state;
}

export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`scene_date: ${m}`); };
  // 2026-12-27 20:00 CST = 2026-12-28 02:00 UTC: Houston's date is still the 27th
  ok(isoDay(todayAt(-95.4, Date.UTC(2026, 11, 28, 2))) === "2026-12-27", "local date, not UTC date");
  ok(isoDay(todayAt(-95.4, Date.UTC(2026, 11, 28, 7))) === "2026-12-28", "after local midnight");
  ok(isoDay(parseDay("2024-06-12")) === "2024-06-12", "parse");
  ok(parseDay("2024-02-30") === null && parseDay("June") === null, "rejects bad dates");
  ok(parseDay("0002-06-12") === null && parseDay("0202-06-12") === null, "rejects half-typed years");
  const t = parseDay("2026-12-28");
  ok(works(parseDay("1950-01-01"), t) && works(parseDay("2027-01-11"), t) && !works(parseDay("2027-01-12"), t), "working range");
  ok(dayLabel({ date: "2024-07-08", vessels: 36 }) === "Mon 2024-07-08 · 36 ships", "recorded day label");
  return "OK scene_date";
}
