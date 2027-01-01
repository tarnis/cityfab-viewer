// Panel controls for the three.js test page: sliders with a % readout (URL parameter
// of the same id overrides the start value) and the ▶ clock that runs the time-of-day
// slider at the speed picked beside it (#speed: clock seconds per real second; 1 = real
// time … 60 (the cap); URL ?speed=). The clock starts running at 1× (cars, ships live; ?play=0 = paused).

/** Range input `id` → set(value) on every change; shows the value as a percentage. */
export function percentSlider(id, initial, set, query) {
  const el = document.getElementById(id), out = document.getElementById(`${id}-v`);
  el.value = query.get(id) ?? initial;
  const apply = () => { set(Number(el.value)); if (out) out.textContent = `${Math.round(el.value * 100)} %`; };
  el.addEventListener("input", apply);
  apply();
}

/** ▶ / ❚❚ button: advances the time slider in real time and calls onTime(hours). Returns {running(), rate()}. */
export function playClock(buttonId, slider, onTime, query = new URLSearchParams(), onMidnight = null) {
  const btn = document.getElementById(buttonId), speed = document.getElementById("speed");
  const MAX_RATE = 60;                            // clock capped at 60× (Matthew 2026-12-30; cars exact up to 60×)
  if (speed) speed.value = String(Math.min(Number(query.get("speed") ?? 1) || 1, MAX_RATE));
  if (speed && !speed.value) speed.value = "60";  // a ?speed= between the choices → the cap
  const rate = () => Math.min(Number(speed?.value ?? 1), MAX_RATE);  // clock s per real s
  let running = false, last = 0, hours = 0;      // own clock: the slider snaps to its 15-min step,
  const step = (now) => {                         // which ate every per-frame advance (Matthew: the sun jittered)
    if (!running) return;
    hours += (now - last) / 1000 * rate() / 3600;
    if (hours >= 24) { hours %= 24; onMidnight?.(); }   // past midnight: the next day (TD2)
    last = now;
    slider.value = hours;                         // display only
    onTime(hours);
    requestAnimationFrame(step);
  };
  const toggle = () => {
    running = !running;
    btn.textContent = running ? "❚❚" : "▶";
    if (running) { hours = Number(slider.value); last = performance.now(); requestAnimationFrame(step); }
  };
  btn.addEventListener("click", toggle);
  slider.addEventListener("input", () => { hours = Number(slider.value); last = performance.now(); });
  if (query.get("play") !== "0") toggle();
  return { running: () => running, rate };
}
