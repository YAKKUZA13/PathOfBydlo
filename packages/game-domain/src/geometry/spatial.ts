import { SpatialHashXZ, type SpatialItemXZ } from '@voxkera/engine-terrain';

export type SpatialItem = SpatialItemXZ;

/** Game alias for the renderer-independent, bounded and deterministic broadphase. */
export class SpatialHash<T extends SpatialItem> extends SpatialHashXZ<T> {}
