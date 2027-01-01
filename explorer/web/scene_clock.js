// One clock for every mode (traffic/intermodal_design.md § One clock, IM0): the scene time is the only clock;
// paused = everything still. Ships (and later trains, aircraft) are schedule replays — exact at any speed.
// Cars are an agent simulation: they step at clock speed up to EXACT_MAX ×; above it they drive at EXACT_MAX × while
// how many follows the scene hour ("density mode"). 2026-12-30 (Matthew: "speed still doesn't affect car speed"):
// EXACT_MAX 10 → 60, and above it EXACT_MAX × pace (was 1×, so 60× … 2880× all looked like real time).

export const EXACT_MAX = 60;                        // clock s per real s up to which cars are simulated exactly

/** Seconds of car simulation for a frame: realDt (s), running (▶ on), rate (clock s per real s). */
export function carSeconds(realDt, running, rate) {
  if (!running) return 0;
  return realDt * Math.min(rate, EXACT_MAX);
}

/** How the cars follow the clock: "paused" | "exact" | "density". */
export const carMode = (running, rate) => (!running ? "paused" : rate <= EXACT_MAX ? "exact" : "density");

export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`scene_clock: ${m}`); };
  ok(carSeconds(0.016, false, 1) === 0, "paused = still");
  ok(Math.abs(carSeconds(0.016, true, 10) - 0.16) < 1e-9, "10× steps 10×");
  ok(Math.abs(carSeconds(0.016, true, 2880) - 0.016 * EXACT_MAX) < 1e-9, "above EXACT_MAX: EXACT_MAX× pace");
  ok(carMode(true, 300) === "density" && carMode(true, 60) === "exact" && carMode(true, 1) === "exact" && carMode(false, 1) === "paused", "modes");
  return "OK scene_clock";
}
