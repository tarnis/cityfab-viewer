// Shops behind storefront glass (signage SG3, detail/signage_design.md; by business since SI2,
// detail/shop_interiors_design.md — Matthew: "they should be somewhat representative of the business"). The
// interior-mapping trick of interior_shader.js with a shop instead of a room: the ray through a storefront pane
// goes into a box as wide as the pane, 6–11 m deep, floor at the pane's foot, ceiling above its head. Each pane's
// kind (module_05 shop_kinds.py, packed in TEXCOORD_1.x: 4 + (a·12 + b)/300; a pane picks a or b by its cell) sets
// the walls, floor, light and one mid-depth furniture plane (a cut-out the walls show around, so it moves with the
// camera): 1 cafe, 2 restaurant, 3 apparel, 4 boutique, 5 jewelry, 6 salon, 7 office, 8 grocery (the old shelves),
// 9 gallery, 10 fitness, 11 vacant. Open by kind on u_hour (cafe 6–18, restaurant 11–23, office 8–18, the rest
// 10–21; vacant never); a viewer without u_hour (< 0) keeps u_shop for all. GLSL only, spliced into
// building_glsl.js (needs bw_hash); no engine names.

export const SHOP = `
float bw_shopKind(float flag, vec3 cell) {
  float v = floor((flag - 4.0) * 300.0 + 0.5), a = floor(v / 12.0), b = v - 12.0 * a;
  if (a < 0.5) return 8.0;                                           // no kind packed: the old shelves
  return (b > 0.5 && bw_hash(cell + 9.1) < 0.45) ? b : a;
}
float bw_open(float kind) {
  if (u_hour < 0.0) return u_shop;
  if (kind > 10.5) return 0.0;
  vec2 h = kind < 1.5 ? vec2(6.0, 18.0) : kind < 2.5 ? vec2(11.0, 23.0) : abs(kind - 7.0) < 0.5 ? vec2(8.0, 18.0) : vec2(10.0, 21.0);
  return smoothstep(h.x - 0.17, h.x, u_hour) * (1.0 - smoothstep(h.y, h.y + 0.17, u_hour));
}
vec3 bw_light(float kind) {                                          // ceiling light colour × strength
  if (kind < 2.5) return vec3(2.6, 2.1, 1.5);                        // cafe, restaurant: warm
  if (abs(kind - 7.0) < 0.5) return vec3(2.9, 3.0, 3.2);             // office: cool
  if (abs(kind - 5.0) < 0.5) return vec3(1.6, 1.5, 1.4);             // jewelry: dim room, bright cases
  return vec3(3.0, 2.9, 2.7);
}
vec4 bw_furniture(float kind, float x, float y, vec3 cell) {         // x along (m), y above the floor (m)
  float rx = fract(x / 1.7), wood = 0.55 + 0.3 * bw_hash(cell + floor(x / 1.7));
  if (kind < 1.5) {                                                  // cafe: counter + pastry case
    if (y < 1.0) return vec4(vec3(0.36, 0.22, 0.12) * wood, 1.0);
    if (y < 1.35) return vec4(vec3(1.4, 1.3, 1.0), step(0.1, rx));
    return vec4(0.0);
  }
  if (kind < 2.5) {                                                  // restaurant: tables and chairs
    float t = step(0.2, rx) * step(rx, 0.75);
    if (y < 0.72 && y > 0.66) return vec4(vec3(0.30, 0.18, 0.10), t);
    if (y < 0.66) return vec4(vec3(0.12), t * step(abs(rx - 0.47), 0.04) + step(rx, 0.12) * step(y, 0.95));
    return vec4(0.0);
  }
  if (kind < 3.5 || abs(kind - 4.0) < 0.5)                           // apparel / boutique: a centre table
    return y < 0.85 ? vec4(vec3(0.78, 0.74, 0.68), step(0.35, fract(x / 5.0)) * step(fract(x / 5.0), 0.65)) : vec4(0.0);
  if (abs(kind - 5.0) < 0.5)                                         // jewelry: lit glass cases
    return y < 0.95 ? vec4(y > 0.85 ? vec3(3.0, 2.9, 2.6) : vec3(0.10, 0.10, 0.12), step(0.08, rx)) : vec4(0.0);
  if (abs(kind - 6.0) < 0.5)                                         // salon: chairs
    return y < 1.15 ? vec4(vec3(0.08), step(0.3, rx) * step(rx, 0.6) * step(abs(y - 0.6), 0.55)) : vec4(0.0);
  if (abs(kind - 7.0) < 0.5) {                                       // office: desks with screens
    float d = step(0.1, rx) * step(rx, 0.8);
    if (y < 0.75) return vec4(vec3(0.55, 0.53, 0.50), d * step(0.7, y) + d * step(abs(rx - 0.15), 0.03));
    if (y < 1.15 && abs(rx - 0.45) < 0.14) return vec4(vec3(0.25, 0.45, 0.85), 1.0);
    return vec4(0.0);
  }
  if (abs(kind - 10.0) < 0.5)                                        // fitness: equipment
    return y < 1.3 ? vec4(vec3(0.10), step(0.6, bw_hash(cell + floor(x / 1.2) + 3.7)) * step(abs(fract(x / 1.2) - 0.5), 0.3)) : vec4(0.0);
  return vec4(0.0);                                                  // grocery, gallery, vacant: none
}
vec3 bw_backwall(float kind, vec2 h, float yF, vec3 cell) {          // h = (along, height)
  float y = h.y - yF;
  if (abs(kind - 8.0) < 0.5) {                                       // grocery: shelves of goods (SG3)
    float row = floor(y / 0.45), across = floor(h.x / 0.35), shelf = step(0.88, fract(y / 0.45));
    vec3 goods = vec3(bw_hash(cell + vec3(across, row, 1.0)), bw_hash(cell + vec3(across, row, 2.0)), bw_hash(cell + vec3(across, row, 3.0)));
    vec3 c = mix(vec3(0.82, 0.81, 0.78), 0.25 + 0.6 * goods, step(0.25, bw_hash(cell + vec3(across, row, 4.0))) * step(y, 2.2));
    return mix(c, vec3(0.35), shelf);
  }
  if (kind < 1.5) return mix(vec3(0.20, 0.16, 0.12), vec3(0.95, 0.92, 0.85), step(1.7, y) * step(y, 2.4) * step(0.2, fract(h.x / 3.0)));   // menu board
  if (kind < 2.5) return mix(vec3(0.18, 0.12, 0.09), vec3(0.6, 0.45, 0.25) * (0.5 + bw_hash(cell + floor(h.x / 0.25))), step(1.1, y) * step(y, 2.1) * step(0.5, fract(y / 0.33)));   // bar bottles
  if (abs(kind - 5.0) < 0.5) return vec3(0.10, 0.09, 0.11);          // jewelry: dark
  if (abs(kind - 9.0) < 0.5) {                                       // gallery: framed pieces on white
    float f = fract(h.x / 2.6), k = floor(h.x / 2.6);
    return mix(vec3(0.92), vec3(bw_hash(cell + k), bw_hash(cell + k + 1.0), 0.5), step(0.25, f) * step(f, 0.75) * step(1.1, y) * step(y, 2.0));
  }
  if (abs(kind - 10.0) < 0.5) return vec3(0.55, 0.62, 0.68);         // fitness: mirror wall
  if (abs(kind - 11.0) < 0.5) return vec3(0.35, 0.34, 0.32);         // vacant
  return vec3(0.86, 0.85, 0.82);
}
vec3 bw_sidewall(float kind, vec2 h, float yF, vec3 cell) {
  float y = h.y - yF;
  if (kind > 2.5 && kind < 4.5 && y > 0.9 && y < 1.9) {              // apparel: hanging clothes; boutique: shelves
    float slot = floor(h.x / 0.12);
    vec3 c = vec3(bw_hash(cell + slot), bw_hash(cell + slot + 1.0), bw_hash(cell + slot + 2.0));
    return 0.25 + 0.6 * c * (kind < 3.5 ? 1.0 : step(0.5, fract(y / 0.3)));
  }
  if (abs(kind - 6.0) < 0.5 && y > 1.0 && y < 2.0 && fract(h.x / 1.6) > 0.25) return vec3(0.75, 0.80, 0.85);   // salon mirrors
  return kind < 2.5 ? vec3(0.45, 0.30, 0.20) : vec3(0.80, 0.79, 0.76) * 0.75;
}
vec3 bw_shop(vec3 p, vec3 eye, vec3 ctr, vec3 dPdu, vec3 dPdv, vec3 cell, float kind) {
  vec3 n = normalize(cross(dPdu, dPdv));
  vec3 dir = normalize(p - eye);
  if (dot(dir, n) < 0.0) n = -n;                                     // n points into the shop
  vec3 t = cross(vec3(0.0, 1.0, 0.0), n);
  if (length(t) < 1e-3) return vec3(0.0);
  t = normalize(t);
  vec3 r = vec3(dot(dir, t), dir.y, max(dot(dir, n), 1e-3));          // along, up, in
  vec3 o = vec3(dot(p, t), p.y, 0.0);
  float w = max(length(dPdu.xz), length(dPdv.xz)), h = max(abs(dPdv.y), abs(dPdu.y));
  float depth = 6.0 + 5.0 * bw_hash(cell + 1.3);
  float sL = dot(ctr, t) - 0.5 * w - 0.6, sR = dot(ctr, t) + 0.5 * w + 0.6;
  float yF = ctr.y - 0.5 * h - 0.05, yC = ctr.y + 0.5 * h + 0.7;
  float tB = depth / r.z;
  float tS = r.x > 0.0 ? (sR - o.x) / r.x : (sL - o.x) / min(r.x, -1e-4);
  float tY = r.y > 0.0 ? (yC - o.y) / r.y : (yF - o.y) / min(r.y, -1e-4);
  float th = min(tB, min(tS, tY));
  vec3 hit = o + r * th;
  vec3 L = bw_light(kind), col;
  if (th == tY && r.y > 0.0) {                                       // ceiling: lights in a grid
    vec2 g = fract(vec2(hit.x / 2.4, hit.z / 2.4));
    float panel = (abs(kind - 5.0) < 0.5 || kind < 2.5) ? step(length(g - 0.5), 0.12)   // pendants / spots
                : step(0.25, g.x) * step(g.x, 0.75) * step(0.3, g.y) * step(g.y, 0.7);
    col = mix(vec3(0.72), L, panel);
  } else if (th == tY) {                                             // floor
    vec2 g = abs(fract(vec2(hit.x, hit.z) / 0.6) - 0.5);
    col = kind < 4.5 ? vec3(0.42, 0.29, 0.18) * (0.85 + 0.15 * step(0.45, fract(hit.x / 0.18)))   // wood boards
        : abs(kind - 10.0) < 0.5 ? vec3(0.12) : vec3(0.62, 0.60, 0.56) * (0.85 + 0.15 * step(0.46, max(g.x, g.y)));
  } else if (th == tS) {
    col = bw_sidewall(kind, vec2(hit.z, hit.y), yF, cell);
  } else {
    col = bw_backwall(kind, vec2(hit.x, hit.y), yF, cell);
  }
  float tF = 0.45 * depth / r.z;                                     // the furniture plane, in front of what was hit
  if (tF < th) {
    vec3 f = o + r * tF;
    vec4 fu = bw_furniture(kind, f.x, f.y - yF, cell);
    if (fu.a > 0.5) { col = fu.rgb; th = tF; }
  }
  float fall = 1.0 / (1.0 + 0.02 * th * th);                         // deeper = a little dimmer
  float lit = abs(kind - 11.0) < 0.5 ? 0.15 : dot(L, vec3(0.33)) / 3.0;
  return col * fall * lit * (0.9 + 0.2 * bw_hash(cell + 5.5));
}`;

export const SHOP_OPEN_H = 7, SHOP_CLOSE_H = 21;                   // u_shop (viewers without u_hour)

/** u_shop for a clock time (hours 0–24): 1 while open, 10-minute ramps at opening and closing. */
export function shopOpen(hours) {
  const ramp = (a, x) => Math.min(Math.max((x - a) / (10 / 60), 0), 1);
  return ramp(SHOP_OPEN_H - 10 / 60, hours) * (1 - ramp(SHOP_CLOSE_H, hours));
}
