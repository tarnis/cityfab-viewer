// Hotspots menu (Matthew, 2026-12-25: "some hotspots to choose from in a menu"): a city and a
// camera. Picking one reloads the page with ?tileset=…&cam=x,y,z,tx,ty,tz (metres from the frame's
// ground point: +x west, +y up, +z north). Add entries here.
const T = (city) => `../../cities/us/texas/${city}/tiles/web/tileset.json`;   // relative: works under a site sub-path (GitHub Pages)
export const HOTSPOTS = [
  { name: "Houston Heights", tileset: T("houston"), cam: [-260, 240, 320, 0, 0, 0] },
  { name: "Ship Channel — overview", tileset: T("ship_channel"), cam: [-150, 470, 350, 0, 0, 0] },
  { name: "Ship Channel — process units", tileset: T("ship_channel"), cam: [-80, 125, 160, 0, 6, 0] },
];

/** Fills <select id> with the hotspots; the current one (same tileset + cam) is selected. */
export function hotspotMenu(id, query) {
  const sel = document.getElementById(id);
  if (!sel) return;
  sel.append(new Option("Go to…", ""));
  HOTSPOTS.forEach((h, i) => sel.append(new Option(h.name, String(i))));
  const cur = HOTSPOTS.findIndex((h) => query.get("cam") === h.cam.join(",") && query.get("tileset") === h.tileset);
  if (cur >= 0) sel.value = String(cur);
  sel.addEventListener("change", () => {
    const h = HOTSPOTS[Number(sel.value)];
    if (!h) return;
    const q = new URLSearchParams(location.search);
    for (const k of ["lat", "lon", "h"]) q.delete(k);
    q.set("tileset", h.tileset);
    q.set("cam", h.cam.join(","));
    location.search = q.toString();
  });
}

/** [x, y, z, tx, ty, tz] from ?cam=, or null. */
export function camFromQuery(query) {
  const v = (query.get("cam") || "").split(",").map(Number);
  return v.length === 6 && v.every(Number.isFinite) ? v : null;
}
