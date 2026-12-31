import { quantize } from '../contracts/core.ts';

/**
 * Canonical JSON: sorted object keys, stable numbers, no undefined.
 * Used for content hashes and immutable revision hashes.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    return quantize(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map((item) => normalize(item));
  if (typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const v = source[key];
      if (v === undefined) continue;
      out[key] = normalize(v);
    }
    return out;
  }
  return null;
}

/** FNV-1a 64-bit hash rendered as 16 hex chars. */
export function hashString(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

export function hashData(value: unknown): string {
  return hashString(canonicalJson(value));
}

export function hashCombine(...hashes: readonly string[]): string {
  return hashString(hashes.join('|'));
}

/** Short stable id helper (not cryptographic). */
export function shortId(prefix: string, ...parts: readonly (string | number)[]): string {
  return `${prefix}_${hashString(parts.join(':')).slice(0, 12)}`;
}
