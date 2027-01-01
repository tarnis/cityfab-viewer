// The aircraft library (CityFab IM8; step 5 copies assets/aircraft to <tileset>/air/library/) as one InstancedMesh
// per model and detail level, like the ships (ships/ship_models.js) — but the livery is the glTF's own vertex colour,
// kept and multiplied by each part's tint. Lens codes from TEXCOORD_1: 7 white tail, 8 red left wingtip, 9 green
// right wingtip, 12 red beacon (blinks); they glow at night, the beacons always blink (anti-collision lights).
// glTF frame: +X right wing, +Y up, −Z nose, origin on the ground under the main gear.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const CAPACITY = { near: 24, far: 96 };
export const LENS = { 7: [1, 0.95, 0.85], 8: [1, 0.06, 0.04], 9: [0.1, 1, 0.35], 12: [1, 0.08, 0.05] };
export const airUniforms = { u_night: { value: 0 }, u_time: { value: 0 } };

const MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 1 });
MATERIAL.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, airUniforms);
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nattribute float aRough, aLens;\nvarying float vRough, vLens;")
    .replace("#include <color_vertex>", "#include <color_vertex>\nvRough = aRough; vLens = aLens;");
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform float u_night, u_time;\nvarying float vRough, vLens;")
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
float blink = step(0.85, fract(u_time * 0.9));
if (abs(vLens - 7.0) < 0.5) totalEmissiveRadiance += vec3(1.0, 0.95, 0.85) * u_night * 5.0;
if (abs(vLens - 8.0) < 0.5) totalEmissiveRadiance += vec3(1.0, 0.06, 0.04) * u_night * 5.0;
if (abs(vLens - 9.0) < 0.5) totalEmissiveRadiance += vec3(0.1, 1.0, 0.35) * u_night * 5.0;
if (abs(vLens - 12.0) < 0.5) totalEmissiveRadiance += vec3(1.0, 0.08, 0.05) * blink * 6.0;`);
};
MATERIAL.customProgramCacheKey = () => "cityfab-air-im9";

/** glTF scene → {geom (colour = vertex colour × tint, aRough, aLens), lenses [{p, code}]}. */
function mergeModel(scene) {
  const parts = [], lenses = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld), n = g.attributes.position.count;
    const code = g.attributes.uv1 ? Math.round(g.attributes.uv1.getX(0)) : 0;
    const c = o.material.color, src = g.attributes.color, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r * (src ? src.getX(i) : 1), c.g * (src ? src.getY(i) : 1), c.b * (src ? src.getZ(i) : 1)], i * 3);
    for (const k of Object.keys(g.attributes)) if (!["position", "normal"].includes(k)) g.deleteAttribute(k);
    const fill = (v) => new THREE.Float32BufferAttribute(new Float32Array(n).fill(v), 1);
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("aRough", fill(o.material.roughness));
    g.setAttribute("aLens", fill(code));
    if (LENS[code]) {                                   // one halo per lens box: its centre
      const b = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
      for (let i = 0; i < n; i += 24) lenses.push({ p: new THREE.Vector3().fromBufferAttribute(g.attributes.position, i), code });
      if (!lenses.length) lenses.push({ p: b.getCenter(new THREE.Vector3()), code });
    }
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  return { geom: mergeGeometries(parts), lenses };
}

function instanced(geom, cap) {
  const m = new THREE.InstancedMesh(geom, MATERIAL, cap);
  m.count = 0;
  m.frustumCulled = false;                             // flights spread over ~45 km
  m.castShadow = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return m;
}

/** Load the library: {manifest, models: {key: {near, far, lenses, length}}}; meshes added to group. */
export async function loadAircraft(baseUrl, group) {
  const manifest = await fetch(`${baseUrl}manifest.json`).then((r) => r.json());
  const loader = new GLTFLoader(), models = {};
  await Promise.all(Object.entries(manifest.models).map(async ([key, m]) => {
    const near = mergeModel((await loader.loadAsync(baseUrl + m.near.file)).scene);
    const far = mergeModel((await loader.loadAsync(baseUrl + m.far.file)).scene);
    models[key] = { near: instanced(near.geom, CAPACITY.near), far: instanced(far.geom, CAPACITY.far), lenses: near.lenses, length: m.length_m };
    group.add(models[key].near, models[key].far);
  }));
  return { manifest, models };
}

/** The model for a flight: its airline's type, else the airline's first, else the fallback livery. */
export function modelFor(manifest, airline, type) {
  const f = manifest.flights?.[airline] ?? manifest.flights?._ ?? {};
  return f[type] ?? Object.values(f)[0] ?? Object.values(manifest.flights?._ ?? {})[0];
}
