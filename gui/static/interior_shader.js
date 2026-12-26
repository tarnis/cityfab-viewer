// Interior mapping for lit windows (the game-engine trick; Unreal's
// InteriorCubemap does it with a texture): the ray from the eye through a glass
// pixel continues into a box room behind the window, and the face it hits —
// back wall, side wall, floor, ceiling — is shaded procedurally with the room's
// light. Parallax comes for free; no geometry, no textures.
// Room box per window, in wall coordinates (along the wall, up, depth in):
// floor 0.9 m below the sill, ceiling 0.45 m above the head, side walls a room
// width apart with the window off-centre (per room), depth 0.8 × room width.
// Painted walls (cream / white / pale blue / sage), wood floor, white ceiling,
// a lamp under the ceiling mid-room, darker corners; blinds half-drawn in some
// rooms. GLSL only, spliced into building_glsl.js (needs bw_hash); no engine names.

export const INTERIOR = `
float bw_second(float a, float b, float c) {                        // the middle of three
  return a + b + c - min(a, min(b, c)) - max(a, max(b, c));
}
// p: glass pixel, eye: the camera, ctr: window centre, dPdu / dPdv: window edges (uv 0-1), all model
// coordinates (y up); cell: room id; light: room light colour; rw: room width, m.
vec3 bw_interior(vec3 p, vec3 eye, vec3 ctr, vec3 dPdu, vec3 dPdv, vec3 cell, vec3 light, float rw) {
  vec3 n = normalize(cross(dPdu, dPdv));
  vec3 dir = normalize(p - eye);
  if (dot(dir, n) < 0.0) n = -n;                                     // n points into the building
  vec3 t = cross(vec3(0.0, 1.0, 0.0), n);
  if (length(t) < 1e-3) return light * 0.4;                         // flat glass (skylight)
  t = normalize(t);
  vec3 r = vec3(dot(dir, t), dir.y, max(dot(dir, n), 1e-3));          // ray: along, up, in
  vec3 o = vec3(dot(p, t), p.y, 0.0);
  float winH = max(abs(dPdv.y), abs(dPdu.y));                        // window height, m
  float sL = dot(ctr, t) - rw * (0.25 + 0.5 * bw_hash(cell + 2.2)), sR = sL + rw;
  float yF = ctr.y - 0.5 * winH - 0.9, yC = ctr.y + 0.5 * winH + 0.45, depth = 0.8 * rw;
  float tB = depth / r.z;
  float tS = r.x > 0.0 ? (sR - o.x) / r.x : (sL - o.x) / min(r.x, -1e-4);
  float tY = r.y > 0.0 ? (yC - o.y) / r.y : (yF - o.y) / min(r.y, -1e-4);
  float th = min(tB, min(tS, tY));
  vec3 hit = o + r * th;
  float wt = bw_hash(cell + 6.6);
  vec3 wall = wt < 0.4 ? vec3(0.80, 0.74, 0.62) : wt < 0.7 ? vec3(0.85, 0.85, 0.83)
            : wt < 0.85 ? vec3(0.60, 0.70, 0.76) : vec3(0.64, 0.72, 0.58);
  vec3 alb = th == tY ? (r.y > 0.0 ? vec3(0.92) : vec3(0.22, 0.14, 0.09))   // ceiling / wood floor
           : th == tS ? wall * 0.7 : wall;
  vec3 lamp = vec3(0.5 * (sL + sR), yC - 0.35, 0.5 * depth) - hit;
  float lit = 0.12 + 1.6 / (1.0 + 0.45 * dot(lamp, lamp));
  float corner = bw_second(min(hit.x - sL, sR - hit.x), min(hit.y - yF, yC - hit.y), depth - hit.z);
  lit *= 0.55 + 0.45 * smoothstep(0.0, 0.7, corner);
  vec3 col = alb * light * lit;
  float blind = bw_hash(cell + 7.7) < 0.35 ? 0.15 + 0.6 * bw_hash(cell + 9.9) : 0.0;
  float f = 0.5 + (p.y - ctr.y) / max(winH, 0.1);                   // 0 sill … 1 head
  if (f > 1.0 - blind) col = vec3(0.85, 0.80, 0.70) * light * 0.75;  // blind, lit from behind
  return col;
}`;
