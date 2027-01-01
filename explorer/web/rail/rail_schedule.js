// One scene day's train runs (traffic/intermodal_design.md IM4), synthesized from FRA's averages and seeded by
// the date (the same date replays the same trains). Per route (rail_net.js):
// - how many: Poisson draws around FRA's day (06–18 h) / night through trains and switching moves;
// - open at both ends: through trains enter at one end and leave at the other; a switching move runs in partway
//   and back;
// - one open end: every train runs in to the dead end, stands (through trains 10–30 min, switching 5–20 min)
//   and backs out; a standing train stops short of a public road crossing rather than block it;
// - no open end: one cut parked at its home end all day; each move goes out to the far end and back.
// Speed: FRA's timetable speed (10 mph if missing) × 0.8, switching ≤ 10 mph × 0.7. A route holds one train at a
// time, and runs on routes that share track never overlap in time (no two trains on the same rails).
import { makeConsist, rng, seedOf } from "./rail_consist.js";
import { move, stand, chain, headAt } from "./rail_motion.js";

const MPH = 0.44704, DAY = 86400, GAP_S = 120, END_M = 15;

function poisson(r, lambda) {
  if (lambda <= 0) return 0;
  let k = 0, p = Math.exp(-lambda), s = p;
  const x = r();
  while (x > s && k < 200) { k++; p *= lambda / k; s += p; }
  return k;
}

/** Departure times (s of the day) for FRA's day / night counts. */
function departures(r, day, night) {
  const out = [];
  for (let i = poisson(r, day); i > 0; i--) out.push((6 + 12 * r()) * 3600);
  for (let i = poisson(r, night); i > 0; i--) out.push(((18 + 12 * r()) % 24) * 3600);
  return out;
}

/** A standing train keeps off public road crossings (head at stop, len m behind it): it stops short of one in
 *  its way. Run frame: u from the entry end in direction dir. */
export function clearStop(route, dir, stop, len) {
  const L = route.piece.len, us = route.crossings.filter((x) => x.crossing.road).map((x) => (dir > 0 ? x.s : L - x.s));
  for (let k = 0; k < 3; k++) {
    const hit = us.find((u) => u > stop - len - 8 && u < stop + 8);
    if (hit === undefined) return stop;
    stop = hit - 12;
  }
  return stop;
}

/** The runs on one route at its candidate departures (start times fixed later by spacing). */
function candidates(route, date, manifest) {
  const r = rng(seedOf(`${date}|${route.id}`)), ln = route.line, L = route.piece.len;
  const vThrough = (ln.max_mph || 10) * MPH * 0.8, vSwitch = Math.min(ln.max_mph || 10, 10) * MPH * 0.7;
  const trainKind = route.kind === "main" ? "main" : "transfer";
  const { openA, openB } = route, out = [];
  const home = openA || !openB ? 1 : -1;               // run direction from the home end (A unless only B is open)
  const parked = !openA && !openB ? makeConsist("switching", r, manifest, L * 0.4) : null;
  const add = (t, kind, through) => {
    const dir = openA && openB ? (r() < 0.5 ? 1 : -1) : home;
    if (parked) return out.push({ t, dir, consist: parked, plan: "out_back", stand: (5 + 15 * r()) * 60, v: vSwitch });
    const room = openA && openB ? L : L - END_M - 10;
    const consist = makeConsist(kind, r, manifest, through && openA && openB ? Infinity : room);
    const v = kind === "switching" ? vSwitch : vThrough;
    if (through && openA && openB) return out.push({ t, dir, consist, plan: "through", v });
    const stop = clearStop(route, dir, openA && openB ? L * (0.4 + 0.4 * r()) : L - END_M, consist.len);
    if (stop < 60) return;                               // no room to stand clear of the crossings
    out.push({ t, dir, consist, plan: "in_back", stop, stand: (kind === "switching" ? 5 + 15 * r() : 10 + 20 * r()) * 60, v });
  };
  for (const t of departures(r, ln.day, ln.night)) add(t, trainKind, true);
  for (const t of departures(r, ln.switching / 2, ln.switching / 2)) add(t, "switching", false);
  return { runs: out, parked };
}

