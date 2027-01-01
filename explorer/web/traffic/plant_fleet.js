// Vehicles that live inside the plants (traffic/port_traffic_design.md PT5): traffic.json plant.fleet (step 1i).
// - Security patrols: white pickups / SUVs on the plant's own roads round the clock, slow, each preferring the road
//   it drove least lately (they sweep the plant), U-turning at dead ends; an amber beacon at night (vehicle_draw.js).
// - Maintenance: white / yellow pickups, vans and box trucks driving work site → work site (1g units), parked beside
//   the unit 20–90 min (drawn by fleet_static.js), maint_day of them on weekdays 07–16, maint_other otherwise; they
//   come from the plant's lot entry and go back there when the clock wants fewer.
// - Guard cars parked at the gates the lots and truck stops use.
import * as THREE from "three";
import { PlantGraph } from "./fleet_route.js";
import { StaticCars, poseAt } from "./fleet_static.js";

const PATROL = [["pickup", 0.6], ["suv", 0.4]], MAINT = [["pickup", 0.55], ["van", 0.25], ["box_truck", 0.2]];
const WHITE = new THREE.Color("#F2F2EE"), YELLOW = new THREE.Color("#E8B21A"), DWELL_MIN = [20, 90], PATROL_DRIVE = 0.7;
const pick = (list) => { let x = Math.random(); for (const [k, w] of list) { x -= w; if (x <= 0) return k; } return list[0][0]; };

export class PlantFleet {
  constructor(sim, lib, fleet, tiles, group) {
    Object.assign(this, { sim, fleet, tiles, clock: 0, maint: [] });
    this.graph = new PlantGraph(sim.net);
    this.parked = new StaticCars(lib, ["pickup", "suv", "van", "box_truck"], 400, group);
    this.guards = fleet.flatMap((f) => f.guards.map((g) => ({ model: "suv", paint: WHITE, ...poseAt(tiles, g.lon, g.lat, g.h, g.hdg) })));
    for (const f of fleet) for (const s of f.sites) Object.assign(s, poseAt(tiles, s.lon, s.lat, s.h, s.hdg));
    this.redraw();
  }

  weekdayHours(hour) { const k = this.sim.day?.profile ?? "weekday"; return (k === "weekday" || k === "friday") && hour >= 7 && hour < 16; }

  /** A clean start (load, clock jumps, traffic back on): patrols on their roads, maintenance parked at sites. */
  resync(hour) {
    this.maint = [];
    for (const f of this.fleet) {
      for (let i = 0; i < f.patrols; i++) this.patrol(f);
      const n = this.weekdayHours(hour) ? f.maint_day : f.maint_other;
      for (let i = 0; i < n && f.sites.length; i++) {
        const v = { f, model: pick(MAINT), paint: Math.random() < 0.7 ? WHITE : YELLOW, site: f.sites[Math.floor(Math.random() * f.sites.length)] };
        v.until = this.clock + Math.random() * DWELL_MIN[1] * 60;
        this.maint.push(v);
      }
    }
    this.redraw();
  }

  patrol(f) {
    for (let k = 0; k < 4; k++) {
      const road = this.sim.net.roads.get(f.starts[Math.floor(Math.random() * f.starts.length)]), lane = road?.lanes[0];
      if (!lane) continue;
      const s = Math.random() * lane.len;
      if (!this.sim.free(lane, s, 10)) continue;
      const car = this.sim.make(road, lane, s, road.speed * 0.5, pick(PATROL));
      Object.assign(car, { trip: true, beacon: true, drive: PATROL_DRIVE, paint: WHITE.clone(), seen: new Map(), plantF: f });
      car.wander = (c, r) => this.wanderNext(c, r);
      car.onLeave = () => this.patrol(f);               // left the plant roads after all: a fresh one
      this.sim.plan(car);
      this.sim.insert(car);
      return;
    }
  }

  /** A patrol's next road: a plant road out of this one it drove least lately; the way back at a dead end. */
  wanderNext(car, road) {
    car.seen.set(road.id, this.clock);
    const outs = road.out.map((o) => o.road).filter((r) => r.cls === "plant");
    if (!outs.length) return this.sim.net.roads.get(road.id.endsWith("r") ? road.id.slice(0, -1) : road.id + "r") ?? null;
    let best = null, t = Infinity;
    for (const r of outs) { const s = (car.seen.get(r.id) ?? -1e9) + Math.random() * 60; if (s < t) { t = s; best = r; } }
    return best;
  }

  /** Drive a maintenance vehicle from node a to a site (or home: site null, to node b). */
  drive(v, a, site, home = null) {
    const to = site ? site.node : home;
    for (const road of this.graph.out(a)) {
      const path = road.v === to ? [] : this.graph.path(road.v, to);
      const lane = road.lanes[0];
      if (path === null || !lane || !this.sim.free(lane, 0, 10)) continue;
      const car = this.sim.make(road, lane, 0, 2, v.model);
      Object.assign(car, { trip: true, path, park: true, paint: v.paint });
      car.onLeave = () => { v.car = null; if (site) { v.site = site; v.until = this.clock + (DWELL_MIN[0] + Math.random() * (DWELL_MIN[1] - DWELL_MIN[0])) * 60; this.redraw(); } else this.maint.splice(this.maint.indexOf(v), 1); };
      this.sim.plan(car);
      this.sim.insert(car);
      v.car = car; v.site = null;
      this.redraw();
      return true;
    }
    return false;
  }

  homeNode(f) {
    const lot = f.home[Math.floor(Math.random() * f.home.length)];
    return lot ? this.sim.net.lotEntry?.get(lot) ?? null : null;
  }

  step(dt, hour) {
    if (dt <= 0) return;
    this.clock += dt;
    const day = this.weekdayHours(hour);
    for (const f of this.fleet) {
      const want = day ? f.maint_day : f.maint_other, have = this.maint.filter((v) => v.f === f).length;
      if (have < want && f.sites.length && Math.random() < dt / 120) {      // one more out of the lot, every ~2 min
        const v = { f, model: pick(MAINT), paint: Math.random() < 0.7 ? WHITE : YELLOW };
        const from = this.homeNode(f) ?? f.sites[Math.floor(Math.random() * f.sites.length)].node;
        this.maint.push(v);
        if (!this.drive(v, from, f.sites[Math.floor(Math.random() * f.sites.length)])) this.maint.pop();
      }
    }
    for (const v of this.maint.slice()) {
      if (!v.site || v.until > this.clock) continue;
      const f = v.f, have = this.maint.filter((x) => x.f === f).length, want = day ? f.maint_day : f.maint_other;
      if (have > want) {                                   // the clock wants fewer: home to the lot (or done here)
        const home = this.homeNode(f);
        if (home == null) { this.maint.splice(this.maint.indexOf(v), 1); this.redraw(); }
        else if (!this.drive(v, v.site.node, null, home)) v.until = this.clock + 30;
      } else if (!this.drive(v, v.site.node, f.sites[Math.floor(Math.random() * f.sites.length)])) v.until = this.clock + 30;
    }
  }

  redraw() {
    this.parked.set([...this.guards, ...this.maint.filter((v) => v.site).map((v) => ({ model: v.model, paint: v.paint, m: v.site.m, pos: v.site.pos }))]);
  }

  update(camera) { this.parked.update(camera); }

  setVisible(on) { this.parked.setVisible(on); }

  get stats() {
    return { patrols: this.sim.cars.filter((c) => c.beacon).length, maintDriving: this.maint.filter((v) => v.car).length,
             maintAtSites: this.maint.filter((v) => v.site).length, guards: this.guards.length };
  }
}
