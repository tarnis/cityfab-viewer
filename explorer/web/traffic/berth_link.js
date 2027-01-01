// Which hours of the scene's AIS day a ship lies at a dock (traffic/port_traffic_design.md PT4, intermodal IM6):
// a tanker, cargo ship or towboat (barge tows) stopped (SOG < STOP_KN) within NEAR_M of the dock stop, between two
// fixes — a berthed ship reports seldom, so the hours between its fixes count too. World frame x / z (the ships
// layer's tracks and the dock stop in the same frame).

const KINDS = new Set(["tanker", "cargo", "towboat"]);
const NEAR_M = 200, STOP_KN = 0.5;

/** vessels: ShipsLayer.vessels [{track: {kind, segs: [{t, x, z, sog}]}}]; pos {x, z} → [24 booleans]. */
export function busyHours(vessels, pos) {
  const busy = new Array(24).fill(false);
  const near = (s, i) => s.sog[i] < STOP_KN && Math.hypot(s.x[i] - pos.x, s.z[i] - pos.z) < NEAR_M;
  for (const { track } of vessels) {
    if (!KINDS.has(track.kind)) continue;
    for (const s of track.segs) {
      for (let i = 0; i < s.t.length; i++) {
        if (!near(s, i)) continue;
        const end = i + 1 < s.t.length && near(s, i + 1) ? s.t[i + 1] : s.t[i];
        for (let h = Math.floor(s.t[i] / 3600); h <= Math.min(23, Math.floor(end / 3600)); h++) if (h >= 0) busy[h] = true;
      }
    }
  }
  return busy;
}

/** Smoke test. */
export function selfTest() {
  const seg = (pts) => ({ t: pts.map((p) => p[0]), x: pts.map((p) => p[1]), z: pts.map((p) => p[2]), sog: pts.map((p) => p[3]) });
  const vessels = [
    { track: { kind: "tanker", segs: [seg([[3600 * 2.5, 10, 0, 0.1], [3600 * 6.2, 12, 0, 0.0], [3600 * 7, 900, 0, 8]])] } },
    { track: { kind: "tug", segs: [seg([[3600 * 12, 0, 0, 0]])] } },               // tugs don't count
  ];
  const b = busyHours(vessels, { x: 0, z: 0 });
  const hours = b.map((x, h) => (x ? h : -1)).filter((h) => h >= 0).join(",");
  if (hours !== "2,3,4,5,6") throw new Error(`berth_link: ${hours}`);
  return "OK berth_link (tanker at the dock 02:30–06:12)";
}
