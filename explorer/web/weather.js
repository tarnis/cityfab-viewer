// Real weather for the clouds (explorer/clouds_design.md C3): today's hourly cloud cover by height
// (low / mid / high, %) and the 850 hPa wind (~1.5 km, the low clouds' level) for the city, from
// Open-Meteo (free, no key; data CC BY 4.0 — credited on the page). Times are local standard time,
// as the time slider. The request carries only the city's rounded position.
const API = "https://api.open-meteo.com/v1/forecast";
export const WEATHER_CREDIT = "Weather: Open-Meteo.com (CC BY 4.0)";

/** {at(hours) → {low, mid, high (0–1), windKmh, windFromDeg}} for today at lat / lon, or null. */
export async function todaysWeather(lat, lon, utcOffsetH) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(2), longitude: lon.toFixed(2), forecast_days: "2",
    hourly: "cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_850hPa,wind_direction_850hPa",
    timezone: "GMT", past_days: "1",
  });
  try {
    const r = await fetch(`${API}?${q}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const h = (await r.json()).hourly;
    const t0 = Date.parse(`${h.time[0]}Z`);
    const today = new Date();                        // the date solar.js uses (UTC date)
    const midnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) - utcOffsetH * 3600e3;
    return {
      at(hours) {                                    // local standard time → linear between hourly values
        const f = (midnight + hours * 3600e3 - t0) / 3600e3;
        const i = Math.max(0, Math.min(h.time.length - 2, Math.floor(f))), w = Math.min(Math.max(f - i, 0), 1);
        const v = (k) => (h[k][i] ?? 0) * (1 - w) + (h[k][i + 1] ?? 0) * w;
        return { low: v("cloud_cover_low") / 100, mid: v("cloud_cover_mid") / 100, high: v("cloud_cover_high") / 100,
                 windKmh: v("wind_speed_850hPa"), windFromDeg: h.wind_direction_850hPa[i] ?? 0 };
      },
    };
  } catch (e) {
    console.warn("weather unavailable:", e);
    return null;
  }
}
