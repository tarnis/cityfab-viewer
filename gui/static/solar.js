// Sun position for a moment and place: NOAA's solar calculator equations
// (accurate to well under a degree between 1950 and 2050, ignoring refraction).
// Pure math, no Cesium: run `node solar.js` for the smoke test.

const RAD = Math.PI / 180;

/** {azimuth, elevation} in degrees: azimuth is the compass bearing TO the sun
 *  (0 = north, 90 = east), elevation above the horizon (negative = below). */
export function sunPosition(date, latDeg, lonDeg) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;                                   // Julian centuries since J2000
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;    // mean longitude
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);             // mean anomaly
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c = Math.sin(m * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
          + Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * t) + Math.sin(3 * m * RAD) * 0.000289;
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * RAD);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos((125.04 - 1934.136 * t) * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan(eps * RAD / 2) ** 2;
  const eqTime = 4 / RAD * (y * Math.sin(2 * l0 * RAD) - 2 * e * Math.sin(m * RAD)
    + 4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD)
    - 0.5 * y * y * Math.sin(4 * l0 * RAD) - 1.25 * e * e * Math.sin(2 * m * RAD));   // minutes
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolar = (((utcMin + eqTime + 4 * lonDeg) % 1440) + 1440) % 1440;
  const ha = (trueSolar / 4 - 180) * RAD;                              // hour angle
  const lat = latDeg * RAD;
  const cosZen = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(Math.min(Math.max(cosZen, -1), 1));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
  return { azimuth: ((az / RAD + 180) % 360 + 360) % 360, elevation: 90 - zen / RAD };
}

/** Today's date at `hours` (0–24) of local standard time, UTC offset = round(lon / 15). */
export function localStandardTime(hours, lonDeg, day = new Date()) {
  const d = new Date(day);
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() + (hours - Math.round(lonDeg / 15)) * 3600000);
}

if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("solar.js")) {
  // Houston, 2026-06-21 12:00 CST (18:00 UTC): sun high in the south-east, ~82° (solar noon is 12:22 CST).
  const s = sunPosition(new Date(Date.UTC(2026, 5, 21, 18)), 29.78, -95.4);
  console.assert(s.elevation > 80 && s.elevation < 85, s);
  // Houston, 2026-12-22 15:00 CST: south-west, ~25° up.
  const w = sunPosition(localStandardTime(15, -95.4, new Date(Date.UTC(2026, 11, 22))), 29.78, -95.4);
  console.assert(w.azimuth > 210 && w.azimuth < 235 && w.elevation > 18 && w.elevation < 30, w);
  const n = sunPosition(localStandardTime(0, -95.4, new Date(Date.UTC(2026, 11, 22))), 29.78, -95.4);
  console.assert(n.elevation < -60, n);
  console.log("solar OK", s, w, n);
}
