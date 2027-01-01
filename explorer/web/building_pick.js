// Buildings on the page: click one → its id, a box marks it; select(id) jumps the camera to it.
// Two tile layouts (step 5): one tile per building (buildings/building_<id>.glb, the id is in the
// URI), or batched per block (WA3: buildings/block_<i>_<j>.glb + buildings/blocks.json — each
// vertex's TEXCOORD_1.y is the building's index + 1 in its block; the index holds the ids and
// each building's box in the block's glTF frame). A click is a press + release without a drag.
import * as THREE from "three";
import { toWorld } from "./geo_frame.js";

const BID = /building_(.+?)\.glb/;
const BLOCK = /buildings\/(block_[^/]+?)\.glb/;
const DRAG_PX = 5;

export const bidFromUri = (uri) => decodeURIComponent(uri || "").match(BID)?.[1] ?? null;
const blockOf = (uri) => decodeURIComponent(uri || "").match(BLOCK)?.[1] ?? null;

/** blocks.json beside the tileset's buildings, or null (one tile per building). */
export async function loadBlocks(base) {
  return fetch(`${base}buildings/blocks.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
}

export class BuildingPicker {
  constructor(city, camera, controls, scene, dom, onPick, blocks = null) {
    Object.assign(this, { city, camera, controls, scene, onPick });
    this.ray = new THREE.Raycaster();
    this.box = null;
    this.setBlocks(blocks);
    let down = null;
    dom.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
    dom.addEventListener("pointerup", (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < DRAG_PX) this.click(e, dom);
      down = null;
    });
  }

  setBlocks(doc) {
    this.blocks = doc?.blocks ?? null;
    this.where = new Map();                          // building id → [block name, index]
    for (const [name, b] of Object.entries(this.blocks ?? {})) b.ids.forEach((id, k) => this.where.set(id, [name, k]));
  }

  /** Every building id the tileset holds (batched), or null. */
  ids() { return this.blocks ? [...this.where.keys()].sort() : null; }

  bidOfHit(hit) {
    const uri = hit.object.userData.tile?.content?.uri;
    const block = blockOf(uri);
    if (!block) return bidFromUri(uri);
    const uv1 = hit.object.geometry.attributes.uv1;
    const k = uv1 && hit.face ? Math.round(uv1.getY(hit.face.a)) - 1 : -1;
    return this.blocks?.[block]?.ids[k] ?? null;
  }

  click(e, dom) {
    const r = dom.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1,
                                             -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    for (const hit of this.ray.intersectObject(this.city.group, true)) {
      const bid = this.bidOfHit(hit);
      if (bid) { this.mark(bid); this.onPick(bid); return; }
    }
  }

  tileOf(bid) {
    const name = this.where.get(bid)?.[0];
    const match = name ? (t) => blockOf(t.content?.uri) === name : (t) => bidFromUri(t.content?.uri) === bid;
    let found = null;
    this.city.traverse((t) => { if (!found && match(t)) found = t; return !!found; });
    return found;
  }

  /** World-space box of a building: its own box in a loaded block, its model, else its tile's volume. */
  boxOf(tile, bid) {
    const model = tile.engineData?.scene;
    const at = this.where.get(bid);
    if (model && at) {
      const b = this.blocks[at[0]].box[at[1]];
      model.updateMatrixWorld(true);
      return new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])).applyMatrix4(model.matrixWorld);
    }
    if (model) return new THREE.Box3().setFromObject(model);
    const s = new THREE.Sphere();
    tile.engineData?.boundingVolume?.getSphere(s);
    s.applyMatrix4(this.city.group.matrixWorld);
    return s.getBoundingBox(new THREE.Box3());
  }

  mark(bid) {
    const tile = this.tileOf(bid);
    if (this.box) { this.scene.remove(this.box); this.box.geometry.dispose(); this.box = null; }
    if (!tile) return null;
    const b = this.boxOf(tile, bid);
    this.box = new THREE.Box3Helper(b, 0x2f6fde);
    this.scene.add(this.box);
    return b;
  }

  /** ?building=<id>[&from=lat,lon]: once the frame is ready, look at a batched building from `from` (8 m up;
   *  e.g. its Street View photo's spot) or from the south-west; mark it when its block has loaded. */
  goTo(bid, from) {
    const at = this.where.get(bid);
    if (!at) return false;
    const [lon, lat, h, height] = this.blocks[at[0]].ll[at[1]];
    const c = toWorld(this.city, lon, lat, h + height / 2);
    const eye = from ? toWorld(this.city, from[1], from[0], h + 8) : c.clone().add(new THREE.Vector3(-40, 30, 40));
    this.controls.target.copy(c);
    this.camera.position.copy(eye);
    this.controls.update();
    const tile = this.tileOf(bid);
    const tryMark = () => { if (tile?.engineData?.scene) { this.mark(bid); return true; } return false; };
    if (!tryMark()) { const t = setInterval(() => { if (tryMark()) clearInterval(t); }, 1000); }
    return true;
  }

  /** Mark the building and put the camera on it (from the south-west, looking down 25°). */
  select(bid) {
    const b = this.mark(bid);
    if (!b) return false;
    const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()).length();
    const d = Math.max(60, size * 2.5);
    this.controls.target.copy(c);
    this.camera.position.set(c.x - d * 0.6, c.y + d * 0.45, c.z + d * 0.6);
    this.controls.update();
    return true;
  }
}
