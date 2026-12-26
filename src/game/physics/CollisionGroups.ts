/**
 * Rapier 32-bit interaction groups:
 * High 16 bits = membership mask, low 16 bits = filter mask.
 */
export const CollisionBits = {
  GROUND: 1 << 0,
  BUILDING: 1 << 1,
  PLAYER: 1 << 2,
  VEHICLE: 1 << 3,
  TRAFFIC: 1 << 4,
  PROP: 1 << 5,
} as const;

export function packCollisionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export const WORLD_SOLID_MASK =
  CollisionBits.GROUND |
  CollisionBits.BUILDING |
  CollisionBits.PLAYER |
  CollisionBits.VEHICLE |
  CollisionBits.TRAFFIC |
  CollisionBits.PROP;

export const VEHICLE_RAY_FILTER = packCollisionGroups(
  CollisionBits.VEHICLE,
  CollisionBits.GROUND | CollisionBits.BUILDING | CollisionBits.PROP
);

export const CAMERA_RAY_FILTER = packCollisionGroups(
  CollisionBits.PROP,
  CollisionBits.GROUND | CollisionBits.BUILDING
);
