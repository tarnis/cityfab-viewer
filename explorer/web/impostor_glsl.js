// Tree impostors (trees_design.md § T6): a quad that turns to the camera and shows the 3 baked views
// (hemi-octahedral N × N grid, tools/tree_library/botaniq/impostor_frames.py — same direction / basis
// formulas) nearest the view direction, blended, lit with the baked model-space normals. Works per instance
// (EXT_mesh_gpu_instancing → instanceMatrix: yaw + crown / height scale, as the near model).
// patchImpostor(material) reads material.userData.cityfab_impostor {frames, center, radius} (glTF extras)
// and the material's map (albedo atlas) + normalMap (normal atlas); returns false if it isn't one.
// impostorDepth(material) is its shadow caster: the same quad, turned to the sun (in the shadow pass the camera
// is the sun's orthographic shadow camera, so the quad faces along its view direction and shows the view baked
// from the sun's side), cut out by the atlas alpha.
import * as THREE from "three";

const SHADOW_CUT = 0.5;          // atlas alpha below this casts no shadow

const VERT_HEAD = /* glsl */ `
uniform vec3 uImpCenter; uniform float uImpRadius; uniform float uImpN;
varying vec2 vImpGrid; varying vec2 vImpQ; varying vec3 vImpN0; varying vec3 vImpN1; varying vec3 vImpN2;
vec2 impEncode(vec3 d) {
  float s = abs(d.x) + d.y + abs(d.z);
  vec2 p = d.xz / s;
  return vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
}`;

const VERT_PROJECT = /* glsl */ `
  mat4 impM = modelMatrix;
  #ifdef USE_INSTANCING
    impM = impM * instanceMatrix;
  #endif
  mat3 impL = mat3(impM);
  vec4 impCW = impM * vec4(uImpCenter, 1.0);
  vec3 impToCam = isOrthographic ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])   // shadow pass: the sun
                                 : cameraPosition - impCW.xyz;
  vec3 impD = inverse(impL) * impToCam;
  impD.y = max(impD.y, 0.0);
  impD = normalize(impD + vec3(0.0, 1e-5, 0.0));
  float impH = length(impD.xz);
  vec3 impR = impH < 1e-4 ? vec3(1.0, 0.0, 0.0) : vec3(impD.z, 0.0, -impD.x) / impH;
  vec3 impU = normalize(cross(impD, impR));
  vImpQ = vec2(uv.x, 1.0 - uv.y);                        // quad corner, v up
  vec2 impQ = vImpQ * 2.0 - 1.0;
  vec3 impP = uImpCenter + (impR * impQ.x + impU * impQ.y) * uImpRadius;
  vImpGrid = impEncode(impD) * (uImpN - 1.0);
  mat3 impNM = mat3(viewMatrix) * transpose(inverse(impL));
  vImpN0 = impNM[0]; vImpN1 = impNM[1]; vImpN2 = impNM[2];
  vec4 mvPosition = viewMatrix * (impM * vec4(impP, 1.0));
  gl_Position = projectionMatrix * mvPosition;`;

const FRAG_HEAD = /* glsl */ `
uniform sampler2D uImpNormal; uniform float uImpN;
varying vec2 vImpGrid; varying vec2 vImpQ; varying vec3 vImpN0; varying vec3 vImpN1; varying vec3 vImpN2;
vec2 impAt(vec2 f) {
  vec2 a = (clamp(f, 0.0, uImpN - 1.0) + vImpQ) / uImpN;
  return vec2(a.x, 1.0 - a.y);
}
vec3 impW; vec2 impF0, impF1, impF2;
void impFrames() {
  vec2 b = floor(vImpGrid), f = vImpGrid - b;
  impF1 = b + vec2(1.0, 0.0); impF2 = b + vec2(0.0, 1.0);
  if (f.x + f.y < 1.0) { impF0 = b; impW = vec3(1.0 - f.x - f.y, f.x, f.y); }
  else { impF0 = b + vec2(1.0); impW = vec3(f.x + f.y - 1.0, 1.0 - f.y, 1.0 - f.x); }
}`;

const FRAG_MAP = /* glsl */ `
  impFrames();
  vec4 impC = texture2D(map, impAt(impF0)) * impW.x + texture2D(map, impAt(impF1)) * impW.y
            + texture2D(map, impAt(impF2)) * impW.z;
  diffuseColor *= vec4(impC.rgb / max(impC.a, 1e-3), impC.a);`;

const FRAG_NORMAL = /* glsl */ `
  vec3 impNl = (texture2D(uImpNormal, impAt(impF0)).xyz * impW.x + texture2D(uImpNormal, impAt(impF1)).xyz * impW.y
              + texture2D(uImpNormal, impAt(impF2)).xyz * impW.z) * 2.0 - 1.0;
  normal = normalize(mat3(vImpN0, vImpN1, vImpN2) * impNl);
  nonPerturbedNormal = normal;`;

export function isImpostor(material) {
  return !!(material && material.userData && material.userData.cityfab_impostor);
}

export function patchImpostor(material) {
  if (!isImpostor(material) || material.userData.impPatched) return false;
  const info = material.userData.cityfab_impostor;
  const normalTex = material.normalMap;
  material.normalMap = null;                     // model-space normals, sampled by hand (not tangent space)
  material.side = 0;                             // FrontSide: the quad always faces the camera
  material.shadowSide = 2;                       // DoubleSide in the shadow pass (FrontSide would draw back faces only)
  material.userData.impPatched = true;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uImpCenter = { value: info.center };
    sh.uniforms.uImpRadius = { value: info.radius };
    sh.uniforms.uImpN = { value: info.frames };
    sh.uniforms.uImpNormal = { value: normalTex };
    sh.vertexShader = VERT_HEAD + "\n" + sh.vertexShader.replace("#include <project_vertex>", VERT_PROJECT);
    sh.fragmentShader = FRAG_HEAD + "\n" + sh.fragmentShader
      .replace("#include <map_fragment>", FRAG_MAP)
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n" + FRAG_NORMAL);
  };
  material.customProgramCacheKey = () => "impostor";
  material.needsUpdate = true;
  return true;
}

/** Depth material for an impostor's shadow (one per impostor material, cached on it); null if it isn't one. */
export function impostorDepth(material) {
  if (!isImpostor(material)) return null;
  if (material.userData.impDepth) return material.userData.impDepth;
  const info = material.userData.cityfab_impostor;
  const depth = new THREE.MeshDepthMaterial({ map: material.map });
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.uImpCenter = { value: info.center };
    sh.uniforms.uImpRadius = { value: info.radius };
    sh.uniforms.uImpN = { value: info.frames };
    sh.vertexShader = VERT_HEAD + "\n" + sh.vertexShader.replace("#include <project_vertex>", VERT_PROJECT);
    sh.fragmentShader = FRAG_HEAD.replace("uniform sampler2D uImpNormal; ", "") + "\n" + sh.fragmentShader
      .replace("#include <map_fragment>", FRAG_MAP + `\n  if (diffuseColor.a < ${SHADOW_CUT.toFixed(2)}) discard;`);
  };
  depth.customProgramCacheKey = () => "impostor_depth";
  material.userData.impDepth = depth;
  return depth;
}
