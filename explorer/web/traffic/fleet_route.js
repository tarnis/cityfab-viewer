// Routes on the plant roads for the plant fleet (traffic/port_traffic_design.md PT5): the network's `plant` roads as a
// node graph, shortest paths by length (Dijkstra with a binary heap), roads starting at a node.

export class PlantGraph {
  /** net: buildNetwork() (roads with u, v, cls, lanes). */
  constructor(net) {
    this.from = new Map();
    for (const r of net.roads.values()) {
      if (r.cls !== "plant") continue;
      if (!this.from.has(r.u)) this.from.set(r.u, []);
      this.from.get(r.u).push(r);
      r.length ??= r.lanes[0]?.len ?? 10;
    }
  }

  /** Plant roads leaving node n. */
  out(n) { return this.from.get(n) ?? []; }

  /** Road ids from node a to node b (shortest), [] when a === b, null when unreachable. */
  path(a, b) {
    if (a === b) return [];
    const dist = new Map([[a, 0]]), via = new Map(), heap = [[0, a]];
    const push = (x) => { heap.push(x); let i = heap.length - 1; while (i && heap[(i - 1) >> 1][0] > heap[i][0]) { [heap[i], heap[(i - 1) >> 1]] = [heap[(i - 1) >> 1], heap[i]]; i = (i - 1) >> 1; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
    while (heap.length) {
      const [d, n] = pop();
      if (n === b) break;
      if (d > dist.get(n)) continue;
      for (const r of this.out(n)) {
        const nd = d + r.length;
        if (nd < (dist.get(r.v) ?? Infinity)) { dist.set(r.v, nd); via.set(r.v, r); push([nd, r.v]); }
      }
    }
    if (!via.has(b)) return null;
    const ids = [];
    for (let n = b; n !== a; n = via.get(n).u) ids.push(via.get(n).id);
    return ids.reverse();
  }
}

/** Smoke test. */
export function selfTest() {
  const road = (id, u, v, len) => ({ id, u, v, cls: "plant", lanes: [{ len }] });
  const net = { roads: new Map([road("a", 1, 2, 10), road("b", 2, 3, 10), road("c", 1, 3, 50), road("d", 3, 4, 5)].map((r) => [r.id, r])) };
  const g = new PlantGraph(net);
  const p = g.path(1, 4);
  if (p.join() !== "a,b,d" || g.path(4, 1) !== null || g.path(2, 2).length) throw new Error(`fleet_route: ${p}`);
  return "OK fleet_route";
}
