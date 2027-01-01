// Chooser mode: runs when the URL names no place (?tileset=, ?cam=, ?building=). Shows an area-picker overlay
// immediately (no terrain loading first). The globe loads in the background. Returns a
// Promise that never resolves — the page reloads when the user picks an area.
import { createView } from "./render_setup.js";
import { globeTiles } from "./city_tiles.js";
import { HOTSPOTS, withoutPlace } from "./hotspots.js";

const DEFAULT_GLOBE = "../../assets/globe/tileset.json";
const LAT = 29.78, LON = -95.40, GROUND = -28.5;

const CSS = `
#cf-chooser { position:fixed; inset:0; z-index:9999; display:flex; flex-direction:column;
  align-items:center; justify-content:safe center; gap:28px; overflow-y:auto; padding:20px; box-sizing:border-box;
  background: radial-gradient(ellipse at 50% 35%, #0c1f3d 0%, #050b18 65%);
  font-family: Inter, system-ui, sans-serif; }
#cf-chooser .cf-badge { text-align:center; margin-bottom:4px; }
#cf-chooser .cf-badge .cf-name { font-size:clamp(22px,4vw,36px); font-weight:800; letter-spacing:-.04em;
  line-height:1; color:#fff; text-shadow:0 0 18px rgba(34,211,238,.35); }
#cf-chooser .cf-badge .cf-sub  { font-size:clamp(8px,1vw,10px); letter-spacing:.42em; opacity:.75;
  margin-top:6px; color:#fff; }
#cf-chooser p  { margin:0; font:14px system-ui,sans-serif; color:#9ab; letter-spacing:0.06em;
  text-transform:uppercase; }
#cf-chooser .cards { display:flex; gap:20px; flex-wrap:wrap; justify-content:center; }
#cf-chooser .card { display:flex; flex-direction:column; justify-content:flex-start; position:relative; width:min(360px, 88vw); padding:0; text-align:left; flex-shrink:0; border-radius:10px; overflow:hidden;
  border:2px solid #2a3a55; background:#0a1525; cursor:pointer;
  transition: border-color 0.18s, transform 0.18s, box-shadow 0.18s; }
#cf-chooser .card:hover, #cf-chooser .card:focus-visible { border-color:#5b9cf6; transform:translateY(-4px);
  box-shadow: 0 12px 36px rgba(0,80,200,0.35); }
#cf-chooser .card img { display:block; flex-shrink:0; width:100%; height:202px; object-fit:cover;
  transition: filter 0.18s; }
#cf-chooser .card:hover img { filter: brightness(1.12) saturate(1.1); }
#cf-chooser .card .label { padding:14px 16px 16px; }
#cf-chooser .card .label strong { display:block; font:600 15px system-ui,sans-serif; color:#dde; margin-bottom:5px; }
#cf-chooser .card .label span { font:13px system-ui,sans-serif; color:#89a; line-height:1.4; }
`;

function buildChooser(q) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const el = document.createElement("div");
  el.id = "cf-chooser";
  el.innerHTML = `
    <div class="cf-badge"><div class="cf-name">cityfab</div><div class="cf-sub">3D CITY GENERATOR</div></div>
    <p>Pick an area to explore</p>
    <div class="cards"></div>`;
  const cards = el.querySelector(".cards");

  HOTSPOTS.forEach((h) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.innerHTML = `
      <img src="${h.preview}" alt="${h.name}" loading="eager">
      <div class="label">
        <strong>${h.name}</strong>
        <span>${h.desc}</span>
      </div>`;
    card.addEventListener("click", () => {
      const p = withoutPlace(q);
      p.set("tileset", h.tileset);
      location.search = p.toString();
    });
    cards.appendChild(card);
  });

  document.body.appendChild(el);
  document.body.classList.remove("booting");   // don't hide the chooser behind the booting backdrop
}

export async function runChooser(q) {
  buildChooser(q);

  // Globe loads in the background for a nicer transition once the user picks.
  const view = createView(document.body);
  view.renderer.domElement.style.cssText = "position:fixed;inset:0;z-index:0";
  const { renderer, scene, camera, controls, composer } = view;
  camera.position.set(-260, GROUND + 2000, 320);
  controls.target.set(0, GROUND, 0);
  controls.update();
  view.setSun(180, 55);

  let globeUrl = DEFAULT_GLOBE;
  try { const c = (await import("./config.js")).CONFIG; if (c?.globeUrl) globeUrl = c.globeUrl; } catch {}
  const globe = globeTiles(globeUrl, LAT, LON, renderer, camera, []);
  scene.add(globe.group);

  renderer.setAnimationLoop(() => {
    controls.update();
    view.fitClipping();
    camera.updateMatrixWorld();
    globe.update();
    composer.render();
  });

  return new Promise(() => {});   // never resolves; page reloads on pick
}
