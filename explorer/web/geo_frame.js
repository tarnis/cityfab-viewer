// Degrees + ellipsoidal height → the page's world frame. The tilesets are drawn in a
// local frame (ReorientationPlugin: the city centre near the origin, +Y up); a tileset
// group's matrixWorld takes Earth-fixed (ECEF) coordinates into it. Valid once the
// tileset's root has loaded (frameReady).
import * as THREE from "three";
import { WGS84_ELLIPSOID } from "3d-tiles-renderer/three";

const ID = new THREE.Matrix4();

/** True once the re-orientation is in place (the group's matrix is no longer identity). */
export function frameReady(tiles) {
  return Boolean(tiles.root) && !tiles.group.matrix.equals(ID);
}

/** lon / lat in degrees, h in meters above the WGS84 ellipsoid → world Vector3. */
export function toWorld(tiles, lonDeg, latDeg, h, target = new THREE.Vector3()) {
  WGS84_ELLIPSOID.getCartographicToPosition(THREE.MathUtils.degToRad(latDeg), THREE.MathUtils.degToRad(lonDeg), h, target);
  tiles.group.updateMatrixWorld();
  return target.applyMatrix4(tiles.group.matrixWorld);
}
