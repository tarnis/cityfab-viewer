// Physical sky, sky light and haze from Takram's three-atmosphere (explorer/clouds_design.md C2):
// precomputed (Bruneton) scattering, loaded from assets/atmosphere/ (the library's own published
// textures, MIT; its GPU generator runs in idle time only and stalled for minutes while tiles
// loaded); the sky + sun disc + moon as a SkyMaterial drawn first in the scene (not by the haze
// effect, which paints sky over every pixel with nothing solid in it — flames and halos are
// see-through sprites and vanished against the sky; Matthew, 2026-12-25), and the haze on everything
// by distance (AerialPerspectiveEffect, a postprocessing effect);
// the sky's light on the scene (SkyLightProbe, a three.js LightProbe). Our own sun light stays
// (shadows, the warm-near-the-horizon colour).
// Units: the library's light is relative (sun ≈ 1); ours is SUN_LUX. The post chain scales the
// scene by 1/LIGHT_SCALE before the haze and by LIGHT_SCALE after it, so the library's sky and
// inscatter come out in our units and our materials / night lights are untouched.
// Frame: worldToECEF = inverse of the city tiles' re-orientation (setFrame once it is in place).
import * as THREE from "three";
import { PrecomputedTexturesLoader, AerialPerspectiveEffect, SkyLightProbe, SkyMaterial } from "@takram/three-atmosphere";

const TEXTURES = new URL("../../assets/atmosphere", import.meta.url).href;

export const LIGHT_SCALE = 2.6;   // = render_setup SUN_LUX: our sun at noon ≈ the library's sun × this
const SKY_FILL = 1.0;             // the sky probe's share (× LIGHT_SCALE); tuned against the old sky fill

/** A Takram atmosphere material (sky, stars) drawn in our units: its luminance uniforms × LIGHT_SCALE
 *  each frame (the post chain's 1/k … k leaves scene pixels unchanged). Returns the material. */
export function inOurUnits(material) {
  const before = material.onBeforeRender.bind(material);
  const u = material.uniforms, LUM = ["SUN_SPECTRAL_RADIANCE_TO_LUMINANCE", "SKY_SPECTRAL_RADIANCE_TO_LUMINANCE"];
  const base = Object.fromEntries(LUM.filter((k) => u[k]).map((k) => [k, u[k].value.clone()]));
  if (!Object.keys(base).length) console.warn(`atmosphere: ${material.name}: luminance uniforms not found — library units`);
  material.onBeforeRender = (...a) => {
    before(...a);
    for (const k in base) u[k].value.copy(base[k]).multiplyScalar(LIGHT_SCALE);
  };
  return material;
}

export class Atmosphere {
  constructor(renderer, camera) {
    this.ready = false;
    this.toEcef = new THREE.Matrix4();
    this.effect = new AerialPerspectiveEffect(camera, { sky: false, correctGeometricError: true });
    this.skyMaterial = inOurUnits(new SkyMaterial());
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.skyMaterial);   // covers clip space
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1e6;                         // first: everything else draws over it
    this.probe = new SkyLightProbe();
    this.probe.intensity = LIGHT_SCALE * SKY_FILL;
    this._sun = new THREE.Vector3(0, 1, 0);
    this._moon = new THREE.Vector3(0, 1, 0);
    this.whenReady = new PrecomputedTexturesLoader().setType(renderer).loadAsync(TEXTURES).then((t) => {
      this.textures = t;
      Object.assign(this.effect, t);
      Object.assign(this.skyMaterial, t);
      this.probe.irradianceTexture = t.irradianceTexture;
      this.ready = true;
    }).catch((e) => console.error("atmosphere textures:", e));
  }

  /** The world → ECEF matrix from a tileset group re-oriented to the city (3DTilesRendererJS). */
  setFrame(tiles) {
    tiles.group.updateMatrixWorld();
    this.toEcef.copy(tiles.group.matrixWorld).invert();
    this.effect.worldToECEFMatrix.copy(this.toEcef);
    this.probe.worldToECEFMatrix.copy(this.toEcef);
    this.skyMaterial.worldToECEFMatrix.copy(this.toEcef);
    this.framed = true;
  }

  /** Directions TO the sun and the moon in world coordinates (unit vectors). */
  setSky(sunWorld, moonWorld) {
    this._sun.copy(sunWorld).transformDirection(this.toEcef);
    this._moon.copy(moonWorld).transformDirection(this.toEcef);
    this.effect.sunDirection.copy(this._sun);
    this.effect.moonDirection.copy(this._moon);
    this.probe.sunDirection.copy(this._sun);
    this.skyMaterial.sunDirection.copy(this._sun);
    this.skyMaterial.moonDirection.copy(this._moon);
  }

  /** Sky light sampled where the camera looks (world position). */
  update(targetWorld) {
    if (!this.ready || !this.framed) return;
    this.probe.position.copy(targetWorld);
    this.probe.updateMatrixWorld();
    this.probe.update();
  }
}
