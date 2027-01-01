// rail.json (step 1l, copied to <tileset>/rail/ by step 5) → the track in the page's world frame and the routes
// trains run on (traffic/intermodal_design.md IM4).
// A route is grown from each line FRA counts trains on (busiest first): at each switch the train takes the
// smoothest way on (turn < MAX_TURN_DEG; main track before industrial, siding, yard, spur), out to where the
// track ends — an open end (track that runs on past the area: trains enter / leave) or a dead end (stub / spur
// end: trains stop and come back). Lines a route already covers get no route of their own (one train flow per
// stretch of track). Crossings are placed on the routes by distance along them.
import * as THREE from "three";
import { makePiece } from "../traffic/traffic_net.js";

export const RAIL_HEAD_M = 0.42;                    // rail head above the DEM (ballast + tie + rail)
const MAX_TURN_DEG = 35, MAX_ROUTE_M = 8000;
const RANK = { main: 0, industrial: 1, siding: 2, yard: 3, spur: 4, crossover: 5 };

/** Unit direction (x, z) leaving node n along edge e, over its first ~15 m. */
function leaving(e, n) {
  const p = e.u === n ? e.pts : [...e.pts].reverse(), a = p[0];
  let b = p[p.length - 1];
  for (const q of p) if (Math.hypot(q.x - a.x, q.z - a.z) > 15) { b = q; break; }
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return [(b.x - a.x) / l, (b.z - a.z) / l];
}

const other = (e, n) => (e.u === n ? e.v : e.u);

/** From node n, arrived on edge e: the smoothest way on (or null). allow(f): may the walk take f? */
function next(at, e, n, allow) {
  const [dx, dz] = leaving(e, n), cmin = Math.cos(THREE.MathUtils.degToRad(MAX_TURN_DEG));
  let best = null;
  for (const f of at.get(n) ?? []) {
    if (f === e || !allow(f)) continue;
    const [fx, fz] = leaving(f, n), c = -(dx * fx + dz * fz);
    if (c < cmin) continue;
    const key = RANK[f.kind] * 10 - c;
    if (!best || key < best.key) best = { key, f };
  }
  return best?.f ?? null;
}

/** Walk on from node n (arrived on e) → [{e, fwd}], final node. */
function walk(at, e, n, used, limitM) {
  const out = [];
  let len = 0;
  for (let f = next(at, e, n, (x) => !used.has(x)); f && len < limitM; f = next(at, e, n, (x) => !used.has(x))) {
    used.add(f); out.push({ e: f, fwd: f.u === n }); len += f.len;
    e = f; n = other(f, n);
  }
  return [out, n];
}

/** The ordered edge chain of an FRA line (its edges meet end to end) → [{e, fwd}], its two end nodes. */
function chainOf(line, edgeById) {
  const es = line.edges.map((id) => edgeById.get(id)).filter(Boolean), deg = new Map();
  for (const e of es) for (const n of [e.u, e.v]) deg.set(n, (deg.get(n) ?? 0) + 1);
  const ends = [...deg].filter(([, c]) => c === 1).map(([n]) => n);
  if (ends.length !== 2) return null;                // a closed loop: no route
  const left = new Set(es), seq = [];
  let n = ends[0];
  while (left.size) {
    const e = [...left].find((x) => x.u === n || x.v === n);
    if (!e) return null;
    left.delete(e); seq.push({ e, fwd: e.u === n }); n = other(e, n);
  }
  return { seq, a: ends[0], b: n };
}

/** Route pieces: [{e, fwd}] → polyline piece (makePiece) at rail-head height + the edge offsets along it. */
function routePiece(seq) {
  const pts = [], at = new Map();
  let s = 0;
  for (const { e, fwd } of seq) {
    at.set(e.id, { s, fwd, len: e.len });
    const p = fwd ? e.pts : [...e.pts].reverse();
    pts.push(...(pts.length ? p.slice(1) : p));
    s += e.len;
  }
  return Object.assign(makePiece(pts), { edgeAt: at });
}

/** Distance along a piece of the point nearest q (Vector3), by segments. */
export function project(piece, q) {
  const { pts, cum } = piece;
  let best = [Infinity, 0];
  for (let i = 0; i + 1 < cum.length; i++) {
    const a = i * 3, b = a + 3, ex = pts[b] - pts[a], ez = pts[b + 2] - pts[a + 2], l2 = ex * ex + ez * ez || 1e-9;
    const t = Math.min(1, Math.max(0, ((q.x - pts[a]) * ex + (q.z - pts[a + 2]) * ez) / l2));
    const d = Math.hypot(pts[a] + ex * t - q.x, pts[a + 2] + ez * t - q.z);
    if (d < best[0]) best = [d, cum[i] + t * (cum[i + 1] - cum[i])];
  }
  return best;                                        // [distance m, s]
}

