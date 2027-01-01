// Tilesets for the three.js page: our city tileset (Draco + KTX2 + instancing) and our
// own globe (globe/: ETOPO + Blue Marble world, USGS 3DEP + NAIP around built cities,
// step 1f's 1 m DEM near them) — no Cesium ion. All are re-oriented to the same lat / lon, so they share
// one local frame (+Y up). Each renderer needs update() every frame.
import * as THREE from "three";
import { TilesRenderer } from "3d-tiles-renderer/three";
import { GLTFExtensionsPlugin, ReorientationPlugin } from "3d-tiles-renderer/three/plugins";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { SharedTexturePlugin } from "./texture_share.js";
import { SharedGeometryPlugin } from "./geometry_share.js";
import { ParserReleasePlugin } from "./parser_release.js";

const LIBS = "https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/";
const CACHE_GB = { min: 0.8, max: 1.0 };   // tile cache (loader default 0.3 / 0.4 GB)
const PARSE_JOBS = 6;                       // 12 → 6 (2026-12-30): fewer tiles decoding at once — lower memory peak, smoother frames while loading online

function decoders(renderer) {
  const draco = new DRACOLoader().setDecoderPath(LIBS + "draco/gltf/");
  const ktx = new KTX2Loader().setTranscoderPath(LIBS + "basis/").detectSupport(renderer);
  return { draco, ktx };
}

function shadowsOn(tiles, cast) {
  tiles.addEventListener("load-model", ({ scene }) => scene.traverse((o) => {
    if (o.isMesh) { o.castShadow = cast && !o.material?.userData?.impPatched; o.receiveShadow = true; }   // impostors: no shadow
  }));
}

/** Our tileset at `url`; latDeg / lonDeg = the frame origin; extra = more plugins (shaders). */
export function cityTiles(url, latDeg, lonDeg, renderer, camera, extra = []) {
  const { draco, ktx } = decoders(renderer);
  const tiles = new TilesRenderer(url);
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco, ktxLoader: ktx }));
  tiles.registerPlugin(new SharedTexturePlugin());
  tiles.registerPlugin(new SharedGeometryPlugin());
  tiles.registerPlugin(new ParserReleasePlugin());       // drop each tile's glTF parser cache (out-of-memory fix)
  for (const p of extra) tiles.registerPlugin(p);
  tiles.lruCache.minBytesSize = CACHE_GB.min * 2 ** 30;
  tiles.lruCache.maxBytesSize = CACHE_GB.max * 2 ** 30;
  tiles.registerPlugin(new ReorientationPlugin({ lat: THREE.MathUtils.degToRad(latDeg), lon: THREE.MathUtils.degToRad(lonDeg) }));
  tiles.errorTarget = 6;
  shadowsOn(tiles, true);
  tiles.setCamera(camera);
  tiles.setResolutionFromRenderer(camera, renderer);
  return tiles;
}

/** Our own globe (globe/compose.py: world + the built cities' region and 1 m near terrain,
 *  imagery baked into each tile); extra = more plugins (terrain mask). */
export function globeTiles(url, latDeg, lonDeg, renderer, camera, extra = []) {
  const { draco, ktx } = decoders(renderer);
  const tiles = new TilesRenderer(url);
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco, ktxLoader: ktx }));
  tiles.registerPlugin(new ParserReleasePlugin());
  for (const p of extra) tiles.registerPlugin(p);
  tiles.registerPlugin(new ReorientationPlugin({ lat: THREE.MathUtils.degToRad(latDeg), lon: THREE.MathUtils.degToRad(lonDeg) }));
  tiles.errorTarget = 12;                  // street level with the horizon in view: a few hundred tiles, not 600
  tiles.parseQueue.maxJobs = PARSE_JOBS;   // default 5 (shared with the city): the globe paged in only zoomed out
  tiles.downloadQueue.maxJobsPerOrigin = 16;   // per server (ours is one); 30 + each GLB's own texture fetches ran Windows → WSL localhost out of buffers (ERR_NO_BUFFER_SPACE)
  shadowsOn(tiles, false);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());   // aerial photo sharp at low angles (was smeared beside the skin)
  tiles.addEventListener("load-model", ({ scene }) => scene.traverse((o) => {
    if (o.material?.map) o.material.map.anisotropy = aniso;
  }));
  tiles.setCamera(camera);
  tiles.setResolutionFromRenderer(camera, renderer);
  return tiles;
}
