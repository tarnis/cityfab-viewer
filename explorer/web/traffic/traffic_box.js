// Inside the intersection box (TR3b, Matthew: cars "going through other cars at lights"):
// - conflict zones: where two connectors of one node come within ZONE_M of each other (crossing
//   paths, merges into one lane, splits from one lane), as a stretch [a0, a1] along each;
// - following through a split: a car sees a leader that took a sibling connector of its lane
//   until that leader's rear has left their shared stretch (followLeaders);
// - entering (mayEnter, at the stop line, after the signal / stop sign allows it): wait while a
//   car on a conflicting connector has not cleared the zone, while a car with priority will reach a
//   conflicting path within GAP_S, and while the exit lane has no room (don't block the box);
//   priority: a left turn yields to traffic that isn't turning left; at a two-way stop the stop
//   road yields to the through road; otherwise the first to enter goes first;
// - in the box (boxHold): a car stops short of a zone that a car which entered earlier still holds.
const ZONE_M = 2.6, GAP_S = 4.0, ROOM_M = 1.5;

/** Register a connector with its node (call when a car plans onto it). */
export function register(net, conn) {
  const node = net.nodes.get(conn.from.road.v);
  if (!node) return;
  (node.conns ??= new Set()).add(conn);
}

/** Conflict zone of connectors c, k: {a0, a1, b0, b1} (m along each) or null. Cached on c. */
export function zone(c, k) {
  c.zones ??= new Map();
  if (c.zones.has(k)) return c.zones.get(k);
  let z = null;
  const p = c.pts, q = k.pts;
  for (let i = 0; i < c.cum.length; i++) {
    for (let j = 0; j < k.cum.length; j++) {
      const dx = p[i * 3] - q[j * 3], dz = p[i * 3 + 2] - q[j * 3 + 2];
      if (dx * dx + dz * dz > ZONE_M * ZONE_M) continue;
      z ??= { a0: Infinity, a1: -Infinity, b0: Infinity, b1: -Infinity };
      z.a0 = Math.min(z.a0, c.cum[i]); z.a1 = Math.max(z.a1, c.cum[i]);
      z.b0 = Math.min(z.b0, k.cum[j]); z.b1 = Math.max(z.b1, k.cum[j]);
    }
  }
  c.zones.set(k, z);
  (k.zones ??= new Map()).set(c, z && { a0: z.b0, a1: z.b1, b0: z.a0, b1: z.a1 });
  return z;
}

const leftTurn = (conn) => conn.turn < -0.5;
// Neighbouring lanes of one road going on to different lanes of one road run side by side: no conflict (I-10's lanes
// gave way to each other at every node, 2026-12-30)
// Straight on along the same kind of road (a freeway's through lanes): keeps going past cars crossing over to a ramp
// until they are actually in the shared zone — they find a gap instead (2026-12-30: I-10 queued behind its exits)
const through = (c) => Math.abs(c.turn ?? 0) < 0.15 && c.from.road && c.to.road && c.from.road.cls === c.to.road.cls;
const parallel = (c, k) => c.from.road && c.from.road === k.from.road && c.to.road === k.to.road && c.to !== k.to;

/** Leaders on sibling connectors (same start lane) still on the stretch they share with `conn`.
 *  sAt: the follower's distance along conn (negative while on the lane). Returns [gap, v]. */
export function followLeaders(conn, sAt) {
  let best = [Infinity, 0];
  for (const k of conn.from.links.values()) {
    if (k === conn) continue;
    const z = zone(conn, k);
    if (!z) continue;
    for (const y of k.cars) {
      const rear = y.s - y.len;
      if (rear > z.b1 || y.s < sAt) continue;     // past the shared stretch, or behind the follower
      if (rear - sAt < best[0]) best = [rear - sAt, y.v];
    }
  }
  return best;
}

/** May the car (on a lane, at its line, control allows) enter its next connector now? */
export function mayEnter(net, car, allowed) {
  const conn = car.route[0], exit = car.route[1], node = net.nodes.get(conn.from.road.v);
  const last = exit?.cars[exit.cars.length - 1];
  if (last && last.s - last.len < car.len + ROOM_M && last.v < 2) return false;
  for (const k of node?.conns ?? []) {
    if (k === conn || k.from === conn.from || parallel(conn, k)) continue;
    const z = zone(conn, k);
    if (!z) continue;
    const crossing = through(conn) && !through(k);
    if (k.cars.some((y) => y.s - y.len < z.b1 && (!crossing || y.s > z.b0))) return false;   // someone is in (or before) the zone
    const x = k.from.cars[0];
    if (!x || x === car || x.yielding || x.route[0] !== k || !allowed(x)) continue;
    if (!hasPriority(node, x, car)) continue;
    const toLine = k.from.len - x.s;
    if (toLine / Math.max(x.v, 0.5) < GAP_S && toLine < 60) return false;
  }
  return true;
}

/** Does approaching car x go before car c (both heading into the node's box)? */
function hasPriority(node, x, c) {
  const xs = node.stopSet.has(x.piece.road.id), cs = node.stopSet.has(c.piece.road.id);
  if (node.control === "stop" && xs !== cs) return cs;               // two-way stop: through road first
  if (node.control === "stop" && xs && cs) return false;            // all-way: one at a time (traffic_control)
  return leftTurn(c.route[0]) && !leftTurn(x.route[0]);
}

/** Distance (m) the car on a connector may still drive before a zone an earlier car holds; Infinity = free. */
export function boxHold(net, car) {
  const conn = car.piece, node = net.nodes.get(conn.from.road.v);
  let stop = Infinity;
  for (const k of node?.conns ?? []) {
    if (k === conn || k.from === conn.from || parallel(conn, k)) continue;
    const z = zone(conn, k);
    if (!z || car.s > z.a0 - 0.3) continue;
    for (const y of k.cars) {
      const first = y.enteredAt < car.enteredAt || (y.enteredAt === car.enteredAt && y.id < car.id);
      if (first && y.s - y.len < z.b1) stop = Math.min(stop, z.a0 - 1 - car.s);
    }
  }
  return stop;
}
