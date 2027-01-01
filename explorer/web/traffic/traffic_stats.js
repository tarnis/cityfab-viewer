// Live traffic numbers for the Data box (explorer/data_panel_design.md): vehicles by kind, mean speed,
// share standing still, and how many the counts expect on the road this hour (at the density set).
const KIND = { sedan: "cars", suv: "cars", pickup: "cars", van: "cars", box_truck: "trucks", dump_truck: "trucks",
               semi_tractor: "semis", school_bus: "buses", city_bus: "buses" };

/** sim: TrafficSim (or null). Returns {total, kinds {cars, trucks, semis, buses}, kmh, stopped (0–1), expected}. */
export function trafficStats(sim) {
  const kinds = { cars: 0, trucks: 0, semis: 0, buses: 0 };
  if (!sim) return { total: 0, kinds, kmh: 0, stopped: 0, expected: 0 };
  let v = 0, still = 0;
  for (const c of sim.cars) {
    kinds[KIND[c.model] ?? "cars"]++;
    v += c.v;
    if (c.v < 0.5) still++;
  }
  let expected = 0;
  for (const road of sim.net.roads.values()) expected += sim.expected(road);   // flow is per road, not per lane
  const n = sim.cars.length;
  return { total: n, kinds, kmh: n ? (v / n) * 3.6 : 0, stopped: n ? still / n : 0, expected: Math.round(expected) };
}

/** Smoke test: traffic/selftest.html runs it. */
export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`traffic_stats: ${m}`); };
  const road = { lanes: [{}] };
  const sim = { cars: [{ model: "sedan", v: 10 }, { model: "semi_tractor", v: 0 }], net: { roads: new Map([[1, road]]) }, expected: () => 3.4 };
  const s = trafficStats(sim);
  ok(s.total === 2 && s.kinds.cars === 1 && s.kinds.semis === 1, "kinds");
  ok(Math.abs(s.kmh - 18) < 1e-9 && s.stopped === 0.5 && s.expected === 3, "numbers");
  ok(trafficStats(null).total === 0, "no sim");
  return "OK traffic_stats";
}
