// Buildings on the page: click one → its id (each building is its own tile,
// buildings/building_<id>.glb, so the id is in the tile's content URI), a box marks it;
// select(id) jumps the camera to it. A click is a press + release without a drag.
import * as THREE from "three";

const BID = /building_(.+?)\.glb/;
const DRAG_PX = 5;

export const bidFromUri = (uri) => decodeURIComponent(uri || "").match(BID)?.[1] ?? null;

export class BuildingPicker {
  constructor(city, camera, controls, scene, dom, onPick) {
    Object.assign(this, { city, camera, controls, scene, onPick });
    this.ray = new THREE.Raycaster();
    this.box = null;
    let down = null;
    dom.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
    dom.addEventListener("pointerup", (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < DRAG_PX) this.click(e, dom);
      down = null;
    });
  }

  click(e, dom) {
    const r = dom.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1,
                                             -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    for (const hit of this.ray.intersectObject(this.city.group, true)) {
      const bid = bidFromUri(hit.object.userData.tile?.content?.uri);
      if (bid) { this.mark(bid); this.onPick(bid); return; }
    }
  }

  tileOf(bid) {
    let found = null;
    this.city.traverse((t) => { if (!found && bidFromUri(t.content?.uri) === bid) found = t; return !!found; });
    return found;
  }

  /** World-space box of a building's tile (its model when loaded, else its bounding volume). */
  boxOf(tile) {
    const model = tile.engineData?.scene;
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
    const b = this.boxOf(tile);
    this.box = new THREE.Box3Helper(b, 0x2f6fde);
    this.scene.add(this.box);
    return b;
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
