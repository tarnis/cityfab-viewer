// Flight tracks (CityFab 1m flights_<day>.json, IM9): each flight's fixes [t s from local standard midnight, lon,
// lat, ellipsoidal h] → world positions once (toXYZ), then the pose at any clock time: position between fixes,
// heading and climb from the direction of travel, bank from how fast the heading turns (coordinated turn).
import * as THREE from "three";

const MAX_BANK = 0.45;                                  // rad (~25°)
const BANK_K = 9.0;                                     // bank per (rad / s) of turn

/** doc → [{id, callsign, airline, type, dir, t: Float64Array, p: Float32Array (x, y, z)}]. toXYZ(lon, lat, h) → Vector3. */
export function buildFlights(doc, toXYZ) {
  return (doc.flights ?? []).map((f) => {
    const n = f.track.length, t = new Float64Array(n), p = new Float32Array(n * 3);
    f.track.forEach(([ts, lon, lat, h], i) => { t[i] = ts; const v = toXYZ(lon, lat, h); p.set([v.x, v.y, v.z], i * 3); });
    return { id: f.id, callsign: f.callsign, airline: f.airline, type: f.type, dir: f.dir, t, p };
  });
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
const yawOf = (dx, dz) => Math.atan2(dx, dz);

/** Pose at clock ts → out {pos: Vector3, yaw, pitch, bank, aloft} or null outside the flight. */
export function poseAt(f, ts, out) {
  const t = f.t, n = t.length;
  if (n < 2 || ts < t[0] || ts > t[n - 1]) return null;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= ts) lo = mid; else hi = mid; }
  const u = (ts - t[lo]) / Math.max(t[hi] - t[lo], 1e-6);
  A.fromArray(f.p, lo * 3); B.fromArray(f.p, hi * 3);
  out.pos.copy(A).lerp(B, u);
  const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, horiz = Math.hypot(dx, dz);
  out.yaw = yawOf(dx, dz);
  out.pitch = Math.atan2(dy, Math.max(horiz, 1e-3));
  out.bank = 0;
  if (hi + 1 < n) {                                     // turn rate from the next leg
    C.fromArray(f.p, (hi + 1) * 3);
    let d = yawOf(C.x - B.x, C.z - B.z) - out.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    out.bank = Math.max(-MAX_BANK, Math.min(MAX_BANK, -BANK_K * d / Math.max(t[hi + 1] - t[hi], 1e-3)));
  }
  out.speed = Math.hypot(dx, dy, dz) / Math.max(t[hi] - t[lo], 1e-6);
  return out;
}

/** Smoke test (selftest.html): a straight climb, a turn. */
export function selfTest() {
  const toXYZ = (lon, lat, h) => new THREE.Vector3(lon, h, lat);
  const [f] = buildFlights({ flights: [{ id: "a", track: [[0, 0, 0, 0], [10, 0, 100, 10], [20, 50, 186, 20]] }] }, toXYZ);
  const o = { pos: new THREE.Vector3() };
  if (poseAt(f, -1, o) !== null || poseAt(f, 21, o) !== null) throw new Error("air_tracks: outside");
  poseAt(f, 5, o);
  if (Math.abs(o.pos.z - 50) > 1e-6 || Math.abs(o.yaw) > 1e-9 || !(o.pitch > 0.09 && o.pitch < 0.11) || !(o.bank < 0)) throw new Error("air_tracks: pose");
  return "OK air_tracks";
}
