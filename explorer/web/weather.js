// Real weather for the clouds (explorer/clouds_design.md C3) on the scene date (scene_date.js): hourly cloud
// cover by height (low / mid / high, %), the 850 hPa wind (~1.5 km, the low clouds' level) and the 10 m wind
// (the water's waves, W2) for the city, from Open-Meteo (free, no key; data CC BY 4.0 — credited on the page).
// Which service answers depends on the date: the forecast (yesterday … 14 days ahead), the historical forecast
// archive (2021-03-23 on, same fields), the reanalysis archive before that (no 850 hPa wind: the 10 m wind
// stands in). Further ahead than the forecast reaches: no data. Times are local standard time, as the time
// slider. The request carries only the city's rounded position and the date.
export const WEATHER_CREDIT = "Weather: Open-Meteo.com (CC BY 4.0)";
const FIELDS = "cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_850hPa,wind_direction_850hPa,wind_speed_10m,wind_direction_10m";
const HISTORICAL_FROM = Date.UTC(2021, 2, 23);
const DAY = 864e5;

/** The service for `day` (00:00 UTC Date) seen from `today`: URL base, or null when it's beyond the forecast. */
export function serviceFor(day, today) {
  const ahead = (day - today) / DAY;
  if (ahead > 14) return null;                        // the forecast covers 16 days from today; keep a day spare
  if (ahead >= -1) return "https://api.open-meteo.com/v1/forecast";
  if (day >= HISTORICAL_FROM) return "https://historical-forecast-api.open-meteo.com/v1/forecast";
  return "https://archive-api.open-meteo.com/v1/archive";
}

/** {at(hours) → {low, mid, high (0–1), windKmh, windFromDeg, wind10Kmh, wind10FromDeg}} for `day` at lat / lon, or null. */
export async function weatherFor(lat, lon, utcOffsetH, day, today) {
  const api = serviceFor(day, today);
  if (!api) return null;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const q = new URLSearchParams({ latitude: lat.toFixed(2), longitude: lon.toFixed(2), hourly: FIELDS, timezone: "GMT",
                                  start_date: iso(+day - DAY), end_date: iso(+day + DAY) });   // local hours span two UTC days
  try {
    const r = await fetch(`${api}?${q}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const h = (await r.json()).hourly;
    const t0 = Date.parse(`${h.time[0]}Z`);
    const midnight = +day - utcOffsetH * 3600e3;       // 00:00 local standard time on the scene date
    return {
      at(hours) {                                    // local standard time → linear between hourly values
        const f = (midnight + hours * 3600e3 - t0) / 3600e3;
        const i = Math.max(0, Math.min(h.time.length - 2, Math.floor(f))), w = Math.min(Math.max(f - i, 0), 1);
        const v = (k) => (h[k]?.[i] ?? 0) * (1 - w) + (h[k]?.[i + 1] ?? 0) * w;
        const has850 = h.wind_speed_850hPa?.[i] != null;
        return { low: v("cloud_cover_low") / 100, mid: v("cloud_cover_mid") / 100, high: v("cloud_cover_high") / 100,
                 windKmh: has850 ? v("wind_speed_850hPa") : v("wind_speed_10m"),
                 windFromDeg: (has850 ? h.wind_direction_850hPa[i] : h.wind_direction_10m?.[i]) ?? 0,
                 wind10Kmh: v("wind_speed_10m"), wind10FromDeg: h.wind_direction_10m?.[i] ?? 0 };
      },
    };
  } catch (e) {
    console.warn("weather unavailable:", e);
    return null;
  }
}

export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`weather: ${m}`); };
  const today = Date.UTC(2026, 11, 27), d = (y, m, dd) => new Date(Date.UTC(y, m - 1, dd));
  ok(serviceFor(d(2026, 12, 27), today).includes("api.open-meteo.com"), "today → forecast");
  ok(serviceFor(d(2027, 1, 8), today).includes("api.open-meteo.com"), "12 days ahead → forecast");
  ok(serviceFor(d(2027, 2, 1), today) === null, "beyond the forecast → none");
  ok(serviceFor(d(2024, 6, 12), today).includes("historical-forecast"), "2024 → historical forecast");
  ok(serviceFor(d(2019, 6, 12), today).includes("archive-api"), "2019 → archive");
  return "OK weather";
}
