// Aircraft on the Explorer page (CityFab IM9) — wiring only: step 5 puts step 1m's flight days and the aircraft
// library beside the tileset (air/air.json index, air/flights_<day>.json, air/library/). The page plays the
// prepared day nearest the scene date (ships/ship_tracks.pickDay) on the one clock (the time bar); paused = still.
// Positions: the flights' own ellipsoidal heights through the tileset's frame (geo_frame.toWorld). Scene panel:
// Air on / off + "n aloft" (?air=0). A city without air/: nothing.
import * as THREE from "three";
import { toWorld } from "../geo_frame.js";
import { pickDay } from "../ships/ship_tracks.js";
import { buildFlights, poseAt } from "./air_tracks.js";
import { loadAircraft } from "./air_models.js";
import { AirDraw } from "./air_draw.js";

export class AirLayer {
  constructor(base, scene, q) {
    Object.assign(this, { base: `${base}air/`, on: q.get("air") !== "0", started: false, flights: [], day: null, draw: null,
                          counts: { aloft: 0, ground: 0 } });
    this.group = new THREE.Group();
    this.group.name = "aircraft";
    scene.add(this.group);
    this.setTime(0);
  }

  async place(city, sceneDate = new Date()) {
    if (this.started) return;
    this.started = true;
    this.wantDay = this.wantDay ?? sceneDate;
    this.index = await fetch(`${this.base}air.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!pickDay(this.index, this.wantDay)) { this.absent = true; return; }
    this.city = city;
    this.lib = await loadAircraft(`${this.base}library/`, this.group);
    this.draw = new AirDraw(this.lib, this.group);
    this.draw.setVisible(this.on);
    await this.setDay(this.wantDay);
  }

  async setDay(day) {
    this.wantDay = day;
    const pick = pickDay(this.index, day);
    if (!pick || !this.lib || pick.file === this.day?.file) return;
    const doc = await fetch(this.base + pick.file).then((r) => r.json());
    if (pickDay(this.index, this.wantDay)?.file !== pick.file) return;
    const v = new THREE.Vector3();
    this.flights = buildFlights(doc, (lon, lat, h) => toWorld(this.city, lon, lat, h, v));
    this.day = pick;
  }

  setTime(hours) { this.clock = hours * 3600; }

  update(camera, renderer, night) {
    if (this.draw) this.counts = this.draw.update(this.flights, this.clock, camera, renderer, night, performance.now() / 1000, this.on);
    if (this.chase) this.ride(camera);
  }

  /** "Follow" (Matthew 2026-12-30: "not sure how to spot a plane"): the camera rides along with an aircraft in the air;
   *  again = the next one (nearest first); when it leaves the area another is picked. controls: OrbitControls. */
  follow(camera, controls) {
    const up = this.flights.filter((f) => f.now != null && f !== this.chase?.f);
    if (!up.length) { this.chase = null; return null; }
    const P = { pos: new THREE.Vector3() };
    const dist = (f) => (poseAt(f, this.clock, P) ? P.pos.distanceTo(camera.position) : Infinity);
    const f = up.sort((a, b) => dist(a) - dist(b))[0];
    poseAt(f, this.clock, P);
    const back = new THREE.Vector3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)).multiplyScalar(140);
    camera.position.copy(P.pos).add(back).add(new THREE.Vector3(0, 35, 0));
    controls.target.copy(P.pos);
    controls.update();
    this.chase = { f, controls, last: P.pos.clone(), P };
    return f.callsign;
  }

  stopFollow() { this.chase = null; }

  ride(camera) {
    const c = this.chase;
    if (!poseAt(c.f, this.clock, c.P)) { if (!this.follow(camera, c.controls)) this.onChaseEnd?.(); return; }
    camera.position.add(c.P.pos.clone().sub(c.last));            // keep the viewer's own orbit offset
    c.controls.target.copy(c.P.pos);
    c.last.copy(c.P.pos);
  }

  setEnabled(on) { this.on = on; this.draw?.setVisible(on); }

  /** For the Scene panel: {date, total, aloft, ground}. */
  stats() { return { date: this.day?.date, total: this.flights.length, ...this.counts }; }
}
