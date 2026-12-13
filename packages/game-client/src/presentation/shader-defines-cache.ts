import type { Material } from '@babylonjs/core/Materials/material.js';
import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';

type DefinesWithKeys = MaterialDefines & Record<string, unknown>;
type DefineValue = string | number | boolean;
type Source = { keys: string[]; values: DefineValue[]; text: string };
const serialize = MaterialDefines.prototype.toString;

export function createShaderDefineReuse() {
  const sources = new Map<number, Source>();
  const values: DefineValue[] = [];
  const stats = { hits: 0, misses: 0 };
  let reading = false;
  let active = true;

  function cachedDefines(this: MaterialDefines): string {
    const defines = this as DefinesWithKeys;
    const keys = defines['_keys'];
    // Babylon 7.54 calls this from StandardMaterial after preparing all defines.
    if (!active || !Array.isArray(keys) || reading) return serialize.call(this);
    reading = true;
    try {
      let hash = keys.length;
      for (let index = 0; index < keys.length; index++) {
        const key = keys[index] as string;
        const raw = defines[key];
        const value = typeof raw === 'string' || typeof raw === 'number' ? raw : Boolean(raw);
        const bits = typeof value === 'string' ? value.length * 31 + (value.charCodeAt(0) | 0)
          : Number(value) | 0;
        values[index] = value;
        hash = Math.imul(hash ^ (key.length * 31 + bits), 16777619);
      }
      const source = sources.get(hash);
      // The digest only narrows lookup. Validate every key and value, including order.
      if (source && source.keys.length === keys.length) {
        let index = 0;
        while (index < keys.length && source.keys[index] === keys[index] &&
          Object.is(source.values[index], values[index])) index++;
        if (index === keys.length) {
          stats.hits++;
          return source.text;
        }
      }
      stats.misses++;
      const text = serialize.call(this);
      if (!source && sources.size === 64) sources.delete(sources.keys().next().value!);
      sources.set(hash, { keys: keys.slice(), values: values.slice(0, keys.length), text });
      return text;
    } finally {
      reading = false;
    }
  }

  const resolve: Material['customShaderNameResolve'] = (shaderName, _uniforms, _buffers, _samplers, defines) => {
    if (active && defines instanceof MaterialDefines && defines.toString === serialize &&
      Object.isExtensible(defines) && !Object.hasOwn(defines, 'toString')) {
      Object.defineProperty(defines, 'toString', { value: cachedDefines, configurable: true, writable: true });
    }
    return shaderName;
  };
  return {
    resolve,
    stats,
    clear() {
      active = false;
      sources.clear();
      values.length = 0;
    },
  };
}
