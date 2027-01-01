// Shader for the scene tileset (scene.json: trees, street props, wires): street
// light lenses glow at night. The prop library writes a constant TEXCOORD_1 on
// each lens (3 = LED, 4 = sodium — the same light its ground pool gets, Module 05
// night_lights.py); everything else has none, which Cesium reads as (0, 0), so
// trees and props render as before. u_night 0 day … 1 night (time_of_day.js);
// the emissive goes past 1, so with Night glow (bloom) the heads get a halo.
/* global Cesium */

export const LAMP_GLOW = 3.0;                       // 5 blew sodium out to white under bloom

// Shared with the three.js page (explorer/web/tile_shaders.js). kind = TEXCOORD_1.x;
// diffuse / emissive linear. Uniforms: u_night, u_glow.
export const LAMP_GLSL = `
void ss_lamp(float kind, inout vec3 diffuse, inout vec3 emissive) {
  if (kind > 2.5 && u_night > 0.01) {
    vec3 c = kind < 3.5 ? vec3(0.95, 0.93, 0.86) : vec3(1.0, 0.58, 0.22);   // LED / sodium
    emissive += c * u_glow * u_night;
    diffuse = mix(diffuse, c * 0.3, u_night);
  }
}`;

const FRAGMENT = `${LAMP_GLSL}
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  ss_lamp(fsInput.attributes.texCoord_1.x, material.diffuse, material.emissive);
}`;

export function sceneShader() {
  return new Cesium.CustomShader({
    uniforms: {
      u_night: { type: Cesium.UniformType.FLOAT, value: 0.0 },
      u_glow: { type: Cesium.UniformType.FLOAT, value: LAMP_GLOW },
    },
    fragmentShaderText: FRAGMENT,
  });
}
