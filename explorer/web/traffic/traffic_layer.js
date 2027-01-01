// Traffic on the Explorer page (traffic/traffic_design.md TR3) — wiring only: traffic.json and the
// vehicle library from beside the city tileset (step 5), the network in the world frame, the
// simulation in real time at the time slider's hour, the drawing. Panel: Traffic on / off
// (?traffic=0) and Traffic density 0–200 % (?density=). A city without traffic.json: nothing.
import * as THREE from "three";
import { buildNetwork, pointAt } from "./traffic_net.js";
import { TrafficSim } from "./traffic_sim.js";
import { loadVehicles } from "./vehicle_models.js";
import { VehicleDraw } from "./vehicle_draw.js";
import { dayType } from "./day_type.js";
import { ParkedCars } from "./parked_cars.js";
import { PlantTrips } from "./plant_trips.js";
import { TruckTrips } from "./truck_trips.js";
import { PlantFleet } from "./plant_fleet.js";
import { toWorld } from "../geo_frame.js";

const SEEN_M = 220;                       // nearer than this and in the view frustum = in sight

const MAX_STEP_S = 4.0;                             // simulated seconds per frame at most (60× at 15 fps)
const FINE_S = 0.05, COARSE_S = 0.2;                // substep; coarse when a frame carries > 0.5 s (fast clock: 60× ≈ 240 steps/s)

export class TrafficLayer {
  constructor(base, scene, q) {
    Object.assign(this, { base, q, sim: null, draw: null, on: q.get("traffic") !== "0", started: false });
    this.group = new THREE.Group();
    this.group.name = "traffic";
    scene.add(this.group);
    this.frustum = new THREE.Frustum();
    this.camPos = new THREE.Vector3();
    this.tmp = new THREE.Vector3();
    this.mat = new THREE.Matrix4();
    this.density = Number(q.get("density") ?? 1);
  }

  /** Once the city tileset's frame is ready: load and build (async; the page carries on). */
  async place(tiles) {
    if (this.started) return;
    this.started = true;
    const doc = await fetch(`${this.base}traffic.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!doc) { this.absent = true; return; }           // no traffic for this city
    const lib = await loadVehicles(`${this.base}vehicles/`, this.group);
    this.sim = new TrafficSim(buildNetwork(doc, tiles), lib.manifest, (car) => this.hidden(car));
    this.sim.density = this.density;
    this.sim.day = dayType(this.wantDay ?? new Date());
    this.sim.hour = this.hour ?? 12;
    this.draw = new VehicleDraw(lib, this.group);
    if (doc.plant?.lots?.length) {                       // port traffic PT2–PT3: plant lots and the trips to them
      this.parked = new ParkedCars(lib, doc.plant.lots, this.sim.net.nodes, tiles, this.group);
      this.parked.setVisible(this.on);
      this.trips = new PlantTrips(this.sim, doc.plant.lots, this.parked);
      this.trips.resync(this.sim.hour);
    }
    if (doc.plant?.trucks?.length) {                     // PT4: trucks to the plants' tank farms, warehouses, docks
      const p = new THREE.Vector3(), toXZ = (lon, lat) => { toWorld(tiles, lon, lat, 0, p); return { x: p.x, z: p.z }; };
      this.trucks = new TruckTrips(this.sim, doc.plant.trucks, doc.plant.truck_profile, toXZ);
    }
    if (doc.plant?.fleet?.length) {                      // PT5: patrols, maintenance, guard cars
      this.sim.net.lotEntry = new Map(doc.plant.lots.map((l) => [l.id, l.entry]));
      this.fleet = new PlantFleet(this.sim, lib, doc.plant.fleet, tiles, this.group);
      this.fleet.setVisible(this.on);
      if (this.on) this.fleet.resync(this.sim.hour);
    }
    this.credits = doc.credits;
    if (this.on) this.sim.fill();
    window.APP && (window.APP.traffic = this);
  }

  hidden(car) {
    pointAt(car.piece, car.s, this.tmp);
    return this.tmp.distanceTo(this.camPos) > SEEN_M || !this.frustum.containsPoint(this.tmp);
  }

  /** Every frame. dt simulated seconds (scene_clock.carSeconds: 0 paused, × speed up to 60×); hour 0–24; night 0–1. */
  update(dt, camera, renderer, hour, night, dayShadow) {
    this.hour = hour;                                    // the first fill uses it (it used to fill at noon)
    if (!this.sim) return;
    this.camPos.copy(camera.position);
    this.frustum.setFromProjectionMatrix(this.mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.sim.hour = hour;
    const sub = dt > 0.5 ? COARSE_S : FINE_S;
    if (this.on) for (let left = Math.min(dt, MAX_STEP_S); left > 1e-4; left -= sub) this.sim.step(Math.min(left, sub));
    if (this.on) this.trips?.step(dt, hour);     // the whole clock step: lots keep pace (backlog → straight in / out)
    if (this.on && this.trucks) { this.trucks.useShips(this.ships); this.trucks.step(dt, hour); }   // ships: main.js
    if (this.on) this.fleet?.step(dt, hour);
    this.fleet?.update(camera);
    this.draw.update(this.on ? this.sim.cars : [], camera, renderer, night, dayShadow);
    this.parked?.update(camera);
  }

  setEnabled(on) {
    this.on = on;
    if (!this.sim) return;
    this.draw.setVisible(on);
    this.parked?.setVisible(on);
    this.fleet?.setVisible(on);
    if (on && !this.sim.cars.length) { this.sim.fill(); this.trips?.resync(this.sim.hour); this.fleet?.resync(this.sim.hour); }
    if (!on) this.sim.clear();
  }

  /** The clock jumped (slider let go, date picked): refill the roads for the new hour and day at once. */
  resync(hour) {
    this.hour = hour ?? this.hour;
    if (!this.sim || !this.on) return;
    this.sim.hour = this.hour ?? this.sim.hour;
    this.sim.clear();
    this.sim.fill();
    this.trips?.resync(this.sim.hour);
    this.fleet?.resync(this.sim.hour);
  }

  /** The scene date changed: its kind of day (the roads thin or fill out of view, as with the density slider). */
  setDay(day) { this.wantDay = day; if (this.sim) this.sim.day = dayType(day); }   // a picked date resyncs (main.js); ▶ past midnight rolls on

  setDensity(d) { this.density = d; if (this.sim) this.sim.density = d; }

  get count() { return this.sim?.cars.length ?? 0; }

  get parkedCount() { return this.parked?.total ?? 0; }

  get plantTripCount() { return this.trips?.moving ?? 0; }

  /** Plant trucks: {stops, loading, docksBusy} or null. */
  get fleetStats() { return this.fleet?.stats ?? null; }

  get truckStats() { return this.trucks ? { stops: this.trucks.stops.length, loading: this.trucks.loading, docksBusy: this.trucks.docksBusy } : null; }
}
