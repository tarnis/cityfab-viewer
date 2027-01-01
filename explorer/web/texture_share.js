// Shares textures across tiles: three.js loads every GLB's textures on its own, so
// the 127 buildings held ~5 copies of each library texture (744 texture objects for
// 147 files) and filled the tile cache (0.4 GB) with 25 tiles shown. Before a tile's
// resources are tracked (processTileModel runs first), each texture is swapped for
// the first one loaded from the same file (key: absolute URL + wrap + colour space).
// The loader's ResourceTracker counts references, so a shared texture is counted
// once and disposed only when its last tile unloads; the map entry then goes stale
// and is replaced on the next load.
const MAPS = ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap", "alphaMap"];

export class SharedTexturePlugin {
  constructor() {
    this.name = "CITYFAB_SHARED_TEXTURES";
    this.shared = new Map();
    this.swapped = 0;
  }

  init(tiles) {
    this.tiles = tiles;
  }

  processTileModel(scene, tile) {
    const base = new URL(tile.content?.uri ?? "", new URL(this.tiles.rootURL, location.href)).href;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        for (const k of MAPS) {
          const t = m[k];
          if (!t || !t.name) continue;
          const key = `${new URL(t.name, base).href}|${t.wrapS}|${t.wrapT}|${t.colorSpace}`;
          const have = this.shared.get(key);
          if (have && have !== t && have.source.data !== null && !have.userData.cityfabDisposed) {
            m[k] = have;
            t.dispose();
            this.swapped++;
          } else if (have !== t) {
            this.shared.set(key, t);
            t.addEventListener("dispose", () => {
              t.userData.cityfabDisposed = true;
              if (this.shared.get(key) === t) this.shared.delete(key);
            });
          }
        }
      }
    });
  }
}
