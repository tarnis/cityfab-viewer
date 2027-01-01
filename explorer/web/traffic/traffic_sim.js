// The traffic itself: vehicles on the network (traffic_net.js), stepped in real time.
// - car following: the Intelligent Driver Model against the vehicle ahead (looked up through the
//   pieces it will drive next), the stop line when it must hold (traffic_control.js), and the
//   speed it can take the coming turn at;
// - route: at each lane start the next road is drawn by 1i's turn weights (heavy vehicles keep off
//   side streets where they can), right turns from / into the rightmost lane, left from the leftmost;
// - how busy: each road's daily flow × the hour's share of the scene day's kind × its day factor (day_type.js;
//   traffic_by_day_design.md) × density. Vehicles enter at the area's edge
//   roads and leave there; side streets also start and end trips (driveways), only out of view;
//   top-ups and trims follow the clock, also only out of view — nothing appears or vanishes on screen;
// - rail crossings (IM4): a lane's closed crossings (lane.gates, set by rail/rail_gates.js) hold it at their stop line.
import { connector } from "./traffic_net.js";
import { mustHold, leaveLine, lineOpen } from "./traffic_control.js";
import { register, mayEnter, boxHold, followLeaders } from "./traffic_box.js";
import { pickModel, pickPaint, pickTrailer, HEAVY } from "./vehicle_mix.js";
import { nearestLane } from "./lane_pick.js";
export { nearestLane };

const IDM = { a: 1.4, b: 2.2, s0: 2.0, T: 1.3 };
const SIDE = new Set(["residential", "service", "living_street", "unclassified"]);
const LOCAL = 0.35, PARK = 0.3, MAX_CARS = 1500, LOOK_M = 90;
const FIFTH_M = 2.45;                             // fifth wheel behind the tractor centre (library attach)

export class TrafficSim {
  /** net: buildNetwork(); manifest: vehicles/manifest.json; hidden(pos): out of the viewer's sight. */
  constructor(net, manifest, hidden) {
    Object.assign(this, { net, manifest, hidden, cars: [], t: 0, density: 1, hour: 12, nextId: 1, topUpAt: 0, day: null });
    this.lanes = [...net.roads.values()].flatMap((r) => r.lanes);
  }

  /** The hour's share of the day for the scene day's kind (traffic.json profiles; one weekday profile in old files). */
  share(hour = this.hour) { return (this.net.profiles?.[this.day?.profile] ?? this.net.profile)[Math.floor(hour) % 24]; }

  /** The scene day's volume against the year-average day (1 without day factors). */
  dayFactor() { return this.net.dayFactor?.[this.day?.profile] ?? 1; }

  rate(road) { return road.flow * this.share() * this.dayFactor() * this.density / 3600; }   // veh / s

  expected(road) { return this.rate(road) * road.lanes[0].len / (road.speed * 0.75); }   // vehicles on the road now

  make(road, lane, s, v, model = pickModel(road.cls, this.hour, this.manifest, road.truck, this.day?.school ?? true), trailerKey = null) {
    const m = this.manifest[model];
    const trailer = model === "semi_tractor" && this.manifest.semi_trailer
      ? (trailerKey && this.manifest[trailerKey] ? trailerKey : pickTrailer(this.manifest, road.truck != null)) : null;
    const t = trailer && this.manifest[trailer];      // trailer length behind the fifth wheel: its kingpin + its rear
    const car = { id: this.nextId++, model, trailer, bodyLen: m.length_m,
                  len: t ? m.length_m / 2 + FIFTH_M + (t.attach?.kingpin?.[1] ?? 7.2) + (t.rear_m ?? t.length_m / 2) : m.length_m,
                  paint: pickPaint(model, this.manifest), trailerPaint: t ? pickPaint(trailer, this.manifest) : null,
                  drive: 0.9 + Math.random() * 0.2,
                  piece: lane, s, v, route: [], prev: [], brake: false };
    this.plan(car);
    return car;
  }

  /** Put a car on a lane at the right place in its queue (front first). */
  insert(car) {
    const q = car.piece.cars;
    let i = 0;
    while (i < q.length && q[i].s > car.s) i++;
    q.splice(i, 0, car);
    this.cars.push(car);
  }

  free(lane, s, room) { return lane.cars.every((c) => c.s < s - room || c.s - c.len > s + room); }

