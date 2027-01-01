// Plant trips on the one clock (traffic/port_traffic_design.md PT3): each lot's arrivals and departures per half hour
// and kind of day (traffic.json plant.lots arr / dep, step 1i's shift pattern) become cars. An arrival starts on the
// public road before its gate (one road further back when there is one, so it is seldom seen appearing), drives its
// route in (lot.routes[].in) and parks (parked_cars.js takes the space nearest the entry); a departure pulls out of
// the lot as the car that stood there, drives its route out to the gate and then goes wherever the roads take it.
// Fast clocks: a lot more than BACKLOG trips behind moves the rest straight into / out of its spaces.
import { lotCar } from "./parked_cars.js";

const BACKLOG = 8, PER_FRAME = 2, START_V = 0.7;

/** Where arrivals for a route start: [{road id, path (road ids after it), w}] — the public roads into the join. */
export function arrivalStarts(net, rt) {
  const gate = rt.in.length ? net.roads.get(rt.in[0])?.u : rt.join;     // empty routes: the lot is at its gate
  if (gate == null) return [];
  const into = [...net.roads.values()].filter((r) => r.v === gate && r.cls !== "plant");
  const out = [];
  for (const r of into) {
    const back = [...net.roads.values()].filter((b) => b.v === r.u && b.cls !== "plant" && b.u !== r.v);
    if (back.length) for (const b of back) out.push({ road: b.id, path: [r.id, ...rt.in], w: Math.max(b.flow, 1) });
    else out.push({ road: r.id, path: [...rt.in], w: Math.max(r.flow, 1) });
  }
  return out;
}

/** Where departures start: the first road out ({road, path after it}); a lot at its gate: the public roads out of it. */
export function exitRoads(net, rt) {
  if (rt.out.length) return net.roads.get(rt.out[0]) ? [{ road: rt.out[0], path: rt.out.slice(1), w: 1 }] : [];
  return [...net.roads.values()].filter((r) => r.u === rt.join && r.cls !== "plant").map((r) => ({ road: r.id, path: [], w: Math.max(r.flow, 1) }));
}

export function weighted(list) {
  let x = Math.random() * list.reduce((a, o) => a + o.w, 0);
  for (const o of list) { x -= o.w; if (x <= 0) return o; }
  return list[list.length - 1];
}

export class PlantTrips {
  /** sim: TrafficSim; lots: traffic.json plant.lots; parked: ParkedCars. */
  constructor(sim, lots, parked) {
    Object.assign(this, { sim, parked, allLots: lots });
    this.lots = [];
    for (const lot of lots) {
      const routes = (lot.routes ?? []).map((rt) => ({ ...rt, starts: arrivalStarts(sim.net, rt), exits: exitRoads(sim.net, rt) }))
        .filter((rt) => rt.starts.length && rt.exits.length);
      if (routes.length) this.lots.push({ lot, routes, inAcc: 0, outAcc: 0 });
    }
  }

  kind() { return this.sim.day?.profile ?? "weekday"; }

  /** The lots as full as the clock says, at once (start, clock jumps, a picked date). */
  resync(hour) {
    const k = this.kind(), half = Math.floor(hour * 2) % 48;
    for (const lot of this.allLots) this.parked.setCount(lot.id, (lot.occ?.[k]?.[half] ?? lot.fill_photo ?? 0) * lot.spaces.length);
    for (const L of this.lots) L.inAcc = L.outAcc = 0;
  }

  /** dt simulated seconds, hour 0–24. */
  step(dt, hour) {
    if (dt <= 0) return;
    const k = this.kind(), half = Math.floor(hour * 2) % 48;
    for (const L of this.lots) {
      L.inAcc += (L.lot.arr?.[k]?.[half] ?? 0) * dt / 1800;
      L.outAcc += (L.lot.dep?.[k]?.[half] ?? 0) * dt / 1800;
      for (let n = 0; n < PER_FRAME && L.inAcc >= 1; n++) if (this.arrival(L)) L.inAcc--; else break;
      for (let n = 0; n < PER_FRAME && L.outAcc >= 1; n++) if (this.departure(L)) L.outAcc--; else break;
      for (; L.inAcc > BACKLOG; L.inAcc--) this.parked.arrive(L.lot.id);          // too far behind: straight in
      for (; L.outAcc > BACKLOG; L.outAcc--) if (!this.parked.depart(L.lot.id)) { L.outAcc = 0; break; }
    }
  }

  arrival(L) {
    const rt = L.routes[Math.floor(Math.random() * L.routes.length)], start = weighted(rt.starts);
    const road = this.sim.net.roads.get(start.road), lane = road?.lanes[0];
    if (!lane || !this.sim.free(lane, 0, 8)) return false;
    const c = lotCar(this.sim.manifest);
    const car = this.launch(road, lane, road.speed * START_V, c, start.path);
    car.park = L.lot.id;
    car.onLeave = (x) => this.parked.arrive(x.park, { model: x.model, paint: x.paint });
    return true;
  }

  departure(L) {
    if (!this.parked.count(L.lot.id)) { L.outAcc = 0; return false; }
    const rt = L.routes[Math.floor(Math.random() * L.routes.length)], ex = weighted(rt.exits);
    const road = this.sim.net.roads.get(ex.road), lane = road?.lanes[0];
    if (!lane || !this.sim.free(lane, 0, 8)) return false;
    this.launch(road, lane, 1.0, this.parked.depart(L.lot.id), ex.path.slice());
    return true;
  }

  launch(road, lane, v, c, path) {
    const car = this.sim.make(road, lane, 0, v, c.model);
    car.paint = c.paint;
    car.trip = true;
    car.path = path;
    this.sim.plan(car);                                // again, now with its path
    this.sim.insert(car);
    return car;
  }

  get moving() { return this.sim.cars.reduce((n, c) => n + (c.trip ? 1 : 0), 0); }
}
