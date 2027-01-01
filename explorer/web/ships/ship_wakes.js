// Foam on the water around moving vessels (water/water_design.md W5): two instanced decals, both flat just
// above the water surface and lit like the water (white, rough), faded in by speed over ground:
// - the bow wash: a foam outline hugging the hull, heaviest at the bow (sized to the hull);
// - the wake: from the stern back, a turbulent centre stripe that widens and fades plus the two diverging
//   arms of the Kelvin wedge (19.5° each side); length by speed (~30 m + 20 m per knot, ≤ hull × (1 + kn / 5),
//   ≤ 500 m). The decals move rigidly with the hull (a wake does not yet curve behind a turning ship).
// Textures are drawn once on canvases; per instance a fade (iFade) scales the alpha.
import * as THREE from "three";

const MAX = 400;
const WEDGE = Math.tan(19.5 * Math.PI / 180);
const LIFT_M = 0.2;                        // above the water's own height (water.js lifts it 0.15)

// Alpha maps (three reads the green channel), drawn per pixel: shape × streaky foam noise (stretched along the
// wake, so it reads as churned water, not dots). Top of the texture (v = 1) is the bow / stern end.
function hash(x, y) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
function noise(x, y) {                         // value noise, 0–1
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const foam = (x, y) => 0.55 * noise(x, y) + 0.3 * noise(2.1 * x, 2.1 * y) + 0.15 * noise(4.3 * x, 4.3 * y);

function paint(w, h, alpha) {                  // alpha(x −1…1 across, y 0…1 from the top) → 0–1
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d"), img = g.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = Math.round(255 * Math.min(Math.max(alpha((2 * i + 1) / w - 1, (j + 0.5) / h), 0), 1)), k = 4 * (j * w + i);
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

const washTex = () => paint(128, 256, (x, y) => {   // foam hugging the hull, heaviest at the bow
  const yy = 2 * y - 1, d = Math.abs(Math.hypot(x / 0.72, (yy + 0.06) / 0.84) - 1);
  const ring = Math.exp(-((d / 0.07) ** 2)) + 0.35 * Math.exp(-((d / 0.2) ** 2));
  const bow = 1 - 0.7 * Math.min(Math.max((yy + 0.6) / 1.4, 0), 1);
  return ring * bow * (0.35 + 0.9 * foam(x * 6, y * 10));
});

const wakeTex = () => paint(128, 512, (x, f) => {   // centre stripe widening aft + soft Kelvin arms
  const half = 0.14 + 0.3 * f, stripe = Math.exp(-2 * (x / half) ** 2) * (1 - f) ** 1.8;
  const ua = 0.12 + 0.88 * f, arm = 0.35 * Math.exp(-(((Math.abs(x) - ua) / 0.04) ** 2)) * (1 - f) ** 3;
  const n = foam(x * 5, f * 40);
  return stripe * (0.25 + 0.95 * n) + arm * (0.3 + 0.8 * n);
});

function decal(tex, renderOrder) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xf2f4f2, roughness: 0.85, metalness: 0, alphaMap: tex, transparent: true,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float iFade;\nvarying float vFade;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFade = iFade;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vFade;")
      .replace("#include <alphamap_fragment>", "#include <alphamap_fragment>\ndiffuseColor.a *= vFade;");
  };
  mat.customProgramCacheKey = () => "cityfab-wake";
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);   // x across, z along (+z = v 0 … bottom)
  g.setAttribute("iFade", new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1));
  const m = new THREE.InstancedMesh(g, mat, MAX);
  m.count = 0;
  m.frustumCulled = false;
  m.renderOrder = renderOrder;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return m;
}

const M = new THREE.Matrix4(), S = new THREE.Matrix4();

export class ShipWakes {
  constructor(group) {
    this.wash = decal(washTex(), 2);
    this.wake = decal(wakeTex(), 1);
    group.add(this.wake, this.wash);
  }

  begin() { this.wash.count = 0; this.wake.count = 0; }

  /** One moving hull: pose = matrix of the hull frame on the waterline (−Z bow); len / beam m; sog kn. */
  add(pose, len, beam, sog) {
    const fade = Math.min(Math.max((sog - 0.8) / 5, 0), 1);
    if (fade <= 0 || this.wake.count >= MAX) return;
    const lift = M.makeTranslation(0, LIFT_M, 0);
    let i = this.wash.count++;
    S.makeScale(beam * 1.45, 1, len * 1.12).premultiply(lift).premultiply(pose);   // plane centred on the hull
    this.wash.setMatrixAt(i, S);
    this.wash.geometry.attributes.iFade.setX(i, 0.35 + 0.65 * fade);
    const L = Math.min(30 + sog * 20, len * (1 + sog / 5), 500), W = Math.max(beam * 1.3, 2 * WEDGE * L);
    i = this.wake.count++;
    S.makeScale(W, 1, L).premultiply(M.makeTranslation(0, LIFT_M - 0.01, len / 2 + L / 2)).premultiply(pose);
    this.wake.setMatrixAt(i, S);
    this.wake.geometry.attributes.iFade.setX(i, fade);
  }

  end() {
    for (const m of [this.wash, this.wake]) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iFade.needsUpdate = true; }
  }

  setVisible(on) { this.wash.visible = this.wake.visible = on; }
}
