// splash_hud.js — the splash's HTML layer after Matthew's storyboard (2026-12-30): corner brackets, a running
// timecode, a callout tag with a leader line naming the stage (GENERATING GRID → FABRICATING URBAN MESH →
// APPLYING GEOMETRY & MATERIALS), and below the city the logo, a status row over the bar and a line under it.
// Markup + CSS only; loading_screen.js fills it.
import { STAGES } from "./splash_scene.js";

export const HUD_HTML = `
  <div class="cf-corner tl"></div><div class="cf-corner tr"></div><div class="cf-corner bl"></div><div class="cf-corner br"></div>
  <div class="cf-tc l">00:00:00</div><div class="cf-tc r">CITYFAB</div>
  <div class="cf-tag"><span></span></div>
  <div class="cf-logo"><div class="cf-name">cityfab</div><div class="cf-sub">3D CITY GENERATOR</div>
    <div class="cf-row"><span class="cf-stage">LOADING TERRAIN</span><span class="cf-pct">0%</span></div>
    <div class="cf-track"><div class="cf-bar"></div></div>
    <div class="cf-skip">click to explore now</div></div>`;

/** Timecode "mm:ss:ff" (30 frames a second) for t seconds. */
export function timecode(t) {
  const f = Math.floor(t * 30), p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(f / 1800))}:${p(Math.floor(f / 30) % 60)}:${p(f % 30)}`;
}

/** The storyboard stage label at time t ("" once the logo is up). */
export function stageLabel(t) {
  let s = "";
  for (const [at, label] of STAGES) if (t >= at) s = label;
  return s;
}

export const HUD_CSS = `
#loading { position: fixed; inset: 0; z-index: 9999; overflow: hidden; cursor: pointer; transition: opacity 0.45s;
  background: radial-gradient(ellipse at 50% 38%, #0c1f3d 0%, #050b18 62%); font-family: Inter, system-ui, sans-serif; color: #fff; }
#loading.gone { opacity: 0; pointer-events: none; }
#loading canvas { position: absolute; inset: 0; }
#loading .cf-corner { position: absolute; width: 26px; height: 26px; border: 0 solid rgba(103,232,249,.45); }
#loading .tl { top: 22px; left: 22px; border-top-width: 2px; border-left-width: 2px; }
#loading .tr { top: 22px; right: 22px; border-top-width: 2px; border-right-width: 2px; }
#loading .bl { bottom: 22px; left: 22px; border-bottom-width: 2px; border-left-width: 2px; }
#loading .br { bottom: 22px; right: 22px; border-bottom-width: 2px; border-right-width: 2px; }
#loading .cf-tc { position: absolute; top: 30px; font: 10px/1 ui-monospace, monospace; letter-spacing: .2em;
  color: rgba(103,232,249,.55); }
#loading .cf-tc.l { left: 58px; } #loading .cf-tc.r { right: 58px; }
#loading .cf-tag { position: absolute; left: calc(50% + 120px); top: 16%; transition: opacity .3s; }
#loading .cf-tag span { display: inline-block; padding: 5px 9px; border: 1px solid rgba(103,232,249,.6);
  background: rgba(8,30,56,.75); font: 600 9px/1 Inter, system-ui, sans-serif; letter-spacing: .22em; color: #a5f3fc; }
#loading .cf-tag::before { content: ""; position: absolute; right: 100%; top: 100%; width: 70px; height: 1px;
  background: rgba(103,232,249,.6); transform-origin: right; transform: rotate(-35deg); }
#loading .cf-tag.off { opacity: 0; }
#loading .cf-logo { position: absolute; left: 0; right: 0; bottom: calc(9% + 34px); text-align: center; opacity: 0;
  transform: translateY(14px) scale(.96); }
#loading .cf-name { font-size: clamp(44px, 7vw, 78px); font-weight: 800; letter-spacing: -.04em; line-height: 1;
  text-shadow: 0 0 24px rgba(34,211,238,.35); }
#loading .cf-sub { letter-spacing: .42em; font-size: clamp(10px, 1.4vw, 13px); opacity: .85; margin-top: 10px; }
#loading .cf-row { width: min(360px, 62vw); margin: 26px auto 7px; display: flex; justify-content: space-between;
  font-size: 9px; letter-spacing: .25em; color: #67e8f9; font-variant-numeric: tabular-nums; }
#loading .cf-track { width: min(360px, 62vw); height: 5px; background: #0f2236; margin: 0 auto; border-radius: 99px;
  overflow: hidden; }
#loading .cf-bar { height: 100%; width: 0; background: linear-gradient(90deg, #6d28d9, #3b82f6, #22d3ee);
  box-shadow: 0 0 18px #06b6d4; transition: width 0.3s; }
#loading .cf-skip { font-size: 10px; letter-spacing: .3em; opacity: .45; margin-top: 12px; }`;
