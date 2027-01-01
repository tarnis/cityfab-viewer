// Modelled shop rooms behind storefront glass (detail/shop_interiors_design.md SI3): the ray through the glass is
// followed into a 6 × 3 × 8 m box and looked up in the baked atlas (assets/shops/rooms.webp, tools/shop_library):
// an 8 × 8 sheet, room r's shell | mid | front at cells 3r … 3r + 2, premultiplied. The bake camera stood c metres in front of the glass
// with the opening filling its frame, so a room point (x, y, z) lies at the centre + (offset) · c / (c + z). The mid
// and front furniture are flat cut-outs at their own depths, so they slide against the room as the camera moves.
// `at` = where the glass is hit: (metres along the shop, metres above its floor), x to the right seen from the
// street; `shop` = the shop's (width, height) in metres, stretched onto the room. GLSL only; no engine names.
// bw_modelledShop = a storefront pane in a building: `shop` = step 5's _SHOP (module_05_tiles/shop_rooms.py: metres along
// the shop, metres above its floor, width + 100 · version, height), flag = its kind (shop_kinds.encode), open by that
// kind's hours (shop_shader.js bw_open, spliced in before this). Plane depths per kind: kept equal to rooms.json by
// tools/shop_library/build_library.py.

export const SHOP_ROOM = `
const vec3 BW_ROOM = vec3(6.0, 3.0, 8.0);
const float BW_MID[10] = float[10](4.5, 4.2, 4.3, 4.4, 4.2, 4.4, 4.1, 4.3, 4.5, 4.4);
const float BW_FRONT[10] = float[10](1.7, 1.6, 1.1, 1.4, 0.9, 1.5, 1.5, 1.5, 1.5, 1.5);
vec4 bw_roomCell(sampler2D atlas, vec3 q, float cell, vec2 gx, vec2 gy) {
  vec2 uv = 0.5 + (q.xy / BW_ROOM.xy - 0.5) * 8.0 / (8.0 + q.z);
  uv = clamp(uv, 0.002, 0.998);                                      // stay off the neighbouring cell
  vec2 at = vec2(mod(cell, 8.0), 7.0 - floor(cell / 8.0));           // image row 0 = top
  return textureGrad(atlas, (at + uv) / 8.0, gx / 8.0, gy / 8.0);
}
vec3 bw_shopRoom(sampler2D atlas, float room, vec2 planes, vec3 p, vec3 eye, vec2 at, vec2 shop) {
  vec3 n = cross(dFdx(p), dFdy(p)), dir = normalize(p - eye);
  if (dot(n, n) < 1e-20) return vec3(0.0);                           // glass seen edge-on: no normal (a NaN would blacken the glow)
  n = normalize(n);
  if (dot(dir, n) < 0.0) n = -n;                                     // into the shop
  vec3 t = cross(n, vec3(0.0, 1.0, 0.0));
  if (length(t) < 1e-3) return vec3(0.0);
  vec2 k = BW_ROOM.xy / shop;
  vec3 o = vec3(clamp(at * k, vec2(0.0), BW_ROOM.xy), 0.0);
  vec3 r = vec3(dot(dir, normalize(t)) * k.x, dir.y * k.y, max(dot(dir, n), 1e-3));
  vec2 gx = 0.6 * dFdx(at) / shop, gy = 0.6 * dFdy(at) / shop;       // mip level from the glass: no seams at the corners
                                                                     // (0.6: the room is baked smaller the deeper it lies)
  vec3 wall = mix(-o, BW_ROOM - o, step(0.0, r)) / (abs(r) + 1e-6) * sign(r + 1e-9);
  float th = min(wall.x, min(wall.y, wall.z));
  vec3 col = bw_roomCell(atlas, o + r * th, 3.0 * room, gx, gy).rgb;
  for (int i = 0; i < 2; i++) {                                      // mid, then front, over what is behind
    float tz = (i == 0 ? planes.x : planes.y) / r.z;
    if (tz < th) {
      vec4 c = bw_roomCell(atlas, o + r * tz, 3.0 * room + float(i + 1), gx, gy);
      col = c.rgb + col * (1.0 - c.a);
    }
  }
  return col;
}`;

export const SHOP_FRONT = `
void bw_modelledShop(sampler2D atlas, vec3 p, vec3 eye, vec4 shop, float flag, inout vec3 diffuse, inout vec3 emissive) {
  float kind = floor(floor((flag - 4.0) * 300.0 + 0.5) / 12.0), open = bw_open(kind);
  diffuse = mix(diffuse, vec3(0.02), 0.55 + 0.35 * u_night);
  if (open <= 0.01 || kind < 0.5 || kind > 10.5) return;             // closed or vacant: dark glass
  int k = int(kind) - 1;
  float version = floor(shop.z / 100.0);
  vec3 inside = bw_shopRoom(atlas, 2.0 * float(k) + version, vec2(BW_MID[k], BW_FRONT[k]), p, eye, shop.xy,
                            vec2(shop.z - 100.0 * version, shop.w));
  emissive += inside * open * (0.5 + 1.0 * u_night);                 // dimmer by day, bright after dusk
}`;
