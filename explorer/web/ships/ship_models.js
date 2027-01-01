// The ship library (water/water_design.md W4; step 5 copies assets/ships to <tileset>/ships/library/) as one
// InstancedMesh per model and detail level, like the vehicles (traffic/vehicle_models.js): a model's parts
// merged into one geometry carrying each part's tint (vertex colour), roughness, hull-paint flag and lens code
// (7 white masthead / stern, 8 red port, 9 green starboard, 10 yellow towing; from TEXCOORD_1). Per instance:
// the hull paint. Lenses glow at night (u_night); lens clusters (model frame) feed the halos (ship_draw.js).
// glTF frame: +X starboard, +Y up, −Z bow, origin on the waterline under the centre (the hull's design draft
// is below y = 0).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const CAPACITY = { near: 160, far: 320, barge_near: 480, barge_far: 960 };
export const LENS = { 7: [1, 0.93, 0.8], 8: [1, 0.05, 0.03], 9: [0.1, 1, 0.35], 10: [1, 0.75, 0.15] };
export const shipUniforms = { u_night: { value: 0 } };

const LENS_GLSL = Object.entries(LENS).map(([k, c]) =>
  `if (abs(vLens - ${k}.0) < 0.5) totalEmissiveRadiance += vec3(${c.map((v) => v.toFixed(2)).join(", ")}) * u_night * 5.0;`).join("\n");

const MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 1 });
MATERIAL.onBeforeCompile = (sh) => {
  sh.uniforms.u_night = shipUniforms.u_night;
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", `#include <common>
attribute float aRough, aPaint, aLens;
attribute vec3 iPaint;
varying float vRough, vLens;`)
    .replace("#include <color_vertex>", `#include <color_vertex>
vColor.rgb *= mix(vec3(1.0), iPaint, aPaint);
vRough = aRough; vLens = aLens;`);
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", `#include <common>
uniform float u_night;
varying float vRough, vLens;`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
${LENS_GLSL}`);
};
MATERIAL.customProgramCacheKey = () => "cityfab-ships-w5";

/** Group points closer than r (m) into clusters → [{p: Vector3 centroid, code}]. */
function cluster(points, code, r = 1.5) {
  const out = [];
  for (const p of points) {
    const c = out.find((k) => k.p.distanceTo(p) < r);
    if (c) { c.sum.add(p); c.n++; c.p.copy(c.sum).divideScalar(c.n); } else out.push({ p: p.clone(), sum: p.clone(), n: 1, code });
  }
  return out.map(({ p, code: k }) => ({ p, code: k }));
}

/** glTF scene → {geom with color / aRough / aPaint / aLens, lenses [{p, code}]}. */
function mergeModel(scene, paintPart) {
  const parts = [], lensPts = {};
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld), n = g.attributes.position.count;
    const code = g.attributes.uv1 ? Math.round(g.attributes.uv1.getX(0)) : 0;
    const c = o.material.color, fill = (v) => new THREE.Float32BufferAttribute(new Float32Array(n).fill(v), 1);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    for (const k of Object.keys(g.attributes)) if (!["position", "normal"].includes(k)) g.deleteAttribute(k);
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("aRough", fill(o.material.roughness));
    g.setAttribute("aPaint", fill(o.material.name === paintPart ? 1 : 0));
    g.setAttribute("aLens", fill(code));
    if (LENS[code]) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) (lensPts[code] ??= []).push(new THREE.Vector3().fromBufferAttribute(p, i));
    }
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  const lenses = Object.entries(lensPts).flatMap(([code, pts]) => cluster(pts, Number(code)));
  return { geom: mergeGeometries(parts), lenses };
}

function instanced(geom, cap) {
  const g = geom.clone();
  g.setAttribute("iPaint", new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3));
  const m = new THREE.InstancedMesh(g, MATERIAL, cap);
  m.count = 0;
  m.frustumCulled = false;                       // instances spread over the whole channel
  m.receiveShadow = true;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return m;
}

/** Load the library: {manifest, models: {name: {near, far, lenses, hull}}}; meshes added to group. */
export async function loadShips(baseUrl, group) {
  const manifest = await fetch(`${baseUrl}manifest.json`).then((r) => r.json());
  const loader = new GLTFLoader(), models = {}, barge = manifest.tow?.barge;
  await Promise.all(Object.entries(manifest.models).map(async ([name, m]) => {
    const paint = "painted_metal#hull";
    const near = mergeModel((await loader.loadAsync(baseUrl + m.near.file)).scene, paint);
    const far = mergeModel((await loader.loadAsync(baseUrl + m.far.file)).scene, paint);
    const cap = name === barge ? [CAPACITY.barge_near, CAPACITY.barge_far] : [CAPACITY.near, CAPACITY.far];
    models[name] = { near: instanced(near.geom, cap[0]), far: instanced(far.geom, cap[1]), lenses: near.lenses, hull: m.hull };
    group.add(models[name].near, models[name].far);
  }));
  return { manifest, models };
}
