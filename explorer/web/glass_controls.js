// The controls of the window check pages (window_test.html, window_block_test.html): shared glass on / off, evening,
// how see-through the glass is and how much it reflects (100 % = the first design; Explorer uses GLASS_SEE). Start values from the address:
// ?glass=0 &hour=19 &see=0.6 &mirror=0.8. onChange({ glass, night, see, mirror }) runs at each change and once at start.
import { GLASS_SEE } from "./tile_shaders.js";

const CSS = `#glassbar{position:fixed;left:10px;top:10px;background:#000a;color:#fff;font:14px sans-serif;padding:8px 12px;border-radius:4px}
#glassbar label{margin-right:14px;white-space:nowrap}#glassbar input[type=range]{width:130px;vertical-align:middle}#glassbar b{display:inline-block;width:44px;font-weight:400}`;

export function glassControls(q, onChange) {
  const el = document.createElement("div"); el.id = "glassbar";
  el.innerHTML = `<style>${CSS}</style><label><input type="checkbox" name="glass"> new windows</label>
    <label><input type="checkbox" name="night"> evening</label>
    <label>See-through <input type="range" name="see" min="0" max="2" step="0.05"> <b></b></label>
    <label>Reflection <input type="range" name="mirror" min="0" max="2" step="0.05"> <b></b></label>`;
  document.body.appendChild(el);
  const f = Object.fromEntries([...el.querySelectorAll("input")].map((i) => [i.name, i]));
  f.glass.checked = q.get("glass") !== "0"; f.night.checked = +(q.get("hour") ?? 14) > 18;
  f.see.value = q.get("see") ?? GLASS_SEE; f.mirror.value = q.get("mirror") ?? 1;
  const apply = () => {
    for (const i of [f.see, f.mirror]) i.parentNode.querySelector("b").textContent = `${Math.round(100 * i.value)} %`;
    onChange({ glass: f.glass.checked, night: f.night.checked, see: +f.see.value, mirror: +f.mirror.value });
  };
  el.addEventListener("input", apply);
  return apply;
}
