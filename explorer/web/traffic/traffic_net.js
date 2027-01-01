// traffic.json (step 1i, copied beside tileset.json by step 5) → the road network in the page's
// world frame. A "piece" is a polyline a vehicle drives along: a lane of a road, or a connector
// across an intersection box from one lane's end to the next lane's start (lanes are trimmed short
// of their intersections in 1i). Pieces carry their vehicles front first (no overtaking in a lane).
import * as THREE from "three";
import { toWorld } from "../geo_frame.js";

const LIFT_M = 0.05;                  // above the DEM: the street skin sits a few cm over it

/** Polyline piece: pts Float32Array xyz, cum (m along), len. */
export function makePiece(points, road = null, lane = 0) {
  const n = points.length, pts = new Float32Array(n * 3), cum = new Float32Array(n);
  points.forEach((p, i) => {
    pts.set([p.x, p.y, p.z], i * 3);
    if (i) cum[i] = cum[i - 1] + p.distanceTo(points[i - 1]);
  });
  return { pts, cum, len: cum[n - 1], road, lane, cars: [], links: new Map() };
}

/** Position and unit tangent at distance s along a piece (clamped to its ends). */
export function pointAt(piece, s, pos, dir) {
  const { pts, cum } = piece, n = cum.length;
  s = Math.min(Math.max(s, 0), piece.len);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const t = (s - cum[lo]) / Math.max(cum[hi] - cum[lo], 1e-6), a = lo * 3, b = hi * 3;
  pos.set(pts[a] + (pts[b] - pts[a]) * t, pts[a + 1] + (pts[b + 1] - pts[a + 1]) * t, pts[a + 2] + (pts[b + 2] - pts[a + 2]) * t);
  if (dir) dir.set(pts[b] - pts[a], pts[b + 1] - pts[a + 1], pts[b + 2] - pts[a + 2]).normalize();
  return pos;
}

const P0 = new THREE.Vector3(), P3 = new THREE.Vector3(), T0 = new THREE.Vector3(), T3 = new THREE.Vector3();

/** Connector from the end of lane piece a to the start of lane piece b (cubic Bézier, cached on a). */
export function connector(a, b) {
  let c = a.links.get(b);
  if (c) return c;
  pointAt(a, a.len, P0, T0);
  pointAt(b, 0, P3, T3);
  const d = P0.distanceTo(P3), k = d / 3;
  const c1 = P0.clone().addScaledVector(T0, k), c2 = P3.clone().addScaledVector(T3, -k);
  const curve = new THREE.CubicBezierCurve3(P0.clone(), c1, c2, P3.clone());
  c = makePiece(curve.getPoints(Math.max(2, Math.ceil(d / 2))), null, 0);
  c.from = a; c.to = b;
  c.turn = Math.atan2(T0.x * T3.z - T0.z * T3.x, T0.x * T3.x + T0.z * T3.z);   // heading change (rad), > 0 = right turn (+Y up)
  a.links.set(b, c);
  return c;
}

/** Build the network. tiles: the city tileset (frame ready). Returns {roads, nodes, signals, edgeRoads, profile, profiles,
 *  dayFactor, profileSource}. */
export function buildNetwork(doc, tiles) {
  const nodes = new Map(doc.nodes.map((n) => [n.id, { ...n, stopSet: new Set(n.stop_roads), busyUntil: 0 }]));
  const roads = new Map();
  for (const r of doc.roads) {
    const lanes = r.lanes.map((lane, i) => makePiece(lane.map(([lon, lat, h]) => toWorld(tiles, lon, lat, h + LIFT_M)), null, i));
    const road = { id: r.id, u: r.u, v: r.v, cls: r.cls, speed: r.speed_ms, flow: r.flow_vpd, truck: r.truck ?? null, lanes, out: [] };
    lanes.forEach((p) => { p.road = road; });
    roads.set(r.id, road);
  }
  for (const [from, to, w] of doc.turns) {
    const a = roads.get(from), b = roads.get(to);
    if (a && b && w > 0) a.out.push({ road: b, w });
  }
  const signals = new Map();
  for (const s of doc.signals) {
    const phaseOf = new Map();
    s.phases.forEach((ids, k) => ids.forEach((id) => phaseOf.set(id, k)));
    signals.set(s.node, { ...s, phaseOf });
  }
  const edgeRoads = [...roads.values()].filter((r) => nodes.get(r.u)?.control === "edge");
  return { roads, nodes, signals, edgeRoads, profile: doc.profile,          // profiles / day_factor: by kind of day (TD1)
           profiles: doc.profiles ?? null, dayFactor: doc.day_factor ?? null, profileSource: doc.profile_source ?? null };
}
