// The Traffic box (explorer/data_panel_design.md; Matthew: "a separate box for traffic… where the data is
// from and its date along with some sort of statistics", then "I just need the traffic data sources and
// info maybe about it. Time/day?"): top right, collapsible (remembered per browser). Traffic on / off +
// density, the hour the traffic stands for and its kind of day (1i's measured day shapes, scene date + time slider), its
// share of the day, live numbers, and the traffic rows of sources.json (step 5 writes it beside
// tileset.json; groups "traffic", "ships" and "rail"). Ships (W5): the AIS day playing and what is on the water now.
// Trains (IM4): the scene date's modelled runs, what is running now, road crossings closed.
// Layout 2026-12-30 (explorer/ui_layout_design.md; Matthew: "too much going on… just an info button that shows the
// Data portion"): the box is the Scene panel — date, Cars / Ships / Trains with short live counts, ⓘ for the rest
// (density, the long lines, sources), the building card at its foot.
import { trafficStats } from "./traffic/traffic_stats.js";
import { fold } from "./panel_fold.js";

const KEY = "cityfab.dataOpen.v4";   // v4: the Scene panel, folded by default (Matthew 2026-12-30: "menus closed")
const INFO_KEY = "cityfab.infoOpen.v1";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (v) => (typeof v === "number" ? v.toLocaleString("en-US") : esc(v));
const hhmm = (h) => { const m = Math.floor(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

function sourceRows(layers) {
  return layers.map((l) => `<tr><th>${esc(l.layer)}</th><td>${esc(l.source)}<div class="d">${esc(l.date)}</div>
    <div class="s">${l.stats.map(([k, v]) => `${esc(k)} ${num(v)}`).join(" · ")}</div></td></tr>`).join("");
}

const KIND_PLURAL = { towboat: "towboats", tug: "tugs", tanker: "tankers", gas_carrier: "gas carriers", cargo: "cargo ships", ferry: "ferries",
  pilot: "pilot boats", patrol: "patrol boats", dredger: "dredgers", fishing: "fishing boats", recreational: "pleasure boats", workboat: "workboats" };

function shipsLine(ships) {
  if (!ships.day) return "no ship data for this city";
  if (!ships.on) return "off";
  const s = ships.stats(), kinds = Object.entries(s.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${n === 1 ? k.replace("_", " ") : KIND_PLURAL[k] ?? k}`);
  return `AIS recorded ${s.date}${s.date === ships.wantDay?.toISOString().slice(0, 10) ? "" : " (the cached day nearest the scene date)"} · ${s.total} vessels that day · now ${s.onWater} on the water, `
    + `${s.moving} moving${kinds.length ? ` (${kinds.join(", ")})` : ""}`;
}

function trainsLine(rail) {
  if (!rail?.rail) return "no rail data for this city";
  if (!rail.on) return "off";
  const s = rail.stats();
  return `${s.trains - s.switchingRuns} trains + ${s.switchingRuns} switching moves on ${s.date} (modelled from FRA's average trains a day`
    + ` per line) · now ${s.running} running${s.standing ? `, ${s.standing} standing` : ""}${s.switching ? `, ${s.switching} switching` : ""}`
    + (s.crossings ? ` · ${s.crossingsDown} of ${s.crossings} road crossings closed` : "");
}

/** box: #data; base: the tileset folder URL; traffic: TrafficLayer; ships: ShipsLayer; rail: RailLayer.
 *  Returns update() (~once a second). */
export function dataPanel(box, base, traffic, ships, rail, air = null) {
  const head = box.querySelector("h2"), body = box.querySelector(".body"), info = box.querySelector("#info-body");
  const infoBtn = box.querySelector("#info"), n = (id) => box.querySelector(`#${id}-n`);
  const trainLive = box.querySelector("#trains-stats"), shipLive = box.querySelector("#ships-stats"), live = box.querySelector("#traffic-stats"), when = box.querySelector("#traffic-time"), table = box.querySelector("#sources");
  fold(box, head, body, KEY, false);
  const setInfo = (open) => { info.hidden = !open; infoBtn.setAttribute("aria-pressed", String(open)); infoBtn.textContent = open ? "Info ▾" : "Info ▸"; localStorage.setItem(INFO_KEY, open ? "1" : "0"); };
  setInfo(localStorage.getItem(INFO_KEY) === "1");
  infoBtn.addEventListener("click", () => setInfo(info.hidden));

  fetch(`${base}sources.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((doc) => {
    const rows = (doc?.layers ?? []).filter((l) => ["traffic", "ships", "rail", "air"].includes(l.group));
    table.innerHTML = rows.length ? sourceRows(rows) : `<tr><td>No traffic sources for this city (step 5 writes them).</td></tr>`;
    if (doc?.built) box.querySelector("#sources-built").textContent = `built ${doc.built}`;
  });

  return function update() {
    if (body.hidden) return;
    const sh = ships.day && ships.on ? ships.stats() : null, rl = rail?.rail && rail.on ? rail.stats() : null;
    n("ships").textContent = !ships.day ? "none here" : sh ? `${sh.moving} moving` : "";
    n("trains").textContent = !rail?.rail ? "none here" : rl ? `${rl.running} running` : "";
    const ar = air && !air.absent && air.draw ? air.stats() : null;
    n("air").textContent = !air || air.absent ? "none here" : !air.draw ? "…" : air.on ? `${ar.aloft} aloft` : "";
    n("traffic").textContent = traffic.absent ? "none here" : !traffic.sim ? "…" : traffic.on ? `${trafficStats(traffic.sim).total}` : "";
    if (info.hidden) return;
    shipLive.textContent = `Ships: ${shipsLine(ships)}`;
    trainLive.textContent = `Trains: ${trainsLine(rail)}`;
    box.querySelector("#air-stats").textContent = !ar ? "Air: no flights for this city" : `Air: ${ar.total} airline flights at Hobby on ${ar.date}`
      + ` (US DOT on-time data; paths modelled) · now ${ar.aloft} aloft, ${ar.ground} on the runway`;
    const sim = traffic.sim;
    if (!sim) { when.textContent = ""; live.textContent = "no traffic data for this city"; return; }
    const share = sim.share() * 100, d = sim.day, f = sim.dayFactor();
    const kind = !sim.net.profiles ? "a weekday (one profile for every day)" : d?.name ? `${d.name} (${d.kind === "eve" ? "Saturday's" : "holiday"} profile)`
      : `a ${d?.kind === "weekday" ? "weekday (Mon–Thu)" : d?.kind}`;
    when.textContent = `${hhmm(sim.hour)} on ${kind} · this hour carries ${share.toFixed(1)} % of the day's traffic · the day `
      + `${f >= 1 ? "+" : "−"}${Math.abs(Math.round((f - 1) * 100))} % vs an average day${d?.school ? " · school day" : ""}`
      + (sim.net.profileSource ? ` · ${sim.net.profileSource}` : "");
    const s = trafficStats(traffic.on ? sim : null), k = s.kinds;
    live.textContent = !traffic.on ? "Cars: off"
      : `Cars: ${s.total} vehicles (${k.cars} cars, ${k.trucks} trucks, ${k.semis} semis, ${k.buses} buses) · counts expect ~${s.expected}`
        + ` · mean ${s.kmh.toFixed(0)} km/h · ${Math.round(s.stopped * 100)} % standing`
        + (traffic.clockMode === "paused" ? " · paused" : traffic.clockMode === "density" ? " · above 60× cars drive at 60× and show how busy, not exact motion" : "");
  };
}
