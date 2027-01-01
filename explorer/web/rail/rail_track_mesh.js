// The track drawn on the ground (IM4): every 1l edge as a ballast strip with ties (a small canvas texture
// repeated every TIE_M along the track, ties across the middle 2.6 m) and two rails at standard gauge.
// Two merged geometries for the whole area (two draws); polygon offset keeps the ballast over the ground skin.
import * as THREE from "three";

const BALLAST_W = 3.4, TIE_M = 0.6, GAUGE = 1.435, RAIL_W = 0.075, RAIL_H = 0.16, BALLAST_DROP = 0.2;

function tieTexture() {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 32;
  const g = c.getContext("2d"), img = g.createImageData(64, 32);
  for (let i = 0; i < 64 * 32; i++) {
    const x = i % 64, y = Math.floor(i / 64), n = 0.75 + 0.5 * Math.random();
    const tie = x >= 5 && x < 59 && y >= 10 && y < 22;          // 2.6 m of 3.4 m across, ~0.23 m of 0.6 m along
    const [r, gg, b] = tie ? [72, 58, 46] : [128, 120, 108];
    img.data.set([r * n, gg * n, b * n, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Strip along pts (Vector3, rail-head height): offsets left / right (m from the centre line), each at its own
 *  height dyL / dyR below the rail head (equal offsets = a vertical face), v per metre. */
function strip(pts, left, right, dyL, dyR, vPerM, out) {
  const { pos, uv, idx } = out, base = pos.length / 3;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
    let tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    if (i) s += pts[i].distanceTo(pts[i - 1]);
    const nx = tz, nz = -tx, p = pts[i];
    pos.push(p.x + nx * left, p.y + dyL, p.z + nz * left, p.x + nx * right, p.y + dyR, p.z + nz * right);
    uv.push(0, s * vPerM, 1, s * vPerM);
    if (i) { const k = base + 2 * i; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }   // up-facing (+Y)
  }
}

function geometry(out) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(out.uv, 2));
  g.setIndex(out.idx);
  g.computeVertexNormals();
  return g;
}

/** Meshes for the track edges (rail_net.buildRail().edges) → THREE.Group (ballast + rails). */
export function trackMeshes(edges) {
  const ballast = { pos: [], uv: [], idx: [] }, rails = { pos: [], uv: [], idx: [] };
  for (const e of edges) {
    if (e.pts.length < 2) continue;
    strip(e.pts, -BALLAST_W / 2, BALLAST_W / 2, -BALLAST_DROP, -BALLAST_DROP, 1 / TIE_M, ballast);
    for (const side of [-1, 1]) {
      const c = side * GAUGE / 2, l = c - RAIL_W / 2, r = c + RAIL_W / 2;
      strip(e.pts, l, r, 0, 0, 0, rails);                                    // rail head
      strip(e.pts, l, l, -RAIL_H, 0, 0, rails);                              // its two sides, down to the ties
      strip(e.pts, r, r, 0, -RAIL_H, 0, rails);
    }
  }
  const group = new THREE.Group();
  group.name = "track";
  const bMat = new THREE.MeshStandardMaterial({ map: tieTexture(), roughness: 0.95, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const rMat = new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.35, metalness: 0.8, side: THREE.DoubleSide });
  const b = new THREE.Mesh(geometry(ballast), bMat), r = new THREE.Mesh(geometry(rails), rMat);
  b.receiveShadow = r.receiveShadow = true;
  group.add(b, r);
  return group;
}
