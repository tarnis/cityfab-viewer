// Panel controls for the three.js test page: sliders with a % readout (URL parameter
// of the same id overrides the start value) and the ▶ clock that runs the time-of-day
// slider through 24 h in RUN_S seconds.
const RUN_S = 30;

/** Range input `id` → set(value) on every change; shows the value as a percentage. */
export function percentSlider(id, initial, set, query) {
  const el = document.getElementById(id), out = document.getElementById(`${id}-v`);
  el.value = query.get(id) ?? initial;
  const apply = () => { set(Number(el.value)); if (out) out.textContent = `${Math.round(el.value * 100)} %`; };
  el.addEventListener("input", apply);
  apply();
}

/** ▶ / ❚❚ button: advances the time slider in real time and calls onTime(hours). */
export function playClock(buttonId, slider, onTime) {
  const btn = document.getElementById(buttonId);
  let running = false, last = 0, hours = 0;      // own clock: the slider snaps to its 15-min step,
  const step = (now) => {                         // which ate every per-frame advance (Matthew: the sun jittered)
    if (!running) return;
    hours = (hours + (now - last) / 1000 * 24 / RUN_S) % 24;
    last = now;
    slider.value = hours;                         // display only
    onTime(hours);
    requestAnimationFrame(step);
  };
  btn.addEventListener("click", () => {
    running = !running;
    btn.textContent = running ? "❚❚" : "▶";
    if (running) { hours = Number(slider.value); last = performance.now(); requestAnimationFrame(step); }
  });
  slider.addEventListener("input", () => { hours = Number(slider.value); last = performance.now(); });
}
