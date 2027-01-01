// One AIS day (step 1j's ships_<day>.json, W3) in the page's world frame, and each vessel's pose at a time of
// that day. Fixes are [t s since local midnight, lon, lat, heading °, sog kn] in segments; a vessel exists only
// inside its segments (between a segment's first and last fix). Between fixes the position is linear in time
// (the track was simplified time-synchronously, so that is what it recorded); the heading follows the leg's own
// direction on a moving leg (reported heading on a slow one) and eases through each fix into the next leg's.
// Pure maths (the caller passes the frame); selfTest() is run by ships/selftest.html.
const D2R = Math.PI / 180;
const MOVING_M = 25;                         // a leg shorter than this is drift / swing at the berth

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a, b, f) => a + wrap(b - a) * f;
const smooth = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); };

/** The cached day to play for a scene date: that exact day if cached, else the same month-day in the newest year
 *  cached, else the nearest by day of year. */
export function pickDay(index, sceneDate = new Date()) {
  const days = index?.days ?? [];
  if (!days.length) return null;
  const exact = days.find((d) => d.date === sceneDate.toISOString().slice(0, 10));
  if (exact) return exact;
  const doy = (d) => (Date.UTC(2001, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(2001, 0, 1)) / 864e5;
  const want = doy(sceneDate);
  const dist = (d) => { const x = Math.abs(doy(new Date(`${d.date}T00:00:00Z`)) - want); return Math.min(x, 365 - x); };
  return days.slice().sort((a, b) => dist(a) - dist(b) || (a.date < b.date ? 1 : -1))[0];
}

/** day doc + frame → vessels [{id, kind, name, length, width, draft, segs: [{t: Float64Array, x, y, z, yawS, yawE}]}].
 * toXYZ(lon, lat, vessel) → {x, y, z} world (y = the water there); east / north: world unit vectors {x, z}. */
export function buildTracks(doc, toXYZ, east, north) {
  const yawOf = (hdgDeg) => {                // compass heading → world yaw (dir = (sin yaw, cos yaw) in x, z)
    const h = hdgDeg * D2R, dx = east.x * Math.sin(h) + north.x * Math.cos(h), dz = east.z * Math.sin(h) + north.z * Math.cos(h);
    return Math.atan2(dx, dz);
  };
  return (doc?.vessels ?? []).map((v) => ({
    id: v.id, kind: v.kind, name: v.name ?? null, length: v.length, width: v.width, draft: v.draft,
    segs: v.segments.filter((s) => s.length).map((s) => {
      const n = s.length, t = new Float64Array(n), x = new Float64Array(n), y = new Float64Array(n), z = new Float64Array(n);
      const hdg = new Float64Array(n), sog = new Float32Array(n);
      s.forEach((f, i) => { const p = toXYZ(f[1], f[2], v); t[i] = f[0]; x[i] = p.x; y[i] = p.y; z[i] = p.z; hdg[i] = yawOf(f[3] ?? 0); sog[i] = f[4]; });
      const yawS = new Float64Array(Math.max(n - 1, 1)), yawE = new Float64Array(Math.max(n - 1, 1));
      for (let i = 0; i < n - 1; i++) {
        const dx = x[i + 1] - x[i], dz = z[i + 1] - z[i];
        if (Math.hypot(dx, dz) > MOVING_M) {
          const a = Math.atan2(dx, dz);
          const back = Math.abs(wrap(a - hdg[i])) > 2.2 && Math.abs(wrap(a - hdg[i + 1])) > 2.2;   // backing down
          yawS[i] = yawE[i] = back ? wrap(a + Math.PI) : a;
        } else { yawS[i] = hdg[i]; yawE[i] = hdg[i + 1]; }
      }
      if (n === 1) yawS[0] = yawE[0] = hdg[0];
      return { t, x, y, z, sog, yawS, yawE };
    }),
  }));
}

/** Pose of vessel v at time ts (s since local midnight) into out {x, y, z, yaw, sog}; false if not on the water then. */
export function poseAt(v, ts, out) {
  for (const s of v.segs) {
    const n = s.t.length;
    if (ts < s.t[0] || ts > s.t[n - 1]) continue;
    if (n === 1) { Object.assign(out, { x: s.x[0], y: s.y[0], z: s.z[0], yaw: s.yawS[0], sog: s.sog[0] }); return true; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s.t[m] <= ts) lo = m; else hi = m; }
    const f = (ts - s.t[lo]) / Math.max(s.t[hi] - s.t[lo], 1e-6);
    out.x = s.x[lo] + (s.x[hi] - s.x[lo]) * f;
    out.y = s.y[lo] + (s.y[hi] - s.y[lo]) * f;
    out.z = s.z[lo] + (s.z[hi] - s.z[lo]) * f;
    out.sog = s.sog[lo] + (s.sog[hi] - s.sog[lo]) * f;
    const leg = lerpAngle(s.yawS[lo], s.yawE[lo], f);
    const cornerIn = lo > 0 ? lerpAngle(s.yawE[lo - 1], s.yawS[lo], 0.5) : s.yawS[lo];
    const cornerOut = lo + 1 < n - 1 ? lerpAngle(s.yawE[lo], s.yawS[lo + 1], 0.5) : s.yawE[lo];
    out.yaw = f < 0.5 ? lerpAngle(cornerIn, leg, smooth(0, 0.5, f)) : lerpAngle(leg, cornerOut, smooth(0.5, 1, f));
    return true;
  }
  return false;
}

export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`ship_tracks: ${m}`); };
  const m = 111320, toXYZ = (lon, lat) => ({ x: -lon * m, y: 0, z: lat * m });    // frame: +X west, +Z north
  const doc = { vessels: [{ id: "v1", kind: "tug", length: 30, width: 11, draft: 4, segments: [
    [[0, 0, 0, 0, 6], [60, 0, 0.001, 0, 6], [120, 0.001, 0.001, 90, 6]],
    [[1000, 0.01, 0.01, 180, 0], [5000, 0.01, 0.01, 182, 0]]] }] };
  const [v] = buildTracks(doc, toXYZ, { x: -1, z: 0 }, { x: 0, z: 1 }), p = {};
  const deg = (a) => Math.round(((a / D2R) % 360 + 360) % 360);
  ok(poseAt(v, 30, p) && Math.abs(p.z - 55.66) < 0.1 && deg(p.yaw) === 0, "north leg", p);
  ok(poseAt(v, 60, p) && deg(p.yaw) === 315, "corner eased half way (north → west in world yaw)", deg(p.yaw));
  ok(poseAt(v, 119, p) && deg(p.yaw) === 270, "east leg = world yaw 270 (+X west)", deg(p.yaw));
  ok(!poseAt(v, 500, p), "gap between segments: not on the water");
  ok(poseAt(v, 3000, p) && deg(p.yaw) === 179 && p.sog === 0, "moored: reported heading", deg(p.yaw));
  const idx = { days: [{ date: "2024-06-12" }, { date: "2024-12-01" }] };
  ok(pickDay(idx, new Date("2026-06-20T12:00:00Z")).date === "2024-06-12", "nearest by day of year");
  ok(pickDay(idx, new Date("2026-01-03T12:00:00Z")).date === "2024-12-01", "wraps the year");
  ok(pickDay({ days: [{ date: "2023-06-12" }, { date: "2024-06-12" }] }, new Date("2023-06-12T00:00:00Z")).date === "2023-06-12",
     "an exact cached day wins over a newer same month-day");
  return "OK ship_tracks";
}
