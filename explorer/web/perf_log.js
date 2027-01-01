// FPS flight log (Matthew: "a way of tracking the viewpoint and FPS for it as I fly around").
// Once a second while recording: frame rate, slowest frame, draw calls, triangles, the city tiles
// shown by kind (buildings / trees+props / ground / plant) with their draw pieces, moving vehicles,
// and the camera as a ?cam= value. Save downloads one JSON file: every sample, plus the slowest
// spots, each with a link that reopens the page at that viewpoint. Kept in localStorage too, so a
// reload or a crash loses at most 10 s; a log older than 10 minutes is not carried into a new session. ?perflog=1 starts recording on load.
import { kindOf } from "./tile_shaders.js";

const KEY = "cityfab-perflog";

export class FlightLog {
  constructor(city, camera, controls, renderer, ground, q) {
    Object.assign(this, { city, camera, controls, renderer, ground });
    this.samples = [];
    this.on = q.get("perflog") === "1";
    this.frames = 0; this.worstMs = 0; this.at = performance.now(); this.last = this.at;
  }

  /** Call once a frame after rendering; `extra` () → {traffic, ships, trains, hour}. */
  frame(extra) {
    const now = performance.now();
    this.worstMs = Math.max(this.worstMs, now - this.last);
    this.last = now;
    this.frames++;
    if (!this.on || now - this.at < 1000) return;
    this.samples.push(this.sample(now, extra()));
    this.frames = 0; this.worstMs = 0; this.at = now;
    if (this.samples.length % 10 === 0) this.store();
  }

  sample(now, extra) {
    const ri = this.renderer.info.render, g = this.ground, c = this.camera.position, t = this.controls.target;
    return {
      t: new Date().toISOString(), fps: +(this.frames * 1000 / (now - this.at)).toFixed(1),
      worst_ms: Math.round(this.worstMs), draws: ri.calls, tris_m: +(ri.triangles / 1e6).toFixed(2),
      tiles: this.tileCounts(), ...extra,
      cam: [c.x, c.y - g, c.z, t.x, t.y - g, t.z].map((v) => Math.round(v)).join(","),
      height_m: Math.round(c.y - g),
    };
  }

  /** Shown city tiles by kind: {kind: [tiles, draw pieces]}. */
  tileCounts() {
    const out = { loading: this.city.stats.downloading + this.city.stats.parsing };
    for (const tile of this.city.visibleTiles) {
      const kind = kindOf(tile.content?.uri ?? "") ?? "other";
      const row = (out[kind] ??= [0, 0]);
      row[0]++;
      tile.engineData?.scene?.traverse((o) => { if (o.isMesh && o.visible) row[1]++; });
    }
    return out;
  }

  store() {
    try { localStorage.setItem(KEY, JSON.stringify(this.samples.slice(-3600))); } catch { /* full: keep going */ }
  }

  /** The log as one object: summary, the 10 slowest spots with links, every sample. */
  report() {
    const s = this.samples, base = new URL(location.href);
    base.searchParams.delete("perflog");
    const link = (cam) => { base.searchParams.set("cam", cam); return base.href; };
    const fps = s.map((x) => x.fps).sort((a, b) => a - b);
    const pct = (p) => fps[Math.min(fps.length - 1, Math.floor(p * fps.length))];
    return {
      page: location.href, user_agent: navigator.userAgent, gpu: gpuName(this.renderer),
      screen: [innerWidth, innerHeight, devicePixelRatio], seconds: s.length,
      fps_median: pct(0.5), fps_p10: pct(0.1), fps_min: fps[0],
      slowest: [...s].sort((a, b) => a.fps - b.fps).slice(0, 10).map((x) => ({ ...x, link: link(x.cam) })),
      samples: s,
    };
  }

  save() {
    const blob = new Blob([JSON.stringify(this.report(), null, 1)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob), download: `cityfab_fps_${new Date().toISOString().slice(0, 19).replace(/:/g, "")}.json` });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /** Wire the panel row: checkbox #perflog, its readout #perflog-v, button #perflog-save. */
  bind(doc) {
    const box = doc.getElementById("perflog"), v = doc.getElementById("perflog-v");
    if (!box) return;
    const prior = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    const fresh = prior.length && Date.now() - Date.parse(prior[prior.length - 1].t) < 10 * 60 * 1000;
    if (fresh && !this.samples.length) this.samples = prior;   // carried over a reload (not an older session's log)
    box.checked = this.on;
    box.addEventListener("change", () => { this.on = box.checked; this.at = performance.now(); this.frames = 0; });
    doc.getElementById("perflog-save").addEventListener("click", () => this.save());
    doc.getElementById("perflog-clear").addEventListener("click", () => { this.samples = []; localStorage.removeItem(KEY); });
    setInterval(() => { v.textContent = `${this.samples.length} s`; }, 1000);
  }
}

function gpuName(renderer) {
  const gl = renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
}
