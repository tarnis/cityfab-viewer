// Which lane of the next road a car drives straight on into (split from traffic_sim.js, 2026-12-31: port traffic PT3
// needed the room there).

/** Straight on: lane `piece` of its road → its lane on `next` (an index into next.lanes). All lanes of the road move
 *  over by one shift — the one that best lines up the lane ends with the next road's lane starts (cached per road
 *  pair) — so each lane keeps its own continuation (2026-12-30: matching by number or by nearest start sent two of
 *  I-10's lanes into one and the freeway queued for kilometres). */
export function nearestLane(piece, next) {
  const road = piece.road, from = road?.lanes ?? [piece];
  road && (road.shift ??= new Map());
  let shift = road?.shift.get(next);
  if (shift === undefined) {
    const d2 = (a, b) => (b.pts[0] - a.pts[a.pts.length - 3]) ** 2 + (b.pts[2] - a.pts[a.pts.length - 1]) ** 2;
    let best = Infinity;
    for (let sh = -from.length; sh <= next.lanes.length; sh++) {
      let cost = 0, n = 0;
      from.forEach((l, i) => { const j = i + sh; if (j >= 0 && j < next.lanes.length) { cost += d2(l, next.lanes[j]); n++; } });
      const score = n ? cost / n + 1e4 * (Math.min(from.length, next.lanes.length) - n) : Infinity;
      if (score < best) { best = score; shift = sh; }
    }
    road?.shift.set(next, shift);
  }
  return Math.max(0, Math.min(next.lanes.length - 1, piece.lane + shift));
}
