import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';
import { describe, expect, it } from 'vitest';
import { createShaderDefineReuse } from '../src/presentation/shader-defines-cache';

class FixtureDefines extends MaterialDefines {
  LIGHT = true;
  COUNT = 2;
  VALUE = 'alpha';
}

describe('shader defines serialization', () => {
  it('matches Babylon after changes, rebuilds and resets', () => {
    const defines = new FixtureDefines();
    const stock = () => MaterialDefines.prototype.toString.call(defines);
    const cache = createShaderDefineReuse();
    defines.rebuild();
    expect(cache.resolve('default', [], [], [], defines)).toBe('default');
    expect(defines.toString()).toBe(stock());
    expect(defines.toString()).toBe(stock());
    defines.VALUE = 'beta';
    defines.COUNT = 0;
    defines.LIGHT = false;
    expect(defines.toString()).toBe(stock());
    Object.assign(defines, { NEW_FLAG: true });
    defines.rebuild();
    expect(defines.toString()).toBe(stock());
    expect(defines.toString()).not.toContain('toString');
    defines.reset();
    expect(defines.toString()).toBe(stock());
    const previousHits = cache.stats.hits;
    const another = new FixtureDefines();
    another.rebuild();
    cache.resolve('default', [], [], [], another);
    expect(another.toString()).toBe(MaterialDefines.prototype.toString.call(another));
    expect(cache.stats.hits).toBe(previousHits + 1);
    // Same hash, different string. A hash hit must not reuse incorrect shader source.
    another.VALUE = 'amber';
    expect(another.toString()).toBe(MaterialDefines.prototype.toString.call(another));
    another.VALUE = 'alpha';
    expect(another.toString()).toBe(MaterialDefines.prototype.toString.call(another));
    expect(cache.stats.hits).toBe(previousHits + 1);
    const sealed = new FixtureDefines();
    sealed.rebuild();
    Object.preventExtensions(sealed);
    expect(cache.resolve('default', [], [], [], sealed)).toBe('default');
    expect(sealed.toString).toBe(MaterialDefines.prototype.toString);
    cache.clear();
    another.toString();
    expect(cache.stats.hits).toBe(previousHits + 1);
  });
});
