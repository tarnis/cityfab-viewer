// splash_city.js — the splash's geometry (Matthew's storyboard 2026-12-30): a glowing foundation grid with nodes and
// rising leader lines, one compact diamond city block (stepped towers with window bands, cross roads, a central
// plaza), a scan plane, a glow under the block and rising specks. Built once; splash_scene.js animates it.
import * as THREE from "three";

const SIDES = [0x1d4ed8, 0x2563eb, 0x0ea5e9, 0x0284c7, 0x3b82f6];
const ROOF = 0x7dd3fc;
const CELL = 1.0;

/** Canvas texture of lit window bands (emissive map), shared by every tower side. */
function windowTexture() {
  const c = Object.assign(document.createElement("canvas"), { width: 32, height: 64 });
  const g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, 32, 64);
  for (let y = 4; y < 64; y += 8) for (let x = 3; x < 32; x += 7) {
    g.fillStyle = Math.random() < 0.75 ? "#9be7ff" : "#1e3a8a";
    g.fillRect(x, y, 4, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture() {
  const c = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
  const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(103,232,249,0.9)"); r.addColorStop(0.45, "rgba(59,130,246,0.45)");
  r.addColorStop(0.75, "rgba(124,58,237,0.18)"); r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Grid: 4 × 4 cells of 2 m, glowing nodes at the 25 crossings, leader lines rising from six of them. */
export function buildGrid(scene) {
  const grid = new THREE.GridHelper(8, 4, 0x22d3ee, 0x22d3ee);
  grid.material.transparent = true; grid.material.opacity = 0;
  const fine = new THREE.GridHelper(8, 16, 0x0e7490, 0x0e7490);
  fine.material.transparent = true; fine.material.opacity = 0;
  const pts = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) pts.push(new THREE.Vector3(i * 2, 0.02, j * 2));
  const nodes = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.PointsMaterial({ color: 0xa5f3fc, size: 0.28, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
  const lead = [];
  for (const k of [2, 6, 10, 14, 18, 22]) lead.push(pts[k], pts[k].clone().setY(1.6 + (k % 3) * 0.5));
  const leaders = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lead),
    new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0 }));
  scene.add(grid, fine, nodes, leaders);
  return { grid, fine, nodes, leaders };
}

/** One tower: up to three stacked boxes, each narrower (setbacks), windows on the sides, light roofs. */
function tower(rand, h, w, winTex) {
  const g = new THREE.Group(), parts = [];
  const tiers = h > 2.4 ? 3 : h > 1.3 ? 2 : 1;
  let y = 0, ww = w;
  for (let k = 0; k < tiers; k++) {
    const th = k === tiers - 1 ? h - y : h * (k === 0 ? 0.55 : 0.28);
    const geo = new THREE.BoxGeometry(ww, th, ww); geo.translate(0, y + th / 2, 0);
    const col = new THREE.Color(SIDES[Math.floor(rand() * SIDES.length)]);
    const win = winTex.clone(); win.repeat.set(Math.max(1, Math.round(ww * 2)), Math.max(1, Math.round(th * 2))); win.needsUpdate = true;
    const side = new THREE.MeshStandardMaterial({ color: col, roughness: 0.3, metalness: 0.2, emissive: 0xffffff,
      emissiveMap: win, emissiveIntensity: 0, transparent: true, opacity: 0 });
    const roof = new THREE.MeshStandardMaterial({ color: ROOF, emissive: ROOF, emissiveIntensity: 0.3, transparent: true, opacity: 0 });
    const solid = new THREE.Mesh(geo, [side, side, roof, side, side, side]);
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0 }));
    g.add(solid, wire); parts.push({ side, roof, wire });
    y += th; ww *= 0.72;
  }
  return { g, parts };
}

/** Diamond block: cells with |x| + |z| ≤ 4, cross roads on the axes, a plaza at the centre; taller to the middle. */
export function buildCity(scene, rand) {
  const winTex = windowTexture(), city = new THREE.Group(), towers = [];
  for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) {
    const d = Math.abs(gx) + Math.abs(gz);
    if (d > 4 || gx === 0 || gz === 0) continue;                   // outside the diamond / the cross roads
    const h = 0.5 + (4.4 - d) * 0.55 + Math.pow(rand(), 2) * 1.6;
    const t = tower(rand, h, 0.66 + rand() * 0.18, winTex);
    t.g.position.set(gx * CELL * 1.05, 0, gz * CELL * 1.05); t.g.scale.y = 0.001;
    city.add(t.g);
    towers.push({ ...t, delay: d * 0.1 + rand() * 0.2 });
  }
  const plaza = tower(rand, 0.25, 0.8, winTex);                     // low plaza pavilion at the crossing
  city.add(plaza.g); plaza.g.scale.y = 0.001; towers.push({ ...plaza, delay: 0 });
  const roadGeo = new THREE.PlaneGeometry(0.34, 8.6); roadGeo.rotateX(-Math.PI / 2);
  const roadMat = new THREE.MeshBasicMaterial({ color: 0x0b2a4a, transparent: true, opacity: 0 });
  const roads = [new THREE.Mesh(roadGeo, roadMat), new THREE.Mesh(roadGeo, roadMat)];
  roads[1].rotation.y = Math.PI / 2; roads.forEach((r) => { r.position.y = 0.01; city.add(r); });
  scene.add(city);
  return { city, towers, roadMat };
}

/** Scan plane (rises through the city in the colour bloom), glow under the block, rising specks. */
export function buildEffects(scene, rand) {
  const scanGeo = new THREE.PlaneGeometry(7.6, 7.6); scanGeo.rotateX(-Math.PI / 2);         // square on the grid = diamond on screen
  const scan = new THREE.Mesh(scanGeo, new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.set(14, 9, 1); glow.position.set(0, 0.2, 0);
  const n = 220, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = (rand() - 0.5) * 7; pos[i * 3 + 1] = rand() * 5; pos[i * 3 + 2] = (rand() - 0.5) * 7; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const specks = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x67e8f9, size: 0.05, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(glow, scan, specks);
  return { scan, glow, specks };
}
