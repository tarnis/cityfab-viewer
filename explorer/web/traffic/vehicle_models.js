// The vehicle library (TR2, step 5 copies it to <tileset>/vehicles/) as one InstancedMesh per
// model and detail level: a model's parts are merged into one geometry that carries each part's
// tint (vertex colour), roughness, paint flag and lens code (5 head / 6 tail, from TEXCOORD_1),
// so all vehicles of a model are one draw. Per instance: paint colour and a brake flag.
// One shared material: plain PBR; the body takes the instance's paint; lenses glow at night
// (u_night) and tail lights brighten when braking. Cars receive the sun's shadows; they cast none
// into the shadow map (it is redrawn only when tiles change) — vehicle_draw.js puts a soft
// contact shadow under each instead. At night (Matthew 2026-12-30: "they're black now at night except the lights")
// they take the street lamps' light like trees and poles (lamp_light_glsl.js, uniforms shared by useLamps) plus
// a faint fill (NIGHT_FILL × their colour), so a car away from any lamp still reads.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { LAMP_LIGHT_GLSL } from "../lamp_light_glsl.js";

export const CAPACITY = { near: 320, far: 1024 };

export const vehicleUniforms = { u_night: { value: 0 } };
const NIGHT_FILL = 0.08;
const LAMP_NAMES = ["u_lamps", "u_lampN", "u_downV"];

/** Share the street lamps' uniforms (street_lights.js puts them on the tiles' U); call before cars draw. */
export function useLamps(U) {
  for (const n of LAMP_NAMES) if (U[n]) vehicleUniforms[n] = U[n];
}

function patch(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.u_night = vehicleUniforms.u_night;
    const lamps = LAMP_NAMES.every((n) => vehicleUniforms[n]);
    if (lamps) for (const n of LAMP_NAMES) sh.uniforms[n] = vehicleUniforms[n];
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
attribute float aRough, aPaint, aLens, iBrake;
attribute vec3 iPaint;
varying float vRough, vLens, vBrake;`)
      .replace("#include <color_vertex>", `#include <color_vertex>
vColor.rgb *= mix(vec3(1.0), iPaint, aPaint);
vRough = aRough; vLens = aLens; vBrake = iBrake;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float u_night;
varying float vRough, vLens, vBrake;
${lamps ? LAMP_LIGHT_GLSL : ""}`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * u_night * ${NIGHT_FILL.toFixed(3)};
${lamps ? "totalEmissiveRadiance += diffuseColor.rgb * cf_lampLight(-vViewPosition, normal);" : ""}
if (vLens > 4.5 && vLens < 5.5) totalEmissiveRadiance += vec3(1.0, 0.95, 0.86) * u_night * 6.0;
if (vLens > 5.5) totalEmissiveRadiance += vec3(1.0, 0.06, 0.03) * (u_night * 2.5 + vBrake * 3.0);`);
  };
  return mat;
}

const MATERIAL = patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 1 }));

/** glTF scene → one geometry with color / aRough / aPaint / aLens; lens centroids (model frame). */
function mergeModel(scene, paintPart) {
  const parts = [], lens = { head: [], tail: [] };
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
    if (code === 5 || code === 6) lens[code === 5 ? "head" : "tail"].push(g);
    parts.push(g);
  });
  const geom = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  return { geom, lens: { head: centroids(lens.head), tail: centroids(lens.tail) } };
}

/** Left / right centroids of a lens kind's vertices (by the sign of x). */
function centroids(geoms) {
  const side = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (const g of geoms) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = side[p.getX(i) < 0 ? 0 : 1];
      s[0] += p.getX(i); s[1] += p.getY(i); s[2] += p.getZ(i); s[3]++;
    }
  }
  return side.filter((s) => s[3]).map((s) => new THREE.Vector3(s[0] / s[3], s[1] / s[3], s[2] / s[3]));
}

function instanced(geom, cap) {
  const g = geom.clone();
  g.setAttribute("iPaint", new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3));
  g.setAttribute("iBrake", new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
  const m = new THREE.InstancedMesh(g, MATERIAL, cap);
  m.count = 0;
  m.frustumCulled = false;                         // instances spread over the whole area
  m.receiveShadow = true;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return m;
}

/** Load the library: {manifest, models: {key: {near, far, lens}}}; meshes added to group. */
export async function loadVehicles(baseUrl, group) {
  const manifest = await fetch(`${baseUrl}manifest.json`).then((r) => r.json());
  const loader = new GLTFLoader(), models = {};
  await Promise.all(Object.entries(manifest).map(async ([key, m]) => {
    const paint = m.paint?.part ?? null;
    const near = mergeModel((await loader.loadAsync(baseUrl + m.near.file)).scene, paint);
    const far = mergeModel((await loader.loadAsync(baseUrl + m.far.file)).scene, paint);
    models[key] = { near: instanced(near.geom, CAPACITY.near), far: instanced(far.geom, CAPACITY.far), lens: near.lens };
    group.add(models[key].near, models[key].far);
  }));
  return { manifest, models };
}
