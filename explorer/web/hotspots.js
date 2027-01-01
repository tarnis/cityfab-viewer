// Hotspots (Matthew, 2026-12-25: "some hotspots to choose from in a menu"; since 2026-12-31 on the splash): a city
// and where the camera stands: `view` = offset [dx, dy, dz] (m; +x west, +y up, +z north) from the middle of the
// city's 3D content (home_view.js). Picking one reloads the page with ?tileset=… (no ?cam=: the page centres
// itself). Add entries here. 2026-12-31 (Matthew): one Ship Channel entry, no Hobby; Home centres on the 3D area.
const T = (city) => `../../cities/us/texas/${city}/tiles/web/tileset.json`;   // relative: works under a site sub-path (GitHub Pages)
export const HOTSPOTS = [
  { name: "Houston Heights", tileset: T("houston"), view: [-260, 240, 320],
    preview: "./assets/preview_houston.jpg", desc: "Residential neighbourhood with trees, traffic and detail buildings" },
  { name: "Ship Channel", tileset: T("ship_channel"), view: [-150, 470, 350],
    preview: "./assets/preview_ship_channel.jpg", desc: "Industrial port with ships, trains and plant lighting" },
];
const DEFAULT_VIEW = [-260, 240, 320];
const same = (url, h) => !!url && url.endsWith(h.tileset.replace("../..", ""));

/** The camera offset for a tileset (its hotspot's `view`, else the default). */
export function viewFor(tilesetUrl) {
  return HOTSPOTS.find((h) => same(tilesetUrl, h))?.view ?? DEFAULT_VIEW;
}

/** The page's URL query without its place: no area, no camera, no building (other settings kept). */
export function withoutPlace(query) {
  const p = new URLSearchParams(query.toString());
  for (const k of ["tileset", "lat", "lon", "h", "cam", "building", "from"]) p.delete(k);
  return p;
}

/** [x, y, z, tx, ty, tz] from ?cam=, or null. */
export function camFromQuery(query) {
  const v = (query.get("cam") || "").split(",").map(Number);
  return v.length === 6 && v.every(Number.isFinite) ? v : null;
}

const HOUSE_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" style="vertical-align:-2px">' +
  '<path d="M2 8 L8 2.5 L14 8 M4 6.5 V13.5 H7 V10 H9 V13.5 H12 V6.5" fill="none" stroke="currentColor" ' +
  'stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>';

/** A home button (house icon) in the element `id`: to the city's home view (`cam`, frame metres: centred on its 3D
 *  content, home_view.js), eased over ~1 s (Matthew 2026-12-29: "a home button to take the viewer back to the
 *  default viewpoint").
 *  onHome runs first (stops following an aircraft). */
export function homeButton(id, camera, controls, ground, cam, onHome) {
  const slot = document.getElementById(id);
  if (!slot) return;
  const b = Object.assign(document.createElement("button"), { type: "button", innerHTML: HOUSE_SVG, title: "Back to the start view" });
  b.setAttribute("aria-label", "Home");
  b.append(" Home");
  slot.append(b);
  b.addEventListener("click", () => {
    onHome?.();
    const p0 = camera.position.clone(), t0 = controls.target.clone(), start = performance.now();
    const p1 = p0.clone().set(cam[0], ground + cam[1], cam[2]), t1 = t0.clone().set(cam[3], ground + cam[4], cam[5]);
    const step = (now) => {
      const k = Math.min(1, (now - start) / 1000), e = k * k * (3 - 2 * k);
      camera.position.lerpVectors(p0, p1, e);
      controls.target.lerpVectors(t0, t1, e);
      controls.update();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