/** Build edges (world frame), routes and crossings. place(lon, lat, h) → world Vector3 (geo_frame.toWorld). */
export function buildRail(doc, place) {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n])), lift = (h) => (h ?? 0) + RAIL_HEAD_M;
  const edges = doc.edges.map((e) => ({ ...e, len: e.len_m, pts: e.pts.map(([lon, lat, h]) => place(lon, lat, lift(h))) }));
  const edgeById = new Map(edges.map((e) => [e.id, e])), at = new Map();
  for (const e of edges) for (const n of [e.u, e.v]) { if (!at.has(n)) at.set(n, []); at.get(n).push(e); }
  const busy = doc.lines.filter((l) => l.day + l.night + l.switching > 0)
    .sort((x, y) => (y.day + y.night + y.switching) - (x.day + x.night + x.switching));
  const covered = new Set(), routes = [];
  for (const line of busy) {
    if (covered.has(line.id)) continue;
    const ch = chainOf(line, edgeById);
    if (!ch) continue;
    const used = new Set(ch.seq.map((x) => x.e));
    const [back, na] = walk(at, ch.seq[0].e, ch.a, used, MAX_ROUTE_M / 2);
    const [fore, nb] = walk(at, ch.seq[ch.seq.length - 1].e, ch.b, used, MAX_ROUTE_M / 2);
    const seq = [...back.reverse().map(({ e, fwd }) => ({ e, fwd: !fwd })), ...ch.seq, ...fore];
    const ids = new Set(seq.map((x) => x.e.id));
    for (const l of busy) if (l.edges.every((id) => ids.has(id))) covered.add(l.id);
    const piece = routePiece(seq);
    routes.push({ id: `r${line.id}`, line, piece, edges: ids, kind: line.edges.map((id) => edgeById.get(id)?.kind)[0] ?? "main",
                  openA: Boolean(nodes.get(na)?.edge), openB: Boolean(nodes.get(nb)?.edge), crossings: [] });
  }
  const crossings = doc.crossings.map((c) => ({ ...c, pos: place(c.lon, c.lat, lift(c.gate?.[2] ?? doc.edges.find((e) => e.id === c.edge)?.pts[0][2])) }));
  for (const c of crossings) for (const r of routes) {
    if (!r.edges.has(c.edge)) continue;
    const [d, s] = project(r.piece, c.pos);
    if (d < 25) r.crossings.push({ crossing: c, s });
  }
  return { edges, routes, crossings };
}

/** Smoke test (no tiles): two straight lines meeting at a switch. */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`rail_net: ${m}`); };
  const place = (lon, lat, h) => new THREE.Vector3(lon * 1e5, h, -lat * 1e5);
  const ll = (x, y) => [x / 1e5, y / 1e5, 0];
  const doc = {
    nodes: [{ id: 1, edge: true }, { id: 2 }, { id: 3 }, { id: 4, edge: false }],
    edges: [{ id: "a", u: 1, v: 2, kind: "main", len_m: 100, pts: [ll(0, 0), ll(0, 100)] },
            { id: "b", u: 2, v: 3, kind: "main", len_m: 100, pts: [ll(0, 100), ll(0, 200)] },
            { id: "c", u: 2, v: 4, kind: "spur", len_m: 100, pts: [ll(0, 100), ll(100, 100)] }],
    lines: [{ id: 7, edges: ["a"], day: 5, night: 2, switching: 0 }, { id: 8, edges: ["b"], day: 1, night: 0, switching: 0 }],
    crossings: [{ id: "X", edge: "b", lon: 0, lat: 150 / 1e5, gate: [0, 150 / 1e5, 0] }],
  };
  const { routes } = buildRail(doc, place);
  ok(routes.length === 1, `one route over the straight way (got ${routes.length})`);
  ok(routes[0].edges.has("b") && !routes[0].edges.has("c"), "no sharp turn onto the spur");
  ok(routes[0].openA !== routes[0].openB, "one open end (node 1), one dead end (node 3)");
  ok(Math.abs(routes[0].piece.len - 200) < 1e-3, "route length");
  const x = routes[0].crossings[0];
  ok(x && Math.abs(x.s - (routes[0].openA ? 150 : 50)) < 1e-3, `crossing 150 m from node 1 (got ${x?.s})`);
  return "OK rail_net";
}
