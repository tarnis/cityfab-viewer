// Shares instanced model geometry across cells: each tree / prop cell GLB references
// the same model buffers (instanced/models/*.bin), but three.js decodes them per GLB,
// so every cell held its own copy of every tree and prop model it uses. Before a
// tile's resources are tracked (processTileModel runs first), each geometry in an
// instanced/ tile is swapped for the first identical one already loaded. Identity:
// attribute names + counts and a sample of the position / index values (the same
// model buffer decodes to the same arrays). The loader's ResourceTracker counts
// references, so a shared geometry is disposed only when its last tile unloads; the
// map entry is dropped on that dispose.
const SAMPLES = 48;

function fingerprint(g) {
  const pos = g.attributes.position;
  if (!pos) return null;
  const parts = [Object.keys(g.attributes).sort().join(","), pos.count, g.index ? g.index.count : -1];
  const a = pos.array, step = Math.max(1, Math.floor(a.length / SAMPLES));
  for (let i = 0; i < a.length; i += step) parts.push(a[i].toFixed(4));
  if (g.index) {
    const ix = g.index.array, s = Math.max(1, Math.floor(ix.length / SAMPLES));
    for (let i = 0; i < ix.length; i += s) parts.push(ix[i]);
  }
  return parts.join("|");
}

export class SharedGeometryPlugin {
  constructor() {
    this.name = "CITYFAB_SHARED_GEOMETRY";
    this.shared = new Map();
    this.swapped = 0;
    this.swappedBytes = 0;
  }

  processTileModel(scene, tile) {
    if (!(tile.content?.uri ?? "").includes("instanced/")) return;
    scene.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const g = o.geometry, key = fingerprint(g);
      if (!key) return;
      const have = this.shared.get(key);
      if (have && have !== g && !have.userData.cityfabDisposed) {
        o.geometry = have;
        for (const k in g.attributes) this.swappedBytes += g.attributes[k].array.byteLength;
        g.dispose();
        this.swapped++;
      } else if (have !== g) {
        this.shared.set(key, g);
        g.addEventListener("dispose", () => {
          g.userData.cityfabDisposed = true;
          if (this.shared.get(key) === g) this.shared.delete(key);
        });
      }
    });
  }
}