  /** Next road + lane at the end of the car's lane: route = [connector, next lane] (or [] = leave). */
  plan(car) {
    const road = car.piece.road;
    car.route = [];
    if (car.path) {                                  // a plant trip (plant_trips.js): its roads, then park or carry on
      const next = car.path.length ? this.net.roads.get(car.path.shift()) : null;
      if (next) return this.routeTo(car, next);
      car.path = null;
      if (car.park) return;                          // at the lot: leaves here (onLeave parks it)
      car.trip = false;                              // out of the plant: an ordinary car from here
    }
    if (car.wander) { const next = car.wander(car, road); if (next) this.routeTo(car, next); return; }   // plant patrols
    if (this.net.nodes.get(road.v)?.control === "edge" || !road.out.length) return;
    let outs = road.out;
    if (HEAVY.has(car.model)) outs = outs.filter((o) => !SIDE.has(o.road.cls)).length ? outs.filter((o) => !SIDE.has(o.road.cls)) : outs;
    let x = Math.random() * outs.reduce((a, o) => a + o.w, 0), next = outs[outs.length - 1].road;
    for (const o of outs) { x -= o.w; if (x <= 0) { next = o.road; break; } }
    this.routeTo(car, next);
  }

  routeTo(car, next) {
    const n = next.lanes.length, probe = connector(car.piece, next.lanes[0]);
    // straight on: the out lane starting nearest this lane's end (2026-12-30: by lane number, I-10's 5 → 6 lanes shifted
    // every car half a lane, neighbouring connectors conflicted and the freeway queued for kilometres)
    const k = probe.turn > 0.5 ? 0 : probe.turn < -0.5 ? n - 1 : nearestLane(car.piece, next);
    car.route = [connector(car.piece, next.lanes[k]), next.lanes[k]];
    register(this.net, car.route[0]);
  }

  /** IDM acceleration toward desired speed v0 with a gap (m) to something moving at vAhead. */
  static accel(v, v0, gap, vAhead) {
    const { a, b, s0, T } = IDM;
    const free = 1 - (v / Math.max(v0, 0.1)) ** 4;
    if (gap === Infinity) return a * free;
    const ss = s0 + Math.max(0, v * T + v * (v - vAhead) / (2 * Math.sqrt(a * b)));
    return a * (free - (ss / Math.max(gap, 0.1)) ** 2);
  }

  /** Gap to the vehicle ahead and its speed, through the pieces the car drives next (and leaders
   *  that split off onto a sibling connector, until they have left the stretch both paths share). */
  ahead(car) {
    const q = car.piece.cars, i = q.indexOf(car);
    if (i > 0) return [q[i - 1].s - q[i - 1].len - car.s, q[i - 1].v];
    const onLane = car.piece.road !== null;
    let best = onLane ? (car.route[0] ? followLeaders(car.route[0], car.s - car.piece.len) : [Infinity, 0])
                      : followLeaders(car.piece, car.s);
    let d = car.piece.len - car.s;
    for (const p of car.route) {
      if (d > best[0] || d > LOOK_M) break;
      const last = p.cars[p.cars.length - 1];
      if (last) { if (d + last.s - last.len < best[0]) best = [d + last.s - last.len, last.v]; break; }
      d += p.len;
    }
    return best;
  }

  step(dt) {
    this.t += dt;
    for (const car of this.cars) {
      const p = car.piece, onLane = p.road !== null, toEnd = p.len - car.s;
      const v0 = (onLane ? p.road.speed : this.turnSpeed(p)) * car.drive;
      let [gap, va] = this.ahead(car), acc = TrafficSim.accel(car.v, v0, gap, va);
      car.yielding = false;
      if (onLane && car.route.length) {
        const vt = this.turnSpeed(car.route[0]);   // ease into the turn
        acc = Math.min(acc, TrafficSim.accel(car.v, Math.min(v0, Math.sqrt(vt * vt + 2 * 1.5 * toEnd)), Infinity, 0));
        let hold = mustHold(this.net, car, toEnd, this.t);
        if (!hold && !car.boxGo && toEnd < car.v * car.v / 4 + 8) {   // near the line: give way in the box
          if (toEnd < car.v * car.v / 8) car.boxGo = true;              // too close to stop comfortably: go
          else hold = car.yielding = !mayEnter(this.net, car, (x) => lineOpen(this.net, x, this.t));
        }
        if (hold) acc = Math.min(acc, TrafficSim.accel(car.v, v0, toEnd - 0.5, 0));
      } else if (!onLane) {
        const room = boxHold(this.net, car);
        if (room < Infinity) acc = Math.min(acc, TrafficSim.accel(car.v, v0, room, 0));
      }
      if (onLane && p.gates) acc = Math.min(acc, this.gateHold(car, p, v0));   // IM4: closed rail crossings
      car.brake = acc < -0.8;
      car.v = Math.max(0, car.v + acc * dt);
      car.s += car.v * dt;
    }
    for (const car of this.cars.slice()) while (car.s > car.piece.len && this.advance(car));
    if (this.t >= this.topUpAt) { this.topUpAt = this.t + 2; this.balance(); }
    this.spawn(dt);
  }

