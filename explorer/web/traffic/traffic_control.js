// Intersection control for one approach (a road's end node), from step 1i's controls:
// - signal: phases in turn over the cycle (green_s each, from offset_s); a green ends with AMBER_S
//   of amber and ALL_RED_S of red on every approach (the box clears before the next phase); a car
//   that can't stop at amber commits; an approach in no phase is treated as always green;
// - stop sign (the road is in the node's stop_roads): come to a stop at the line, wait STOP_WAIT_S,
//   then go one at a time (the node is busy CLEAR_S after each car leaves its line);
// - none / the major road at a two-way stop: go.
export const AMBER_S = 3.0;
export const ALL_RED_S = 1.5;
export const STOP_WAIT_S = 1.2;
export const CLEAR_S = 2.0;

/** "green" | "amber" | "red" for a road's approach to a signal at time t (s). */
export function signalState(sig, roadId, t) {
  const k = sig.phaseOf.get(roadId);
  if (k === undefined) return "green";
  const start = sig.offset_s + sig.green_s.slice(0, k).reduce((a, b) => a + b, 0);
  const into = (((t - start) % sig.cycle_s) + sig.cycle_s) % sig.cycle_s;
  const g = sig.green_s[k];
  if (into >= g - ALL_RED_S) return "red";
  return into >= g - ALL_RED_S - AMBER_S ? "amber" : "green";
}

/**
 * Must the vehicle hold at the stop line now? car: {road, stopAt (s of its stop or -1), v};
 * distToLine (m); t (s). Updates the car's stop-sign state.
 */
export function mustHold(net, car, distToLine, t) {
  const road = car.piece.road, node = net.nodes.get(road.v);
  if (!node || node.control === "edge") return false;
  if (node.control === "signal") {
    const sig = net.signals.get(node.id);
    const st = sig ? signalState(sig, road.id, t) : "green";
    if (st === "red") return !car.committed;
    if (st === "amber" && !car.committed && car.v > 2 && distToLine <= car.v * car.v / 6 + 1) car.committed = true;  // can't stop at 3 m/s²
    if (st === "amber") return !car.committed;
    return false;
  }
  if (!node.stopSet.has(road.id) || car.cleared) return false;
  if (car.v < 0.4 && distToLine < 3) {                 // stopped at the line
    car.waitFrom ??= t;
    if (t - car.waitFrom >= STOP_WAIT_S && t >= node.busyUntil) {
      car.cleared = true;
      node.busyUntil = t + CLEAR_S;
      return false;
    }
  }
  return true;
}

/** Would the line let this car go now (no side effects)? Used to judge another car's priority. */
export function lineOpen(net, car, t) {
  const road = car.piece.road, node = road && net.nodes.get(road.v);
  if (!node || node.control === "edge") return true;
  if (node.control === "signal") {
    const sig = net.signals.get(node.id);
    return !sig || signalState(sig, road.id, t) === "green" || car.committed;
  }
  return !node.stopSet.has(road.id) || Boolean(car.cleared);
}

/** A car past its stop line (entering the box) commits through the signal. */
export function leaveLine(car) {
  car.committed = false;
  car.cleared = false;
  car.waitFrom = null;
}

/** Smoke test (no rendering): traffic/selftest.html runs it in a browser. Throws on failure. */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`traffic_control: ${m}`); };
  const sig = { offset_s: 5, cycle_s: 60, green_s: [30, 30], phaseOf: new Map([["a", 0], ["b", 1]]) };
  ok(signalState(sig, "a", 10) === "green" && signalState(sig, "a", 31) === "amber" && signalState(sig, "a", 34) === "red", "amber, all-red");
  ok(signalState(sig, "a", 40) === "red" && signalState(sig, "b", 40) === "green" && signalState(sig, "x", 40) === "green", "case");
  const node = { id: 1, control: "stop", stopSet: new Set(["a"]), busyUntil: 0 };
  const net = { nodes: new Map([[1, node]]), signals: new Map() };
  const car = { piece: { road: { id: "a", v: 1 } }, v: 0 };
  ok(mustHold(net, car, 1, 0) && mustHold(net, car, 1, 1.0) && !mustHold(net, car, 1, 1.3), "case");
  const car2 = { piece: { road: { id: "a", v: 1 } }, v: 0 };
  ok(mustHold(net, car2, 1, 1.4) && mustHold(net, car2, 1, 2.8) && !mustHold(net, car2, 1, 3.4), "case");
  return "OK traffic_control";
}
