// Grade crossings on our roads (IM4): when a train comes, the crossing closes — with gate arms (FRA counts arms
// there) from LEAD_GATED_S before the train until CLEAR_S after its last car, without arms (crossbucks, drivers
// see the train) from LEAD_PASSIVE_S. A closed crossing holds road vehicles at a stop line STOP_M before the track
// centre on every lane that crosses it (traffic_sim reads lane.gates). Arms swing down / up at ARM_DEG_S of
// scene time; red lights on the masts flash while closed. All a function of the scene time.
import * as THREE from "three";
import { pointAt } from "../traffic/traffic_net.js";
import { project } from "./rail_net.js";
import { runAt } from "./rail_schedule.js";

export const STOP_M = 5, LEAD_GATED_S = 25, LEAD_PASSIVE_S = 10, CLEAR_S = 4;
const LANE_M = 6, ARM_DEG_S = 11, ARM_LEN = 3.8, MAST_H = 1.15, SIDE_M = 2.2;

/** Is a train on (or within lead s of) route distance s at time t? runs: that route's runs. */
export function trainNear(route, runs, s, t, lead, extra = []) {
  for (const run of [...runs, ...extra]) {
    for (let tau = t - CLEAR_S; tau <= t + lead; tau += 2) {
      const h = run.phases ? runAt(run, tau) : [run.u, 0];
      if (!h) continue;
      const a = h[0] - run.consist.len, b = h[0], u = run.dir > 0 ? s : route.piece.len - s;
      if (u >= a - 3 && u <= b + 3) return true;
    }
  }
  return false;
}

function armMesh() {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 4;
  const g = c.getContext("2d");
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#F2F2F2" : "#C8102E"; g.fillRect(i * 8, 0, 8, 4); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(ARM_LEN, 0.09, 0.09).translate(ARM_LEN / 2, 0, 0), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.14, MAST_H + 0.6, 0.14).translate(0, (MAST_H + 0.6) / 2, 0), new THREE.MeshStandardMaterial({ color: 0xcfcfcf, roughness: 0.5 }));
  return { arm, mast };
}

export class Gates {
  /** rail: rail_net.buildRail(); net: the traffic network (its lanes get the stop lines); group: for the arms. */
  constructor(rail, net, group) {
    this.items = [];
    const lanes = [...net.roads.values()].flatMap((r) => r.lanes);
    for (const c of rail.crossings) {
      if (!c.road || !c.open) continue;
      const on = rail.routes.flatMap((r) => r.crossings.filter((x) => x.crossing === c).map((x) => ({ route: r, s: x.s })));
      const item = { c, on, gated: c.gates > 0, closed: false, angle: 90, holds: [], arms: [] };
      for (const lane of lanes) {
        const [d, s] = project(lane, c.pos);
        if (d > LANE_M || s < STOP_M + 1 || s > lane.len - 1) continue;
        const g = { s: s - STOP_M, closed: false, crossing: c.id };
        (lane.gates ??= []).push(g);
        item.holds.push(g);
        if (item.gated) item.arms.push(this.arm(lane, g.s, group));
      }
      this.items.push(item);
    }
  }

  /** Arm + mast at the right edge of a lane's stop line, swinging across the lane. */
  arm(lane, s, group) {
    const p = pointAt(lane, s, new THREE.Vector3()), dir = new THREE.Vector3();
    pointAt(lane, s, new THREE.Vector3(), dir);
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    const { arm, mast } = armMesh(), pivot = new THREE.Group();
    mast.position.copy(p).addScaledVector(right, SIDE_M);
    pivot.position.copy(mast.position).setY(mast.position.y + MAST_H);
    pivot.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), right.clone().negate());   // arm points across the lane
    pivot.add(arm);
    group.add(mast, pivot);
    return { pivot, lamp: pivot.position.clone().setY(pivot.position.y + 0.45) };
  }

  /** t: scene s of the day; sceneDt: scene s since the last frame; runsByRoute; parked cuts. */
  update(t, sceneDt, runsByRoute, parked) {
    for (const it of this.items) {
      it.closed = it.on.some(({ route, s }) => trainNear(route, runsByRoute.get(route) ?? [], s, t,
        it.gated ? LEAD_GATED_S : LEAD_PASSIVE_S, parked.filter((p) => p.route === route)));
      for (const g of it.holds) g.closed = it.closed;
      const target = it.closed ? 0 : 90, step = ARM_DEG_S * Math.max(sceneDt, 0);
      it.angle = it.angle + Math.max(-step, Math.min(step, target - it.angle));
      for (const a of it.arms) a.pivot.children[0].rotation.z = THREE.MathUtils.degToRad(it.angle);   // 90° = up
    }
  }

  /** Red lamps flashing on closed gated crossings → halo(p, r, g, b). */
  lamps(halo) {
    const on = (performance.now() % 1000) < 500;
    for (const it of this.items) if (it.closed) for (const a of it.arms) halo(a.lamp, on ? 2 : 0.15, 0.04, 0.02);
  }

  get down() { return this.items.filter((i) => i.closed).length; }
}

/** Smoke test (no rendering). */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`rail_gates: ${m}`); };
  const route = { piece: { len: 1000 } };
  const run = { dir: 1, consist: { len: 200 }, phases: [{ t0: 0, t1: 200, u0: 0, v0: 10, a: 0 }] };
  ok(!trainNear(route, [run], 500, 10, LEAD_GATED_S), "train far away: open");
  ok(trainNear(route, [run], 500, 30, LEAD_GATED_S), "train 25 s out: gates down");
  ok(trainNear(route, [run], 500, 60, LEAD_GATED_S), "train on the crossing: closed");
  ok(!trainNear(route, [run], 500, 75, LEAD_GATED_S), "last car gone 4 s ago: open");
  ok(trainNear(route, [], 100, 0, 10, [{ dir: 1, u: 150, consist: { len: 100 } }]), "a parked cut on it blocks it");
  const back = { dir: -1, consist: { len: 200 }, phases: [{ t0: 0, t1: 200, u0: 0, v0: 10, a: 0 }] };
  ok(trainNear(route, [back], 400, 60, LEAD_GATED_S) && !trainNear(route, [back], 400, 10, LEAD_GATED_S), "the other way");
  return "OK rail_gates";
}
