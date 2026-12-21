// Only the default development seed has a level clearing. Coordinates here
// use the same axes as the X/Z controls in the admin panel.
export const DEFAULT_MAP_SEED=11248107;

export function distanceFromClearing({x,z}) {
  // Allow for interpolation between the rotated terrain grid's 2-tile vertices
  // and for trees just outside the playable 140 x 80 rectangle.
  return Math.max(Math.abs(x)-74,Math.abs(z)-44,0);
}
