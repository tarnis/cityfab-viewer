// splash_scene.js — the loading splash's animation, after Matthew's storyboard (2026-12-30): 01 grid & foundation
// (0–1 s) → 02 extrusion & assembly as wireframes (1–2.2 s) → 03 texture & colour bloom with a scan plane (2.2–3.4 s)
// → 04 settle + logo (3.4–4.5 s). The city sits in the upper part of the screen; the HTML logo / bar go below it
// (splash_hud.js). After 4.5 s the last frame holds with a slow glow pulse until the scene is ready.
// View only: loading_screen.js owns the progress and when the splash leaves. Geometry: splash_city.js.
import * as THREE from "three";
import { buildCity, buildEffects, buildGrid } from "./splash_city.js";

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const phase = (t, start, end) => clamp01((t - start) / (end - start));
export const SPLASH_S = 4.5;
export const STAGES = [[0, "GENERATING GRID"], [1.0, "FABRICATING URBAN MESH"], [2.2, "APPLYING GEOMETRY & MATERIALS"], [3.4, ""]];
const VIEW = 6.4;          // half the visible height in world units
const LIFT = 0.42;         // share of the view the city is raised by (room for the logo below)

export class SplashScene {
  constructor(wrap) {
    this.wrap = wrap;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    wrap.prepend(r.domElement);
    const scene = this.scene = new THREE.Scene();
    const cam = this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    cam.position.set(10, 10, 10); cam.lookAt(0, 0.8, 0);                       // true isometric
    scene.add(new THREE.AmbientLight(0x6fa8ff, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(4, 10, 2); scene.add(key);
    const rim = new THREE.DirectionalLight(0x8b5cf6, 1.2); rim.position.set(-6, 3, -4); scene.add(rim);
    this.point = new THREE.PointLight(0x22d3ee, 0, 18); this.point.position.set(0, 2.5, 0); scene.add(this.point);
    let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    this.g = buildGrid(scene);
    this.c = buildCity(scene, rand);
    this.fx = buildEffects(scene, rand);
    this.resize = this.resize.bind(this);
    this.resize(); addEventListener("resize", this.resize);
  }

  resize() {
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight, a = w / h, c = this.camera;
    const v = a < 1 ? VIEW / a * 0.8 : VIEW;                                     // portrait: keep the block's width
    this.renderer.setSize(w, h);
    c.left = -v * a; c.right = v * a; c.top = v * (1 - LIFT); c.bottom = -v * (1 + LIFT);
    c.updateProjectionMatrix();
  }

  /** Draw time t (seconds since start); returns the logo's fade-in 0–1. */
  render(t) {
    const tt = Math.min(t, SPLASH_S), { g, c, fx } = this;
    // 01 grid & foundation
    g.grid.material.opacity = 0.8 * phase(tt, 0, 0.8) * (1 - 0.5 * phase(tt, 2.2, 3.4));
    g.fine.material.opacity = 0.35 * phase(tt, 0.2, 1.0);
    g.nodes.material.opacity = phase(tt, 0.3, 0.9) * (0.75 + 0.25 * Math.sin(t * 7)) * (1 - 0.6 * phase(tt, 2.2, 3.4));
    g.leaders.material.opacity = 0.7 * phase(tt, 0.5, 1.0) * (1 - phase(tt, 1.6, 2.4));
    // 02 extrusion & assembly (wireframes grow) → 03 colour bloom (solids, windows, roofs light)
    c.roadMat.opacity = 0.9 * phase(tt, 0.9, 1.4);
    for (const b of c.towers) {
      b.g.scale.y = Math.max(0.001, easeOutCubic(phase(tt, 1.0 + b.delay, 2.0 + b.delay)));
      const solid = phase(tt, 2.2 + b.delay * 0.5, 3.0 + b.delay * 0.5);
      for (const p of b.parts) {
        p.wire.material.opacity = phase(tt, 1.0 + b.delay, 1.3 + b.delay) * (1 - 0.6 * solid);
        p.side.opacity = p.roof.opacity = 0.15 * phase(tt, 1.2, 2.0) + 0.85 * solid;
        p.side.emissiveIntensity = 0.9 * solid;
      }
    }
    const scan = phase(tt, 2.2, 3.4);
    fx.scan.position.y = 0.05 + scan * 5.2;
    fx.scan.material.opacity = 0.12 * Math.sin(Math.PI * scan);
    fx.specks.material.opacity = 0.8 * phase(tt, 1.0, 1.6) * (1 - phase(tt, 3.4, 4.2));
    fx.specks.position.y = (t * 0.4) % 1.5;
    const hold = t > SPLASH_S ? 0.12 * Math.sin((t - SPLASH_S) * 2.2) : 0;    // waiting on the scene
    fx.glow.material.opacity = 0.25 * phase(tt, 0.4, 1.2) + 0.45 * phase(tt, 2.2, 3.4) + hold;
    this.point.intensity = 30 * phase(tt, 2.2, 3.4) * (1 + hold * 3);
    // 04 settle
    c.city.position.y = -0.2 * (1 - easeOutBack(phase(tt, 3.3, 4.0)));
    const turn = 0.08 * (1 - phase(tt, 0, 4.2));                                  // drift into true iso
    c.city.rotation.y = turn; g.grid.rotation.y = g.fine.rotation.y = g.nodes.rotation.y = g.leaders.rotation.y = turn;
    this.renderer.render(this.scene, this.camera);
    return easeOutCubic(phase(tt, 3.45, 4.05));
  }

  dispose() {
    removeEventListener("resize", this.resize);
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.emissiveMap?.dispose(); m.dispose(); }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();                                            // give the GPU context back
  }
}
