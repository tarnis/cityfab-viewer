// Trains on the Explorer page (traffic/intermodal_design.md IM4) — wiring only: step 5 puts step 1l's rail.json
// and the rolling stock library beside the tileset (rail/rail.json, rail/library/). The track is drawn on the
// ground; the scene date's train runs (synthesized from FRA's averages, seeded by the date) play on the one clock
// (the scene time: paused = trains still, exact at any speed); crossings on our roads close for them and hold
// the road traffic. Panel: Trains on / off (?trains=0; the track stays). A city without rail/: nothing.
import * as THREE from "three";
import { toWorld } from "../geo_frame.js";
import { loadVehicles } from "../traffic/vehicle_models.js";
import { buildRail } from "./rail_net.js";
import { trackMeshes } from "./rail_track_mesh.js";
import { daySchedule } from "./rail_schedule.js";
import { RailDraw } from "./rail_draw.js";
import { Gates } from "./rail_gates.js";

export class RailLayer {
  constructor(base, scene, q) {
    Object.assign(this, { base: `${base}rail/`, on: q.get("trains") !== "0", started: false, rail: null, runs: [], parked: [] });
    this.group = new THREE.Group();
    this.group.name = "rail";
    scene.add(this.group);
    this.setTime(0);
  }

  /** Once the city tileset's frame is ready (async). sceneDate: the scene date (00:00 UTC Date). */
  async place(city, sceneDate = new Date()) {
    if (this.started) return;
    this.started = true;
    const doc = await fetch(`${this.base}rail.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!doc) return;                                                   // no rail for this city
    this.lib = await loadVehicles(`${this.base}library/`, this.group);
    this.rail = buildRail(doc, (lon, lat, h) => toWorld(city, lon, lat, h));
    this.group.add(trackMeshes(this.rail.edges));
    this.draw = new RailDraw(this.lib, this.group);
    this.draw.setVisible(this.on);
    this.credits = doc.credits;
    this.setDay(this.wantDay ?? sceneDate);
  }

  /** The scene date changed: that date's trains. */
  setDay(day) {
    this.wantDay = day;
    if (!this.rail) return;
    this.date = day.toISOString().slice(0, 10);
    const s = daySchedule(this.rail.routes, this.date, this.lib.manifest);
    this.runs = s.runs;
    this.parked = s.parked;
    this.byRoute = new Map();
    for (const r of this.runs) { if (!this.byRoute.has(r.route)) this.byRoute.set(r.route, []); this.byRoute.get(r.route).push(r); }
  }

  /** The time slider moved: hours 0–24 (local standard time). */
  setTime(hours) { this.clock = hours * 3600; }

  /** Every frame (after traffic.place): night 0–1; net: the road network once traffic has loaded (or null). */
  update(camera, renderer, night, net) {
    if (!this.rail) return;
    const t = this.clock % 86400, dt = this.last == null ? 0 : t - this.last;
    this.last = t;
    if (net && !this.gates) this.gates = new Gates(this.rail, net, this.group);
    const runs = this.on ? this.runs : [], parked = this.on ? this.parked : [];
    this.gates?.update(t, Math.abs(dt), this.byRoute ?? new Map(), parked);
    if (!this.on && this.gates) for (const it of this.gates.items) { it.closed = false; for (const g of it.holds) g.closed = false; }
    this.shown = this.draw.update(runs, parked, t, camera, renderer, night, this.on, (halo) => this.gates?.lamps(halo));
  }

  setEnabled(on) { this.on = on; this.draw?.setVisible(on); }

  /** For the Traffic box: {date, trains (runs that day), switchingRuns, running, standing, switching, crossingsDown, crossings}. */
  stats() {
    const sh = this.shown ?? {};
    return { date: this.date, trains: this.runs.length, routes: this.rail?.routes.length ?? 0,
             switchingRuns: this.runs.filter((r) => r.consist.kind === "switching").length,
             running: sh.running ?? 0, standing: sh.standing ?? 0, switching: sh.switching ?? 0,
             crossingsDown: this.gates?.down ?? 0, crossings: this.gates?.items.length ?? 0 };
  }
}
