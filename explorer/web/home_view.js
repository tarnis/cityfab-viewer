// The start / Home view (Matthew 2026-12-31: "Home doesn't really center on the 3d area… at least the heights"): the
// tileset frame's origin is the middle of the whole terrain area (Houston's sits ~1.15 km north of its buildings), so
// the view now aims at the middle of the 3D content itself — the median of the building blocks' tile positions
// (buildings/…), else the plant cells' (plant/…), from tileset.json — with the camera at an offset from it.
// Frame metres: +x west, +y up, +z north (as ?cam=).

const A = 6378137.0, E2 = 6.69437999014e-3, M_PER_DEG = 111320;

/** ECEF metres → [lon, lat] degrees (WGS84). */
export function ecefToLonLat(x, y, z) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2));
  for (let i = 0; i < 5; i++) {
    const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + E2 * N * Math.sin(lat), p);
  }
  return [(Math.atan2(y, x) * 180) / Math.PI, (lat * 180) / Math.PI];
}

const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

/** [x, z] (frame metres) of the middle of the 3D content in a tileset document; [0, 0] if it has none. */
export function contentCentre(doc, lon0, lat0) {
  const found = { buildings: [], plant: [] };
  const walk = (n) => {
    const kind = (n.content?.uri ?? "").split("/")[0];
    if (n.transform && found[kind]) found[kind].push(ecefToLonLat(n.transform[12], n.transform[13], n.transform[14]));
    for (const c of n.children ?? []) walk(c);
  };
  walk(doc.root ?? {});
  const pts = found.buildings.length ? found.buildings : found.plant;
  if (!pts.length) return [0, 0];
  const mlon = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  return [-median(pts.map((p) => (p[0] - lon0) * mlon)), median(pts.map((p) => (p[1] - lat0) * M_PER_DEG))];
}

/** The start view [x, y, z, tx, ty, tz] for a tileset: offset [dx, dy, dz] (m) from its content's middle. */
export async function homeView(tilesetUrl, lon0, lat0, offset = [-260, 240, 320]) {
  let c = [0, 0];
  try { c = contentCentre(await (await fetch(tilesetUrl)).json(), lon0, lat0); } catch { /* no tileset: origin */ }
  return [c[0] + offset[0], offset[1], c[1] + offset[2], c[0], 0, c[1]];
}

/** Smoke test (selftest.html): a block 1 km south / 100 m east of the frame point → centre x −100, z −1000. */
export function selfTest() {
  const lon0 = -95.4, lat0 = 29.79, toEcef = (lon, lat) => {
    const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180, N = A / Math.sqrt(1 - E2 * Math.sin(la) ** 2);
    return [N * Math.cos(la) * Math.cos(lo), N * Math.cos(la) * Math.sin(lo), N * (1 - E2) * Math.sin(la)];
  };
  const mlon = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  const e = toEcef(lon0 + 100 / mlon, lat0 - 1000 / M_PER_DEG);
  const T = (p) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1];
  const doc = { root: { children: [{ transform: T(e), content: { uri: "buildings/b0.glb" } },
                                   { transform: T(toEcef(lon0, lat0)), content: { uri: "instanced/x.glb" } }] } };
  const [x, z] = contentCentre(doc, lon0, lat0);
  if (Math.abs(x + 100) > 1 || Math.abs(z + 1000) > 1) throw new Error(`home_view centre ${x}, ${z}`);
  if (contentCentre({ root: {} }, lon0, lat0).join() !== "0,0") throw new Error("home_view empty");
  return "OK home_view";
}
