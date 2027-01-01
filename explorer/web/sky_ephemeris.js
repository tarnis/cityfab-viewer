// Stars and the moon from an ephemeris (explorer/clouds_design.md C5), from three-atmosphere's bundled
// astronomy-engine: the date is today + the time slider (local standard time, as the sun in solar.js).
// Stars: the Yale Bright Star catalogue (assets/atmosphere/stars.bin, ~9,000 stars) as one Points draw,
// StarsMaterial in BACKGROUND mode (placed at the far plane, dimmed through the atmosphere by the same
// scattering tables as the sky, so they fade at dusk and near the horizon). Rotated ECI → ECEF (Earth's
// rotation + precession) → our world (rotation only). No depth write: the haze treats their pixels as sky,
// and the clouds draw over them.
// Moon: real topocentric direction (observer = the city's frame origin) and its illuminated fraction
// (from the sun–moon elongation). moonLight() turns those into our night light: brightness × phase ×
// above the horizon, with a floor (skyglow over a city — Matthew's taste call, 25 %); direction eases
// to a fixed high one when the moon is down, so shadows never come from below the ground.
import * as THREE from "three";
import { StarsGeometry, StarsMaterial, getECIToECEFRotationMatrix, getMoonDirectionECEF,
         getSunDirectionECEF } from "@takram/three-atmosphere";
import { LIGHT_SCALE, inOurUnits } from "./atmosphere.js";

const STARS = new URL("../../assets/atmosphere/stars.bin", import.meta.url).href;
export const MOON_FLOOR = 0.25;          // share of full-moon light left on a moonless night
const STAR_GAIN = 4.0;                   // × LIGHT_SCALE; tuned against exposure 1.3 at night (headless: 1 showed a handful)
const MOON_DISC_GAIN = 3;                // the sky's moon disc (library: ~2e-6 of the sun's radiance) read dim
const STAR_PX = 2.0;                     // point size (× pixel ratio)
const DOWN_DIR = new THREE.Vector3(-0.369, 0.819, -0.439).normalize();   // world: x west, z north   // the old fixed moon: az 140°, el 55°

export class SkyEphemeris {
  /** atmo: the page's Atmosphere (its textures, frame and sun). */
  constructor(atmo) {
    this.atmo = atmo;
    atmo.skyMaterial.lunarRadianceScale = MOON_DISC_GAIN;
    this.material = inOurUnits(new StarsMaterial({ background: true, ground: false }));
    this.material.pointSize = STAR_PX;
    this.material.intensity = LIGHT_SCALE * STAR_GAIN;
    this.material.depthWrite = false;
    this.points = null;
    this.worldFromEcef = new THREE.Matrix4();
    this.moon = { world: new THREE.Vector3(0, 1, 0), fraction: 1, up: 1 };
    this._eci = new THREE.Matrix4(); this._m = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._obs = new THREE.Vector3();
    this.whenReady = Promise.all([fetch(STARS).then((r) => r.arrayBuffer()), atmo.whenReady]).then(([buf]) => {
      Object.assign(this.material, atmo.textures);
      this.points = new THREE.Points(new StarsGeometry(buf), this.material);
      this.points.frustumCulled = false;
      this.points.matrixAutoUpdate = false;
      this.points.renderOrder = -1e6 + 1;            // right after the sky plane
      if (this._date) this.setDate(this._date);
    }).catch((e) => console.error("stars:", e));
  }

  /** Once the atmosphere has its frame (world → ECEF). */
  setFrame() {
    const toEcef = this.atmo.toEcef;
    this.worldFromEcef.extractRotation(toEcef.clone().invert());
    this._obs.setFromMatrixPosition(toEcef);         // the frame's origin in ECEF (m)
    this.material.worldToECEFMatrix.copy(toEcef);
    this.framed = true;
    if (this._date) this.setDate(this._date);
  }

  /** The sky at `date` (a Date): star rotation, moon direction in world + phase. */
  setDate(date) {
    this._date = date;
    if (!this.framed) return this.moon;
    getECIToECEFRotationMatrix(date, this._eci);
    if (this.points) { this.points.matrix.multiplyMatrices(this.worldFromEcef, this._eci); this.points.matrixWorldNeedsUpdate = true; }
    getMoonDirectionECEF(date, this._m, this._obs);
    getSunDirectionECEF(date, this._s);
    this.moon.fraction = (1 - this._m.dot(this._s)) / 2;   // 0 new … 1 full
    this.moon.world.copy(this._m).transformDirection(this.worldFromEcef);
    this.moon.up = THREE.MathUtils.smoothstep(this.moon.world.y, Math.sin(-0.01), Math.sin(0.17));   // −0.6° … 10°
    this.material.sunDirection.copy(this.atmo._sun);
    return this.moon;
  }

  /** Our night light: {dir (world, toward the light), share of full-moon light}. */
  moonLight() {
    const m = this.moon, w = THREE.MathUtils.smoothstep(m.world.y, Math.sin(0.03), Math.sin(0.26));   // 2° … 15°
    const dir = DOWN_DIR.clone().lerp(m.world, w).normalize();
    return { dir, share: Math.max(MOON_FLOOR, m.fraction * m.up) };
  }
}