/** Phases for a run starting at t (head u in the run's direction: 0 = its entry end). */
function phasesOf(run, L) {
  const { consist: c, v } = run;
  if (run.plan === "through") return chain(run.t, [(t) => move(t, 0, L + c.len, v, true, true)]);
  if (run.plan === "in_back") return chain(run.t, [(t) => move(t, 0, run.stop, v, true, false), (t) => stand(t, run.stop, run.stand),
                                                     (t) => move(t, run.stop, 0, v, false, true)]);
  const park = c.len + 10, far = L - END_M;            // out_back: parked at home, out to the far end and back
  return chain(run.t, [(t) => move(t, park, far, v, false, false), (t) => stand(t, far, run.stand), (t) => move(t, far, park, v, false, false)]);
}

/** All routes' runs for a scene date ("YYYY-MM-DD"): [{route, dir, consist, phases, t0, t1}] + parked cuts. */
export function daySchedule(routes, date, manifest) {
  const all = [], parked = [];
  for (const route of routes) {
    const c = candidates(route, date, manifest);
    if (c.parked) parked.push({ route, dir: c.runs[0]?.dir ?? 1, consist: c.parked, u: c.parked.len + 10 });
    for (const run of c.runs) all.push({ ...run, route });
  }
  all.sort((a, b) => a.t - b.t);
  const placed = [];
  for (const run of all) {
    const L = run.route.piece.len;
    if (run.plan === "out_back" && L - END_M < run.consist.len + 60) continue;   // no room to move
    for (let guard = 0; guard < 50; guard++) {
      const { phases, t1 } = phasesOf(run, L);
      const clash = placed.find((p) => p.t0 < t1 + GAP_S && run.t < p.t1 + GAP_S && sharesTrack(p.route, run.route));
      if (!clash) { placed.push({ route: run.route, dir: run.dir, consist: run.consist, plan: run.plan, phases, t0: run.t, t1 }); break; }
      run.t = clash.t1 + GAP_S;
    }
  }
  return { runs: placed.filter((p) => p.t0 < DAY), parked };
}

function sharesTrack(a, b) {
  if (a === b) return true;
  for (const e of a.edges) if (b.edges.has(e)) return true;
  return false;
}

/** Head [u, v] of a run at scene time t (s of the day; the day repeats, so a night train runs on past midnight). */
export function runAt(run, t) {
  return headAt(run.phases, t) ?? headAt(run.phases, t + DAY);
}

/** Smoke test. */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`rail_schedule: ${m}`); };
  const lib = Object.fromEntries(["loco_road", "loco_switcher", "tank_car", "covered_hopper", "boxcar", "gondola", "well_car"]
    .map((k) => [k, { length_m: 18 }]));
  const piece = { len: 3000 };
  const main = { id: "r1", line: { day: 16, night: 16, switching: 4, max_mph: 20 }, piece, kind: "main", openA: true, openB: true, edges: new Set(["a", "b"]), crossings: [] };
  const spur = { id: "r2", line: { day: 5, night: 5, switching: 0, max_mph: 10 }, piece, kind: "industrial", openA: true, openB: false, edges: new Set(["b", "c"]),
                 crossings: [{ s: 2900, crossing: { road: "x" } }] };
  const d1 = daySchedule([main, spur], "2023-09-01", lib), d2 = daySchedule([main, spur], "2023-09-01", lib);
  ok(d1.runs.length > 20 && d1.runs.length === d2.runs.length && d1.runs[5].t0 === d2.runs[5].t0, `seeded (${d1.runs.length} runs)`);
  ok(daySchedule([main, spur], "2023-09-02", lib).runs.map((r) => r.t0).join() !== d1.runs.map((r) => r.t0).join(), "another date, other trains");
  const sorted = [...d1.runs].sort((a, b) => a.t0 - b.t0);
  for (let i = 1; i < sorted.length; i++) ok(sorted[i].t0 >= sorted[i - 1].t1 + GAP_S - 1e-6, "shared track: one train at a time");
  ok(d1.runs.filter((r) => r.route === spur).every((r) => r.plan === "in_back"), "a dead end: in and back out");
  ok(d1.runs.filter((r) => r.route === spur).every((r) => r.phases.every((ph) => ph.v0 !== 0 || ph.a !== 0 || ph.u0 + 8 <= 2900 || ph.u0 - r.consist.len - 8 >= 2900)),
     "standing clear of the road crossing");
  ok(clearStop(spur, 1, 2950, 300) === 2888 && clearStop(spur, 1, 2000, 300) === 2000, "stop short of a crossing");
  const run = d1.runs.find((r) => r.plan === "through"), mid = (run.t0 + run.t1) / 2;
  ok(runAt(run, mid)[0] > 0 && runAt(run, run.t1 + 10) === null, "through train position");
  return "OK rail_schedule";
}
