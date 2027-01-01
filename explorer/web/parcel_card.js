// County record card (parcels/hcad_design.md P2): click a building → its public appraisal-district
// record from parcels.json (step 5 writes it beside tileset.json, keyed by the building tile's id).
// Inside the Scene panel since 2026-12-30 (ui_layout_design.md; opens the panel if folded), × closes it. A city without parcels.json shows nothing. In the GUI the inspector
// shows the same record, so the card stays off there.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const usd = (v) => `$${Math.round(v).toLocaleString("en-US")}`;
const FT2_M2 = 0.09290304;

function rows(r) {
  const built = r.year_built ? `${r.year_built}${r.year_built_last ? `–${r.year_built_last}` : ""}${r.year_remodeled ? ` (remodelled ${r.year_remodeled})` : ""}` : null;
  const area = r.heated_area_ft2 ? `${r.heated_area_ft2.toLocaleString("en-US")} ft² (${Math.round(r.heated_area_ft2 * FT2_M2)} m²)` : null;
  const rooms = [r.bedrooms && `${r.bedrooms} bed`, r.full_baths && `${r.full_baths + 0.5 * (r.half_baths || 0)} bath`].filter(Boolean).join(" · ");
  return [
    ["Use", [r.land_use, r.building_type].filter(Boolean).join(" · ")],
    ["Units", r.units > 1 ? `${r.units} accounts (condo / townhome units)` : null],
    ["Built", built], ["Heated area", area], ["Storeys", r.storeys],
    ["Exterior wall", r.exterior_wall], ["Foundation", r.foundation],
    ["Quality / condition", [r.quality, r.condition].filter(Boolean).join(" / ")],
    ["Rooms", rooms],
    ["Land / building", r.land_value || r.building_value ? `${usd(r.land_value || 0)} / ${usd(r.building_value || 0)}` : null],
    ["Appraised", r.total_appraised_value ? usd(r.total_appraised_value) : null],
  ].filter(([, v]) => v !== null && v !== undefined && v !== "");
}

export class ParcelCard {
  /** box: #parcel; base: the tileset folder URL; enabled: false inside the GUI. */
  constructor(box, base, enabled = true) {
    this.box = box;
    this.doc = null;
    if (!enabled) return;
    fetch(`${base}parcels.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => { this.doc = d; });
    box.addEventListener("click", (e) => { if (e.target.closest(".close")) this.hide(); });
  }

  show(bid) {
    const r = this.doc?.buildings?.[bid];
    if (!r) { this.hide(); return; }
    const d = this.doc;
    this.box.innerHTML = `<button class="close" title="Close">×</button>
      <h2>${esc(r.site_address || bid)}</h2>
      <table>${rows(r).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>
      <div class="src">${esc(d.source)}, ${esc(r.tax_year ?? d.tax_year)} values — ${esc(d.caveat)}.
        Account ${esc(r.hcad_account)} · <a href="https://search.hcad.org/" target="_blank" rel="noopener">HCAD property search</a></div>`;
    this.box.hidden = false;
    const panel = this.box.closest("#data");
    if (panel?.classList.contains("folded")) panel.querySelector(":scope > h2")?.click();
    this.box.scrollIntoView({ block: "nearest" });
  }

  hide() { this.box.hidden = true; }
}
