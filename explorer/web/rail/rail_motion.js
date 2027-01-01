// A train's motion as a pure function of the scene time (exact at any clock speed, paused = still): phases of
// constant acceleration for the train's head (its leading end on the way out), in metres along its route in the
// run's own direction. Starts / stops at ACCEL / BRAKE; a move too short to reach speed peaks lower.
export const ACCEL = 0.15, BRAKE = 0.25;         // m/s² (heavy freight: gentle)

/** Phases moving the head from u0 to u1 (either way) at cruising speed v (m/s) from t (s).
 *  moving0 / moving1: already at speed at the start / still at speed at the end. Returns {phases, t}. */
export function move(t, u0, u1, v, moving0, moving1) {
  const d = Math.abs(u1 - u0), sg = Math.sign(u1 - u0) || 1, phases = [];
  if (d < 1e-6) return { phases, t };
  const da = moving0 ? 0 : v * v / (2 * ACCEL), db = moving1 ? 0 : v * v / (2 * BRAKE);
  if (da + db > d) v = Math.sqrt(2 * d / ((moving0 ? 0 : 1 / ACCEL) + (moving1 ? 0 : 1 / BRAKE)));   // peak lower
  const ra = moving0 ? 0 : v * v / (2 * ACCEL), rb = moving1 ? 0 : v * v / (2 * BRAKE), cruise = d - ra - rb;
  let u = u0;
  const add = (dur, v0, a) => { phases.push({ t0: t, t1: t + dur, u0: u, v0: sg * v0, a: sg * a }); u += sg * (v0 * dur + a * dur * dur / 2); t += dur; };
  if (ra > 0) add(v / ACCEL, 0, ACCEL);
  if (cruise > 1e-6) add(cruise / v, v, 0);
  if (rb > 0) add(v / BRAKE, v, -BRAKE);
  return { phases, t };
}

/** Standing at u from t for dur s. */
export function stand(t, u, dur) {
  return { phases: [{ t0: t, t1: t + dur, u0: u, v0: 0, a: 0 }], t: t + dur };
}

/** Head position and speed at time t (s since the run's own start) → [u, v] or null outside the phases. */
export function headAt(phases, t) {
  for (const p of phases) {
    if (t < p.t0 || t > p.t1) continue;
    const dt = t - p.t0;
    return [p.u0 + p.v0 * dt + p.a * dt * dt / 2, p.v0 + p.a * dt];
  }
  return null;
}

/** Chain moves / stands: [(t) => {phases, t}, …] from t0 → {phases, t1}. */
export function chain(t0, steps) {
  const phases = [];
  let t = t0;
  for (const s of steps) { const r = s(t); phases.push(...r.phases); t = r.t; }
  return { phases, t1: t };
}

/** Smoke test. */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`rail_motion: ${m}`); };
  const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
  const r = move(0, 0, 1000, 10, true, true);
  ok(r.phases.length === 1 && near(r.t, 100) && near(headAt(r.phases, 50)[0], 500), "through at speed");
  const s = move(0, 0, 1000, 10, false, false);
  const end = headAt(s.phases, s.t);
  ok(near(end[0], 1000, 1e-6) && near(end[1], 0, 1e-6), "start + stop: ends at 1000 m standing");
  const short = move(0, 0, 20, 10, false, false), top = Math.max(...short.phases.map((p) => Math.abs(p.v0)));
  ok(top < 10 && near(headAt(short.phases, short.t)[0], 20, 1e-6), "short move peaks lower");
  const back = move(0, 500, 0, 5, false, true);
  ok(near(headAt(back.phases, back.t)[0], 0, 1e-6) && headAt(back.phases, back.t)[1] < 0, "backing out");
  const c = chain(10, [(t) => move(t, 0, 300, 5, true, false), (t) => stand(t, 300, 60), (t) => move(t, 300, 0, 5, false, true)]);
  ok(near(headAt(c.phases, c.phases[1].t0 + 30)[0], 300) && headAt(c.phases, 5) === null, "out, stand, back");
  return "OK rail_motion";
}
