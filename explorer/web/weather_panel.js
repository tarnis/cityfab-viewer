// Panel wiring for clouds + weather (explorer/clouds_design.md C3): Clouds = Live weather (today's
// hourly cloud cover for the city, weather.js) | Manual (one coverage slider for all layers) | Off;
// Cloud quality low / medium / high; the cloud pattern drifts with the time slider. Thick low / mid
// cloud dims the moon evenly — and the sun too when cloud shadows (C4) are switched off.
// URL: ?clouds=live|manual|off&cover=0..1&cq=low|medium|high
import { todaysWeather, WEATHER_CREDIT } from "./weather.js";

const SUN_SHADE = 0.75;   // share of the sun a full low + mid deck takes away

export function weatherPanel(view, lat, lon, query) {
  const mode = document.getElementById("clouds"), cover = document.getElementById("cover");
  const quality = document.getElementById("cq"), out = document.getElementById("cover-v");
  if (!mode || !view.clouds) return { onTime() {} };
  mode.value = query.get("clouds") ?? "live";
  cover.value = query.get("cover") ?? 0.4;
  quality.value = query.get("cq") ?? "medium";
  let weather = null, hours = 12;

  const apply = () => {
    const c = view.clouds;
    let w = { low: 0, mid: 0, high: 0 }, wind = { kmh: 15, fromDeg: 180 };
    if (mode.value === "manual") { const x = Number(cover.value); w = { low: x, mid: x * 0.6, high: x * 0.4 }; }
    else if (mode.value === "live" && weather) { const h = weather.at(hours); w = h; wind = { kmh: h.windKmh, fromDeg: h.windFromDeg }; }
    c.setWeather(w, wind);
    c.setTime(hours);
    view.setSunShade(1 - SUN_SHADE * Math.min(1, Math.max(w.low, w.mid)));
    out.textContent = mode.value === "live"
      ? (weather ? `low ${Math.round(w.low * 100)} · mid ${Math.round(w.mid * 100)} · high ${Math.round(w.high * 100)} %` : "no data")
      : mode.value === "manual" ? `${Math.round(cover.value * 100)} %` : "";
    cover.disabled = mode.value !== "manual";
  };
  mode.addEventListener("change", () => { view.setClouds(mode.value !== "off"); apply(); });
  cover.addEventListener("input", apply);
  quality.addEventListener("change", () => view.clouds.setQuality(quality.value));
  view.clouds.setQuality(quality.value);
  view.setClouds(mode.value !== "off");
  todaysWeather(lat, lon, Math.round(lon / 15)).then((w) => {
    weather = w;
    if (w) document.getElementById("weather-credit").textContent = ` · ${WEATHER_CREDIT}`;
    apply();
  });
  apply();
  return { onTime(h) { hours = h; apply(); } };
}
