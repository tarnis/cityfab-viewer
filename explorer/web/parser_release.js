// Frees each loaded tile's glTF parser (Matthew 2026-12-30: the live page went "Out of Memory" sitting over the
// Heights). 3DTilesRendererJS 0.5.5 keeps the whole GLTFLoader result on the tile (tile.engineData.metadata), parser
// included, and the parser's cache still holds every geometry and texture the tile decoded — also the duplicates
// SharedGeometryPlugin / SharedTexturePlugin swapped out. Every near tree cell carries the close-up botaniq models
// (tree_lod.js), so each cell kept a full decoded copy of them: the heap grew ~10 MB/s while tiles loaded (2.3 GB in
// 5 min headless). Explorer reads nothing from that metadata after load, so the parser is dropped once the model is
// in the scene.
export class ParserReleasePlugin {
  constructor() {
    this.name = "CITYFAB_PARSER_RELEASE";
    this.released = 0;
  }

  init(tiles) {
    tiles.addEventListener("load-model", ({ tile }) => this.release(tile));
  }

  release(tile) {
    const md = tile?.engineData?.metadata;
    if (!md?.parser) return;
    md.parser.cache?.removeAll?.();
    md.parser = null;
    md.scenes = md.cameras = md.animations = null;     // the tile keeps its scene in engineData.scene
    this.released++;
  }
}

/** Smoke test (selftest.html): a fake tile's parser cache is emptied and dropped. */
export function selfTest() {
  let cleared = false;
  const tile = { engineData: { metadata: { parser: { cache: { removeAll: () => { cleared = true; } } }, scenes: [1] } } };
  const p = new ParserReleasePlugin();
  p.release(tile);
  p.release({});
  if (!(cleared && tile.engineData.metadata.parser === null && p.released === 1)) throw new Error("parser_release");
  return "OK parser_release";
}