  /** Acceleration that stops the car at a closed crossing's stop line ahead on its lane (rail_gates.js), unless it
   *  is already past the line or too close to stop at 4 m/s² (it then clears the crossing). */
  gateHold(car, lane, v0) {
    let acc = Infinity;
    for (const g of lane.gates) {
      if (!g.closed || car.s > g.s + 0.5 || car.gateGo === g) continue;
      if (car.v > 3 && g.s - car.s < car.v * car.v / 8) { car.gateGo = g; continue; }
      acc = Math.min(acc, TrafficSim.accel(car.v, v0, g.s - car.s, 0));
    }
    return acc;
  }

  turnSpeed(conn) { const a = Math.abs(conn.turn ?? 0); return a > 1.0 ? 5 : a > 0.4 ? 8 : 13; }

  /** Move a car past its piece's end. Returns false once it is gone or settled. */
  advance(car) {
    const p = car.piece, over = car.s - p.len;
    const leaving = p.road && (!car.route.length || (!car.trip && SIDE.has(p.road.cls) && Math.random() < PARK && this.hidden(car)));
    p.cars.splice(p.cars.indexOf(car), 1);
    if (leaving) { this.cars.splice(this.cars.indexOf(car), 1); car.onLeave?.(car); return false; }
    if (p.road) { leaveLine(car); car.boxGo = false; car.enteredAt = this.t; }
    car.prev = [p, ...car.prev].slice(0, 3);
    car.piece = car.route.shift();
    car.s = over;
    const q = car.piece.cars;                      // front first: a merging car may join behind or ahead
    let i = q.length;
    while (i > 0 && q[i - 1].s < car.s) i--;
    q.splice(i, 0, car);
    if (!car.route.length) this.plan(car);         // on its new lane: choose the next road
    return car.s > car.piece.len;
  }

  spawn(dt) {
    if (this.cars.length >= MAX_CARS) return;
    for (const road of this.net.edgeRoads) {
      if (Math.random() >= this.rate(road) * dt) continue;
      const lane = road.lanes[Math.floor(Math.random() * road.lanes.length)];
      if (this.free(lane, 0, 8)) this.insert(this.make(road, lane, 0, road.speed * 0.8));
    }
  }

  /** Every 2 s: side-street trips start (out of view); the total follows the clock (top up / trim out of view). */
  balance() {
    let want = 0;
    for (const road of this.net.roads.values()) {
      want += this.expected(road);                    // a road's flow is for all its lanes (× lanes over-filled I-10 5–6×)
      if (SIDE.has(road.cls) && Math.random() < this.rate(road) * LOCAL * 2) this.seedOn(road, 1);
    }
    if (this.cars.length < 0.7 * want) {
      for (const road of this.net.roads.values()) if (Math.random() < 0.3) this.seedOn(road, this.expected(road));
    } else if (this.cars.length > 1.4 * want) {
      for (const car of this.cars.slice(0, Math.ceil((this.cars.length - want) * 0.2))) if (!car.trip && this.hidden(car)) this.remove(car);
    }
  }

  /** Place about n vehicles per lane of a road at random free spots out of view (n fractional). */
  seedOn(road, n, anywhere = false) {
    for (const lane of road.lanes) {
      const k = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
      for (let j = 0; j < k && this.cars.length < MAX_CARS; j++) {
        const s = 6 + Math.random() * Math.max(lane.len - 12, 0);
        if (!this.free(lane, s, 9)) continue;
        const car = this.make(road, lane, s, road.speed * 0.7);
        if (anywhere || this.hidden(car)) this.insert(car);
      }
    }
  }

  /** Fill the whole network for the current hour (start, traffic switched on). */
  fill() {
    for (const road of this.net.roads.values()) this.seedOn(road, this.expected(road), true);
  }

  remove(car) {
    car.piece.cars.splice(car.piece.cars.indexOf(car), 1);
    this.cars.splice(this.cars.indexOf(car), 1);
  }

  clear() {
    for (const l of this.lanes) { l.cars.length = 0; for (const c of l.links.values()) c.cars.length = 0; }
    this.cars.length = 0;
  }
}
