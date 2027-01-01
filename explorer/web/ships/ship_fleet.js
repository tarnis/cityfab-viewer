// What each AIS vessel is drawn as (water/water_design.md W5): its kind's model (assets/ships manifest
// `kinds`), scaled to the reported length / beam when they are plausible for that model (else the model's
// own hull), a hull paint drawn from the kind's mix by the vessel id (stable across reloads), riding higher
// when its reported draft is less than the model's design draft (a tanker in ballast), and — for a towboat
// whose reported size is the whole tow — barges ahead in rows × strings (59.5 × 10.7 m), loaded barges at
// their draft, empty ones ~2 m higher. selfTest() is run by ships/selftest.html.
export const BARGE = { L: 59.5, B: 10.7, EMPTY_LIFT_M: 2.0 };
const TOW_MIN_M = 60;                    // a towboat reporting more than this is a tow
const BOAT = { min: 18, max: 45 };       // towboat length range when the rest is barges

/** Stable 0–1 hash of a string (+ salt). */
export function hash01(s, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

/** "#RRGGBB" → [r, g, b] linear 0–1 (the library's colours are sRGB hex). */
function linear(hex) {
  const c = (i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return [c(1), c(3), c(5)];
}

/** Weighted pick from a paint mix [[name, hex, weight] …] with u in 0–1. */
export function pickPaint(mix, u) {
  const total = mix.reduce((s, m) => s + m[2], 0);
  let acc = 0;
  for (const m of mix) { acc += m[2] / total; if (u <= acc) return linear(m[1]); }
  return linear(mix[mix.length - 1][1]);
}

const plausible = (v, lo, hi) => typeof v === "number" && v >= lo && v <= hi;

/** Scale (sx beam, sy vertical, sz length) of a model hull {L, B, T} for reported length / width. */
function fit(hull, length, width) {
  const L = plausible(length, 0.35 * hull.L, 2.5 * hull.L) ? length : hull.L;
  const sl = L / hull.L, wantB = hull.B * sl;
  const sb = (plausible(width, 0.55 * wantB, 1.7 * wantB) ? width : wantB) / hull.B;
  return { sx: sb, sy: Math.min(Math.max((sl + sb) / 2, 0.5), 1.5), sz: sl };
}

/** Rise (m) of the model's waterline so the hull draws at the reported draft (0 when unknown / implausible). */
function rise(hull, sy, draft) {
  const T = hull.T * sy;
  if (!plausible(draft, 0.25 * T, 1.5 * T)) return 0;
  return Math.min(Math.max(T - draft, -0.3 * T), 0.6 * T);
}

/** Vessel → {model, s, rise, paint, barges: [{fwd, side, rise, paint}], len, beam}. lib = loadShips() result. */
export function plan(v, lib) {
  const kinds = lib.manifest.kinds, k = kinds[v.kind] ?? kinds.workboat, model = lib.models[k.model] ? k.model : "workboat";
  const hull = lib.models[model].hull, paint = pickPaint(k.paint.mix, hash01(v.id));
  if (v.kind === "towboat" && plausible(v.length, TOW_MIN_M, 400)) {
    const strings = Math.min(Math.max(Math.round((v.width ?? BARGE.B) / BARGE.B), 1), 6);
    const rows = Math.min(Math.max(Math.round((v.length - 25) / BARGE.L), 1), 7);
    const boatL = Math.min(Math.max(v.length - rows * BARGE.L, BOAT.min), BOAT.max);
    const sl = boatL / hull.L, s = { sx: sl, sy: Math.min(Math.max(sl, 0.6), 1), sz: sl };
    const loaded = plausible(v.draft, 0, 20) ? v.draft >= 2.4 : hash01(v.id, 7) < 0.5;
    const tow = lib.manifest.tow, barges = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < strings; c++) {
      barges.push({ fwd: boatL / 2 + 0.6 + BARGE.L * (r + 0.5), side: (c - (strings - 1) / 2) * BARGE.B,
                    rise: loaded ? 0 : BARGE.EMPTY_LIFT_M, paint: pickPaint(tow.paint.mix, hash01(v.id, 100 + r * 8 + c)) });
    }
    return { model, s, rise: 0, paint, barges, barge: tow.barge, len: boatL + rows * BARGE.L, beam: strings * BARGE.B };
  }
  const s = fit(hull, v.length, v.width);
  return { model, s, rise: rise(hull, s.sy, v.draft), paint, barges: [], len: hull.L * s.sz, beam: hull.B * s.sx };
}

export function selfTest() {
  const ok = (c, m) => { if (!c) throw new Error(`ship_fleet: ${m}`); };
  const mix = [["black", "#000000", 1]], hull = (L, B, T) => ({ hull: { L, B, T } });
  const lib = { manifest: { kinds: { towboat: { model: "towboat", paint: { mix } }, tanker: { model: "tanker", paint: { mix } },
                                     workboat: { model: "workboat", paint: { mix } } },
                            tow: { barge: "tank_barge", paint: { mix: [["red", "#FF0000", 1]] } } },
                models: { towboat: hull(42, 11, 2.7), tanker: hull(183, 32, 11), workboat: hull(30, 8, 2) } };
  const tow = plan({ id: "v1", kind: "towboat", length: 205, width: 18, draft: 3.4 }, lib);
  ok(tow.barges.length === 6 && Math.abs(tow.s.sz * 42 - 26.5) < 0.01, `205 × 18 tow = 3 rows × 2 strings, 26.5 m boat (${tow.barges.length})`);
  ok(tow.barges.every((b) => b.rise === 0) && tow.barges[0].paint[0] === 1, "loaded (draft 3.4), barge paint");
  const light = plan({ id: "v2", kind: "towboat", length: 32, width: 10, draft: null }, lib);
  ok(!light.barges.length && Math.abs(light.len - 32) < 0.01, "32 m towboat alone, at its length");
  const ballast = plan({ id: "v3", kind: "tanker", length: 183, width: 32, draft: 7 }, lib);
  ok(Math.abs(ballast.rise - 4) < 0.01 && ballast.s.sz === 1, `tanker in ballast rides 4 m higher (${ballast.rise})`);
  const odd = plan({ id: "v4", kind: "tanker", length: 11, width: 90, draft: null }, lib);
  ok(odd.s.sz === 1 && odd.s.sx === 1 && odd.rise === 0, "implausible size → the model's own");
  ok(plan({ id: "v5", kind: "mystery", length: 30 }, lib).model === "workboat", "unknown kind → workboat");
  ok(hash01("v1") === hash01("v1") && hash01("v1") !== hash01("v2"), "stable hash");
  return "OK ship_fleet";
}
