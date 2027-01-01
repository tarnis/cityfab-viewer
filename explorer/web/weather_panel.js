// Panel wiring for clouds + weather (explorer/clouds_design.md C3): Clouds = Live weather (the default: the scene
// date's hourly cloud cover for the city, weather.js; setDay(day, today) when the date changes) | Manual (one
// coverage slider for all layers) | Off. Manual is an override: moving the cover slider switches to it, picking a
// date switches back to Live (the date is in charge; ▶ past midnight keeps Manual);
// Cloud quality low / medium / high; the cloud pattern drifts with the time slider. Thick low / mid
// cloud dims the moon evenly — and the sun too when cloud shadows (C4) are switched off.
// onWeather({cover, wind10Kmh, wind10FromDeg} | null) gets the same hour's surface weather (the water, W2;
// null = no live data: its calm default).
// URL: ?clouds=live|manual|off&cover=0..1&cq=low|medium|high
import { weatherFor, WEATHER_CREDIT } from "./weather.js";

const SUN_SHADE = 0.75;   // share of the sun a full low + mid deck takes away

export function weatherPanel(view, lat, lon, query, onWeather = () => {}) {
  const mode = document.getElementById("clouds"), cover = document.getElementById("cover");
  const quality = document.getElementById("cq"), out = document.getElementById("cover-v");
  if (!mode || !view.clouds) return { onTime() { onWeather(null); }, setDay() {} };
  mode.value = query.get("clouds") ?? "live";
  cover.value = query.get("cover") ?? 0.4;
  quality.value = query.get("cq") ?? "medium";
  let weather = null, hours = 12, asked = 0, note = "no data";

  const apply = () => {
    const c = view.clouds;
    let w = { low: 0, mid: 0, high: 0 }, wind = { kmh: 15, fromDeg: 180 }, surface = null;
    if (mode.value === "manual") { const x = Number(cover.value); w = { low: x, mid: x * 0.6, high: x * 0.4 }; }
    else if (mode.value === "live" && weather) {
      const h = weather.at(hours); w = h; wind = { kmh: h.windKmh, fromDeg: h.windFromDeg };
      surface = { wind10Kmh: h.wind10Kmh, wind10FromDeg: h.wind10FromDeg };
    }
    c.setWeather(w, wind);
    c.setTime(hours);
    view.setSunShade(1 - SUN_SHADE * Math.min(1, Math.max(w.low, w.mid)));
    onWeather(mode.value === "off" ? null : { ...surface, cover: Math.min(1, Math.max(w.low, w.mid)) });
    out.textContent = mode.value === "live"
      ? (weather ? `low ${Math.round(w.low * 100)} · mid ${Math.round(w.mid * 100)} · high ${Math.round(w.high * 100)} %` : note)
      : mode.value === "manual" ? `${Math.round(cover.value * 100)} %` : "";
    cover.disabled = mode.value === "off";
  };
  mode.addEventListener("change", () => { view.setClouds(mode.value !== "off"); apply(); });
  cover.addEventListener("input", () => {             // the slider overrides the day's weather
    if (mode.value === "live") mode.value = "manual";
    apply();
  });
  quality.addEventListener("change", () => view.clouds.setQuality(quality.value));
  view.clouds.setQuality(quality.value);
  view.setClouds(mode.value !== "off");
  let first = true;
  const setDay = (day, today, picked = true) => {     // a newer request wins; replies to older ones are dropped
    const n = ++asked;
    if (picked && !first && mode.value === "manual") mode.value = "live";   // a picked date brings its weather back
    first = false;
    weather = null;
    note = "loading…";
    apply();
    weatherFor(lat, lon, Math.round(lon / 15), day, today).then((w) => {
      if (n !== asked) return;
      weather = w;
      note = (day - today) / 864e5 > 14 ? "no forecast that far ahead" : "no data";
      if (w) document.getElementById("weather-credit").textContent = ` · ${WEATHER_CREDIT}`;
      apply();
    });
  };
  apply();
  return { onTime(h) { hours = h; apply(); }, setDay };
}
