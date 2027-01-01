// Plant trucks on the one clock (traffic/port_traffic_design.md PT4): traffic.json plant.trucks (step 1i) are truck
// stops — a tank farm's loading stop, a warehouse, a dock — each with trucks a day, a dwell and a trailer mix. A
// truck starts on the public road before a gate (as the lot trips do), drives its route in, waits its dwell at the
// stop (out of sight: loading under the rack, at the dock door), then drives back out with the same trailer and joins
// the ordinary traffic. Per hour: the day's trucks × plant.truck_profile; a dock stop's hours with a ship lying at it
// (berth_link.js, the scene's AIS day) weigh BERTH_BOOST × — the day's total stays, its hours move to the ship's stay
// (IM6). Fast clocks: more than BACKLOG behind drops the rest (trucks aren't parked anywhere we draw).
import { arrivalStarts, exitRoads, weighted } from "./plant_trips.js";
import { busyHours } from "./berth_link.js";

const BACKLOG = 4, BERTH_BOOST = 3;

export class TruckTrips {
  /** sim: TrafficSim; trucks: traffic.json plant.trucks; profile: plant.truck_profile (24); toXZ(lon, lat) → {x, z}. */
  constructor(sim, trucks, profile, toXZ) {
    Object.assign(this, { sim, profile, clock: 0, waiting: [], busyKey: null });
    this.stops = [];
    for (const st of trucks) {
      const routes = st.routes.map((rt) => ({ ...rt, starts: arrivalStarts(sim.net, rt), exits: exitRoads(sim.net, rt) }))
        .filter((rt) => rt.starts.length && rt.exits.length);
      if (routes.length) this.stops.push({ st, routes, acc: 0, w: profile.slice(), pos: toXZ(st.lon, st.lat) });
    }
  }

  /** The scene's AIS day (ShipsLayer): a dock stop's hours with a ship at it pull its trucks (recomputed per day). */
  useShips(ships) {
    const key = ships?.day?.file ?? null;
    if (key === this.busyKey) return;
    this.busyKey = key;
    for (const S of this.stops) {
      const busy = S.st.kind === "dock" && ships?.vessels ? busyHours(ships.vessels, S.pos) : null;
      const raw = this.profile.map((p, h) => p * (busy?.[h] ? BERTH_BOOST : 1)), sum = raw.reduce((a, b) => a + b, 0);
      S.w = raw.map((x) => x / sum);
      S.busy = busy ? busy.filter(Boolean).length : 0;
    }
  }

  step(dt, hour) {
    if (dt <= 0) return;
    this.clock += dt;
    const h = Math.floor(hour) % 24;
    for (const S of this.stops) {
      S.acc += S.st.trucks_day * S.w[h] * dt / 3600;
      if (S.acc >= 1 && this.arrive(S)) S.acc--;
      S.acc = Math.min(S.acc, BACKLOG);
    }
    while (this.waiting.length && this.waiting[0].at <= this.clock) {   // dwell over: back out
      const w = this.waiting[0];
      if (!this.leave(w)) { w.at = this.clock + 20; this.waiting.sort((a, b) => a.at - b.at); break; }
      this.waiting.shift();
    }
  }

  arrive(S) {
    const rt = S.routes[Math.floor(Math.random() * S.routes.length)], start = weighted(rt.starts);
    const road = this.sim.net.roads.get(start.road), lane = road?.lanes[0];
    if (!lane || !this.sim.free(lane, 0, 20)) return false;
    const trailer = weighted(S.st.trailers.map(([k, w]) => ({ k, w }))).k;
    const car = this.launch(road, lane, road.speed * 0.6, start.path, trailer);
    car.park = S.st.id;
    car.onLeave = (c) => {
      this.waiting.push({ S, rt, trailer: c.trailer, paint: c.paint, trailerPaint: c.trailerPaint, at: this.clock + S.st.dwell_min * 60 });
      this.waiting.sort((a, b) => a.at - b.at);
    };
    return true;
  }

  leave(w) {
    const ex = weighted(w.rt.exits), road = this.sim.net.roads.get(ex.road), lane = road?.lanes[0];
    if (!lane || !this.sim.free(lane, 0, 20)) return false;
    const car = this.launch(road, lane, 1.0, ex.path.slice(), w.trailer);
    car.paint = w.paint;
    if (w.trailerPaint) car.trailerPaint = w.trailerPaint;
    return true;
  }

  launch(road, lane, v, path, trailer) {
    const car = this.sim.make(road, lane, 0, v, "semi_tractor", trailer);
    car.trip = true;
    car.path = path;
    this.sim.plan(car);
    this.sim.insert(car);
    return car;
  }

  get loading() { return this.waiting.length; }

  get docksBusy() { return this.stops.filter((S) => S.busy).length; }
}
