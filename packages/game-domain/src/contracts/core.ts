/**
 * Core identifiers and value types shared by every ARPG package.
 *
 * Coordinate system (matches Voxkera CharacterRecipeV1 and COMBAT_SYSTEM §2.1):
 *   +X = right, +Y = up, +Z = forward.
 * All gameplay is computed on XZ; Y is derived from the walkable floor.
 *
 * Determinism rules: no `Math.random`, no `Date.now` for combat timing, all
 * comparisons use explicit epsilon/quantization helpers from `math/vec`.
 */

export type EntityId = string;
/** Integer tick >= 0 at SIM_HZ (default 60). */
export type Tick = number;

export const DAMAGE_TYPES = [
  'physical',
  'fire',
  'cold',
  'lightning',
  'chaos',
  'blood',
  'abyss',
  'nature',
] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export type Faction = 'player' | 'enemy' | 'neutral';

export type EntityKind =
  | 'player'
  | 'mob'
  | 'boss'
  | 'summon'
  | 'projectile'
  | 'destructible'
  | 'effect';

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const vec2 = (x: number, z: number): Vec2 => ({ x, z });
export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export const ZERO2: Vec2 = Object.freeze({ x: 0, z: 0 });

export const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** Quantize for stable comparisons/serialization (1e-4 world units). */
export const QUANT = 1e-4;
export function quantize(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const q = Math.round(v / QUANT) * QUANT;
  // Normalize -0 to 0 so canonical JSON and hashes are stable.
  return q === 0 ? 0 : q;
}

export function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

/** Move `current` toward `target` by at most `maxDelta` (per-axis safe). */
export function approach(current: number, target: number, maxDelta: number): number {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
}

export const v2Length = (v: Vec2): number => Math.hypot(v.x, v.z);
export const v2LengthSq = (v: Vec2): number => v.x * v.x + v.z * v.z;
export const v2Distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
export const v2DistanceSq = (a: Vec2, b: Vec2): number => {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
};

export function v2Add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, z: a.z + b.z };
}

export function v2Sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, z: a.z - b.z };
}

export function v2Scale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, z: v.z * s };
}

export function v2Dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.z * b.z;
}

export function v2Normalize(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.z);
  if (!Number.isFinite(len) || len < 1e-9) return ZERO2;
  return { x: v.x / len, z: v.z / len };
}

/** Clamp a requested move vector to length <= 1 (input sanitization). */
export function clampMoveIntent(v: Vec2): Vec2 {
  if (!Number.isFinite(v.x) || !Number.isFinite(v.z)) return ZERO2;
  const len = Math.hypot(v.x, v.z);
  if (len <= 1) return len < 1e-9 ? ZERO2 : { x: v.x, z: v.z };
  return { x: v.x / len, z: v.z / len };
}

export function v2FromAngle(radians: number): Vec2 {
  return { x: Math.sin(radians), z: Math.cos(radians) };
}

export function v2Angle(v: Vec2): number {
  return Math.atan2(v.x, v.z);
}

/** Unsigned angle between two XZ directions, radians in [0, PI]. */
export function angleBetween(a: Vec2, b: Vec2): number {
  const na = v2Normalize(a);
  const nb = v2Normalize(b);
  const dot = clamp(na.x * nb.x + na.z * nb.z, -1, 1);
  return Math.acos(dot);
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Rotate direction by `radians` (positive = clockwise on XZ looking down +Y). */
export function v2Rotate(v: Vec2, radians: number): Vec2 {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return { x: v.x * c + v.z * s, z: v.z * c - v.x * s };
}

export function isDamageType(v: unknown): v is DamageType {
  return typeof v === 'string' && (DAMAGE_TYPES as readonly string[]).includes(v);
}

export function emptyResistances(fill = 0): Record<DamageType, number> {
  const out = {} as Record<DamageType, number>;
  for (const t of DAMAGE_TYPES) out[t] = fill;
  return out;
}

export function roundTicks(seconds: number, hz: number): Tick {
  return Math.max(0, Math.round(seconds * hz));
}
