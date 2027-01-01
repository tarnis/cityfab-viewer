// The time bar (explorer/ui_layout_design.md step 2; Matthew: "the time slider also extend across the bottom of the
// whole window"): the time-of-day slider (#time, unchanged: main.js / panel_controls.js drive it) stretched over a
// canvas that shows the scene date's day — night dark, twilight graded, day light, from the sun's height every 10
// min — with hour ticks; ▶ and the speed chooser at its left, the time readout at its right. It fades to a thin
// strip after IDLE_MS without the pointer near the bottom of the window and comes back on approach. It sits just
// above the data credits (#credits), which wrap to more lines in a narrow window and must stay readable.
import { sunPosition, localStandardTime } from "../../gui/static/solar.js";

const IDLE_MS = 4000;
const NEAR_PX = 140;                 // pointer this close to the bottom edge wakes the bar
const STEP_H = 1 / 6;                // sun sampled every 10 min
const CREDIT_GAP_PX = 4;             // space between the bar and the credits under it

/** Colour for sun elevation e (degrees): night, civil twilight, golden hour, day. */
export function skyColour(e) {
  const stops = [[-12, [18, 22, 40]], [-6, [40, 46, 80]], [0, [120, 96, 90]], [6, [196, 160, 110]], [15, [150, 186, 220]]];
  if (e <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [e1, c1] = stops[i], [e0, c0] = stops[i - 1];
    if (e <= e1) { const f = (e - e0) / (e1 - e0); return c0.map((v, k) => Math.round(v + f * (c1[k] - v))); }
  }
  return stops[stops.length - 1][1];
}

export class TimeBar {
  /** bar: #timebar (holds canvas.sky and #time); lat, lon: the city (degrees). */
  constructor(bar, lat, lon) {
    Object.assign(this, { bar, lat, lon, day: new Date(), canvas: bar.querySelector("canvas.sky"), last: performance.now() });
    addEventListener("resize", () => this.draw());
    addEventListener("pointermove", (e) => { if (innerHeight - e.clientY < NEAR_PX) this.wake(); });
    bar.addEventListener("pointerdown", () => this.wake());
    setInterval(() => this.bar.classList.toggle("idle", performance.now() - this.last > IDLE_MS && !bar.matches(":hover")), 500);
    const credits = document.getElementById("credits");
    if (credits) new ResizeObserver(() => this.clear(credits)).observe(credits);
  }

  /** Keep the bar above the credits: their top edge + a gap (they are bottom-anchored). */
  clear(credits) {
    const above = innerHeight - credits.getBoundingClientRect().top;
    this.bar.style.bottom = `${Math.ceil(above + CREDIT_GAP_PX)}px`;
  }

  wake() { this.last = performance.now(); this.bar.classList.remove("idle"); }

  setDay(day) { this.day = day; this.draw(); }

  draw() {
    const c = this.canvas, w = Math.max(1, c.clientWidth), h = Math.max(1, c.clientHeight);
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    for (let t = 0; t < 24; t += STEP_H) {
      const e = sunPosition(localStandardTime(t + STEP_H / 2, this.lon, this.day), this.lat, this.lon).elevation;
      g.fillStyle = `rgb(${skyColour(e).join(",")})`;
      g.fillRect(Math.floor((t / 24) * w), 0, Math.ceil((STEP_H / 24) * w) + 1, h);
    }
    g.fillStyle = "rgba(255,255,255,0.55)";
    g.font = "10px system-ui, sans-serif";
    g.textBaseline = "top";
    for (let hr = 0; hr <= 24; hr++) {
      const x = Math.round((hr / 24) * (w - 1));
      g.fillRect(x, hr % 3 ? h - 5 : h - 9, 1, hr % 3 ? 5 : 9);
      if (hr % 3 === 0 && hr < 24) g.fillText(String(hr).padStart(2, "0"), x + 3, 2);
    }
  }
}

/** Smoke test (selftest.html): colours run dark → light with the sun; a Houston winter day draws without error. */
export function selfTest() {
  const night = skyColour(-30), dusk = skyColour(-3), day = skyColour(40);
  if (!(night[2] < day[2] && dusk[0] > night[0] && day[1] > dusk[1])) throw new Error("time_bar colours");
  const bar = document.createElement("div");
  bar.innerHTML = '<canvas class="sky" style="width:240px;height:20px"></canvas>';
  document.body.appendChild(bar);
  const tb = new TimeBar(bar, 29.78, -95.4);
  tb.setDay(new Date(Date.UTC(2026, 11, 22)));
  bar.remove();
  return "OK time_bar";
}
