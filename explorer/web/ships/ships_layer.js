// Ships on the Explorer page (water/water_design.md W5) — wiring only: step 5 puts step 1j's AIS days and the
// ship library beside the tileset (ships/ships.json index, ships/ships_<day>.json, ships/library/). The page
// plays the cached day nearest the scene date (ship_tracks.pickDay) at the scene time: the time slider's hour,
// moved by ▶ at the chosen speed; paused = ships stand still with the sun (Matthew: a boat sailed on while paused).
// Vessels stand on the water level under them (water.json). Panel: Ships on / off (?ships=0).
// A city without ships/: nothing.
import * as THREE from "three";
import { toWorld } from "../geo_frame.js";
import { buildTracks, pickDay } from "./ship_tracks.js";
import { plan } from "./ship_fleet.js";
import { loadShips } from "./ship_models.js";
import { ShipDraw } from "./ship_draw.js";

export class ShipsLayer {
  constructor(base, scene, q) {
    Object.assign(this, { base: `${base}ships/`, on: q.get("ships") !== "0", started: false, vessels: [], day: null, draw: null });
    this.group = new THREE.Group();
    this.group.name = "ships";
    scene.add(this.group);
    this.setTime(0);
    this.indexReady = new Promise((ok) => { this._indexOk = ok; });   // ships.json (or null): the recorded days
  }

  /** Once the city tileset's frame is ready (async; the page carries on). water: WaterLayer; groundH: fallback level;
   *  sceneDate: the scene date (00:00 UTC Date) — setDay() changes it later. */
  async place(city, water, groundH, sceneDate = new Date()) {
    if (this.started) return;
    this.started = true;
    this.wantDay = this.wantDay ?? sceneDate;
    this.index = await fetch(`${this.base}ships.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    this._indexOk(this.index);
    if (!pickDay(this.index, this.wantDay)) return;                      // no ships for this city
    const [lib] = await Promise.all([loadShips(`${this.base}library/`, this.group), water.loaded]);
    Object.assign(this, { city, water, groundH, lib });
    this.draw = new ShipDraw(lib, this.group);
    this.draw.setVisible(this.on);
    await this.setDay(this.wantDay);
  }

  /** The scene date changed: replay the cached AIS day nearest it (reloads only when that day changes). */
  async setDay(day) {
    this.wantDay = day;
    const pick = pickDay(this.index, day);
    if (!pick || !this.lib || pick.file === this.day?.file) return;
    const doc = await fetch(this.base + pick.file).then((r) => r.json());
    if (pickDay(this.index, this.wantDay)?.file !== pick.file) return;   // the date moved on while loading
    const { city, water, groundH } = this;
    const [w, s, e, n] = doc.box, lon = (w + e) / 2, lat = (s + n) / 2, d = 0.01;
    const o = toWorld(city, lon, lat, groundH), unit = (p) => { p.sub(o).setY(0).normalize(); return { x: p.x, z: p.z }; };
    const east = unit(toWorld(city, lon + d, lat, groundH)), north = unit(toWorld(city, lon, lat + d, groundH));
    const level = new Map(), p = new THREE.Vector3();
    const toXYZ = (x, y, v) => {
      if (!level.has(v.id)) level.set(v.id, water.heightAt(x, y) ?? groundH);
      return toWorld(city, x, y, level.get(v.id), p);
    };
    this.day = pick;
    this.credit = doc.credit;
    this.vessels = buildTracks(doc, toXYZ, east, north).map((track) => ({ track, plan: plan(track, this.lib) }));
  }

  /** The time slider moved: hours 0–24 (local standard time). */
  setTime(hours) { this.clock = hours * 3600; }

  get now() { return this.clock % 86400; }

  /** Every frame: night 0–1. */
  update(camera, renderer, night) {
    if (this.draw) this.shown = this.draw.update(this.vessels, this.now, camera, renderer, night, this.on);
  }

  setEnabled(on) { this.on = on; this.draw?.setVisible(on); }

  /** For the Traffic box: {date, total, onWater, moving, byKind {kind: moving n}}. */
  stats() {
    const byKind = {};
    let onWater = 0, moving = 0;
    for (const { track } of this.vessels) {
      if (track.now == null) continue;
      onWater++;
      if (track.now > 0.8) { moving++; byKind[track.kind] = (byKind[track.kind] ?? 0) + 1; }
    }
    return { date: this.day?.date, total: this.vessels.length, onWater, moving, byKind };
  }
}
