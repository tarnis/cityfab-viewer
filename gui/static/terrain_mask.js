// Clip Cesium's terrain (the globe) under our ground skin, so only our ground
// shows inside the build area. The outline comes from ground.json
// (asset.extras.cityfab.terrainMask, written by Module 05's terrain_mask.py,
// already pulled in 0.5 m so the skin overlaps the edge). Shared by the GUI
// Viewer and the public page.
/* global Cesium */

/** Clip the globe with the ground tileset's mask; returns the number of polygons (0 = none). */
export function applyTerrainMask(viewer, groundTileset) {
  const rings = groundTileset?.asset?.extras?.cityfab?.terrainMask ?? [];
  if (!rings.length) return 0;
  viewer.scene.globe.clippingPolygons = new Cesium.ClippingPolygonCollection({
    polygons: rings.map((r) => new Cesium.ClippingPolygon({ positions: Cesium.Cartesian3.fromDegreesArray(r.flat()) })),
  });
  return rings.length;
}

/** Show (false) or hide (true) Cesium's terrain inside the mask. */
export function setTerrainMask(viewer, on) {
  const c = viewer?.scene?.globe?.clippingPolygons;
  if (c) c.enabled = on;
}
