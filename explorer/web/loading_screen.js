// Loading screen (Matthew 2026-12-29: "a loading screen with percentage loaded while things are coming up"; splash
// 2026-12-30: his Cityfab-Splash.js, splash_scene.js). One real percentage under the logo: terrain counts for the
// first 30 %, the city tiles for the rest (3DTilesRendererJS loadProgress; load_order.js opens the city after the
// terrain). It leaves once the animation has played AND the city has tiles on screen with ≥ 90 % loaded (or nothing
// left) for a second, or at a click anywhere; it never comes back for later paging (the status line shows that).
import { HUD_CSS, HUD_HTML, stageLabel, timecode } from "./splash_hud.js";
import { SplashScene, SPLASH_S } from "./splash_scene.js";

const TERRAIN_SHARE = 0.3;
const SETTLE_S = 1.0;
const ENOUGH = 0.9;
const FIRST_CAP = 0.85;                 // city share shown before its first tiles are on screen
const GLIDE = 2.5;                      // per second: how fast the bar closes on its target                     // share loaded at which the splash may leave (the rest pages in on screen)

export class LoadingScreen {
  constructor(doc, globe, city, order) {
    Object.assign(this, { globe, city, order, done: false, shown: 0, settled: 0, t0: performance.now() });
    const el = this.el = doc.createElement("div");
    el.id = "loading";
    el.innerHTML = HUD_HTML;
    doc.body.appendChild(el);
    el.addEventListener("click", () => this.hide());
    [this.logo, this.bar, this.pct, this.stage, this.skip, this.tc, this.tag] = [".cf-logo", ".cf-bar", ".cf-pct",
      ".cf-stage", ".cf-skip", ".cf-tc.l", ".cf-tag"].map((s) => el.querySelector(s));
    try { this.scene = new SplashScene(el); } catch (e) { console.warn("splash animation off:", e); this.scene = null; }
    const tick = (now) => {                       // own frame loop: the main loop stalls while tiles parse
      if (this.done) return;
      const t = this.age(now), lp = this.scene ? this.scene.render(t) : 1, label = stageLabel(t);
      this.tc.textContent = timecode(t);
      this.tag.classList.toggle("off", !label);
      if (label) this.tag.firstChild.textContent = label;
      this.logo.style.opacity = lp;
      this.logo.style.transform = `translateY(${14 * (1 - lp)}px) scale(${0.96 + 0.04 * lp})`;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  age(now = performance.now()) { return (now - this.t0) / 1000; }

  /** Call once a frame from the main loop; t = seconds. */
  update(t) {
    if (this.done) return;
    const g = this.globe ? this.globe.loadProgress : 1;
    const open = this.order.open;
    const c = open ? this.city.loadProgress : 0;
    // The city's loadProgress counts only what is queued so far: just after it opens that is a few top tiles, done at
    // once (the bar sat at 99 % with nothing on screen) → its share stops at FIRST_CAP until city tiles are shown, and
    // the bar glides toward the target (never backwards as new tiles queue).
    const cityP = this.city.visibleTiles.size > 0 ? c : Math.min(c, FIRST_CAP);
    const p = open ? TERRAIN_SHARE + (1 - TERRAIN_SHARE) * cityP : TERRAIN_SHARE * g;
    const dt = this.lastT === undefined ? 0 : Math.min(0.5, t - this.lastT);
    this.lastT = t;
    this.shown = Math.max(this.shown, this.shown + (p - this.shown) * Math.min(1, dt * GLIDE));
    const s = this.city.stats, idle = s.downloading + s.parsing + s.queued === 0;
    // Enough to explore: the city on screen and most of it in (Matthew: "Never gets past 99%" — the loader keeps
    // queuing finer tiles as the view settles, so "nothing left to load" came long after the scene looked done).
    const ready = open && this.city.visibleTiles.size > 0 && (idle || this.shown >= ENOUGH);
    const pc = ready ? 100 : Math.min(99, Math.floor(100 * this.shown));
    this.bar.style.width = `${pc}%`;
    this.pct.textContent = `${pc}%`;
    this.stage.textContent = !open ? "LOADING TERRAIN" : ready ? "ENGINE READY" : c < 1 ? "LOADING THE CITY" : "ALMOST THERE";
    this.skip.textContent = ready ? "LAUNCHING…" : "click to explore now";
    this.settled = ready ? this.settled || t : 0;
    if (this.settled && t - this.settled > SETTLE_S && this.age() > SPLASH_S) this.hide();
  }

  hide() {
    if (this.done) return;
    this.done = true;
    cancelAnimationFrame(this.raf);
    document.body.classList.remove("booting");                  // the windows come up as the splash fades
    this.el.classList.add("gone");
    setTimeout(() => { this.scene?.dispose(); this.el.remove(); }, 500);
  }
}

export const LOADING_CSS = HUD_CSS;
