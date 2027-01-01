// Close-up trees (CityFab2/trees/trees_design.md § Close-up LOD; Matthew: "The trees need a close up lod"). Step 5
// writes every impostor tree's 3D model into the same near tile with the same instance order (nodes
// `<tree>_imp` and `<tree>_near`). Tree by tree, within CLOSE_M of the camera the 3D model shows (and casts a
// shadow); beyond it the impostor. Each InstancedMesh keeps its full instance list; the shown subset is packed
// to the front and `count` set, a few times a second or when the camera moves.
import * as THREE from "three";

const CLOSE_M = 40;            // 3D model inside this distance (80 → 40, 2026-12-30: past ~40 m its leaves thin out) …
const HYST_M = 6;              // … with this much hysteresis, so a tree at the edge doesn't flicker
const EVERY_FRAMES = 6;
const MOVE_M = 2;

export class TreeLod {
  constructor(camera) {
    this.camera = camera;
    this.pairs = new Map();          // tile scene → [{imp: [meshes], model: [meshes], near: Uint8Array, mats: Map}]
    this.frame = 0;
    this.last = new THREE.Vector3(Infinity, 0, 0);
    this.counts = { pairs: 0, close: 0 };
  }

  attach(tiles) {
    tiles.addEventListener("load-model", ({ scene }) => this.add(scene));
    tiles.addEventListener("dispose-model", ({ scene }) => this.pairs.delete(scene));
    return this;
  }

  add(scene) {
    const byTree = new Map();
    scene.traverse((o) => {
      const m = /^(.*)_(imp|near)(_\d+)?$/.exec(o.name || "");   // GLTFLoader makes repeated names unique: _1, _2
      if (!m) return;
      const g = byTree.get(m[1]) ?? { imp: new Set(), model: new Set() };
      o.traverse((c) => { if (c.isInstancedMesh) (m[2] === "imp" ? g.imp : g.model).add(c); });
      byTree.set(m[1], g);
    });
    const list = [];
    for (const sets of byTree.values()) {
      const g = { imp: [...sets.imp], model: [...sets.model] };
      if (!g.imp.length || !g.model.length) continue;
      const n = g.imp[0].count;
      if (g.model.some((x) => x.count !== n)) continue;            // not the same instance list: leave as is
      const mats = new Map([...g.imp, ...g.model].map((x) => {
        x.computeBoundingSphere();                                   // over all instances, before any packing
        x.frustumCulled = true;
        return [x, x.instanceMatrix.array.slice()];
      }));
      g.model.forEach((x) => { x.count = 0; x.visible = false; });
      list.push({ ...g, n, near: new Uint8Array(n), mats });
    }
    if (list.length) this.pairs.set(scene, list);
  }

  update() {
    const cam = this.camera.position;
    if (++this.frame % EVERY_FRAMES && cam.distanceTo(this.last) < MOVE_M) return;
    this.last.copy(cam);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    let pairs = 0, close = 0;
    for (const [scene, list] of this.pairs) {
      if (!scene.parent) continue;                                   // tile not shown
      for (const g of list) {
        pairs++;
        const src = g.mats.get(g.imp[0]);
        let changed = false;
        for (let i = 0; i < g.n; i++) {
          p.setFromMatrixPosition(m.fromArray(src, i * 16)).applyMatrix4(g.imp[0].matrixWorld);
          const d = p.distanceTo(cam), was = g.near[i];
          const now = was ? d < CLOSE_M + HYST_M : d < CLOSE_M - HYST_M;
          if (now !== Boolean(was)) { g.near[i] = now ? 1 : 0; changed = true; }
          close += g.near[i];
        }
        if (changed) this.pack(g);
      }
    }
    this.counts = { pairs, close };
  }

  pack(g) {
    for (const [meshes, want] of [[g.model, 1], [g.imp, 0]]) {
      for (const x of meshes) {
        const src = g.mats.get(x), dst = x.instanceMatrix.array;
        let k = 0;
        for (let i = 0; i < g.n; i++) if (g.near[i] === want) dst.set(src.subarray(i * 16, i * 16 + 16), 16 * k++);
        x.count = k;
        x.visible = k > 0;
        x.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

/** Smoke test (selftest.html): one impostor + a two-part 3D model, 3 trees at 0 / 50 / 200 m. */
export function selfTest() {
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const mk = (name) => {
    const x = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), 3);
    x.name = name;
    [0, 30, 200].forEach((d, i) => x.setMatrixAt(i, new THREE.Matrix4().makeTranslation(d, 0, 0)));
    return x;
  };
  const root = new THREE.Group(), tile = new THREE.Group(), model = new THREE.Group();
  model.name = "oak_v0_near";
  model.add(mk("bark"), mk("leaves"));
  const imp = mk("oak_v0_imp"), prop = mk("pole_v0_near");      // a prop with no impostor stays untouched
  tile.add(imp, model, prop);
  root.add(tile);
  root.updateMatrixWorld(true);
  const cam = new THREE.PerspectiveCamera();
  const lod = new TreeLod(cam);
  lod.add(tile);
  lod.update();
  const ok1 = model.children.every((x) => x.count === 2 && x.visible) && imp.count === 1 && prop.count === 3;
  const e = new THREE.Matrix4().fromArray(imp.instanceMatrix.array, 0);
  const ok2 = new THREE.Vector3().setFromMatrixPosition(e).x === 200;      // the far tree is the impostor left
  cam.position.set(1000, 0, 0);
  lod.update();
  const ok3 = model.children.every((x) => x.count === 0 && !x.visible) && imp.count === 3;
  if (!(ok1 && ok2 && ok3)) throw new Error(`tree_lod: ${ok1} ${ok2} ${ok3}`);
  return "OK tree_lod";
}
