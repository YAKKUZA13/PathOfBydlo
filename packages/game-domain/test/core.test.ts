import { describe, expect, it } from 'vitest';
import {
  applyStatusInstance,
  canonicalJson,
  hashData,
  Rng,
  seedFromParts,
  type StatusDefinitionV1,
} from '../src/index';

const burning: StatusDefinitionV1 = {
  schemaVersion: 1,
  id: 'burning',
  title: 'Burning',
  category: 'dot',
  applicationRule: 'addStacks',
  maxStacks: 3,
  maxDurationTicks: 120,
  dispelType: 'cleanse',
  immunityAfterRemoveTicks: 0,
  tickInterval: 30,
  dot: { damagePerStack: 2, type: 'fire' },
  canApplyToBoss: true,
};

describe('seeded RNG', () => {
  it('is reproducible from the same seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const seqA = Array.from({ length: 20 }, () => a.nextU32());
    const seqB = Array.from({ length: 20 }, () => b.nextU32());
    expect(seqA).toEqual(seqB);
  });

  it('produces different streams for different seeds', () => {
    const a = new Rng(42);
    const b = new Rng(43);
    expect(a.nextU32()).not.toBe(b.nextU32());
  });

  it('round-trips state', () => {
    const a = new Rng(7);
    a.nextU32();
    const clone = Rng.fromState(a.getState());
    expect(clone.nextU32()).toBe(a.nextU32());
  });

  it('stays in [0,1) and never produces NaN', () => {
    const rng = new Rng(seedFromParts('witch', 10));
    for (let i = 0; i < 5000; i++) {
      const v = rng.float();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int() honors bounds', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 1000; i++) {
      const v = rng.int(5);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(5);
      expect(Number.isInteger(v)).toBe(true);
    }
  });
});

describe('canonical hashing', () => {
  it('is independent of object key order', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(hashData({ x: [1, 2, { z: 1, y: 2 }] })).toBe(hashData({ x: [1, 2, { y: 2, z: 1 }] }));
  });

  it('normalizes non-finite numbers and -0', () => {
    expect(canonicalJson({ v: Number.NaN })).toBe('{"v":0}');
    expect(canonicalJson({ v: -0 })).toBe('{"v":0}');
  });

  it('changes when content changes', () => {
    expect(hashData({ a: 1 })).not.toBe(hashData({ a: 2 }));
  });
});

describe('status stacking caps', () => {
  it('never exceeds max stacks from repeated applications', () => {
    let instance = applyStatusInstance(
      undefined,
      burning,
      { stacks: 1, durationTicks: 60 },
      0,
      'src',
    );
    for (let i = 0; i < 10; i++) {
      instance = applyStatusInstance(instance, burning, { stacks: 1, durationTicks: 60 }, i, 'src');
    }
    expect(instance.stacks).toBe(3);
    expect(instance.remainingTicks).toBeLessThanOrEqual(120);
  });

  it('clamps duration to the catalog maximum', () => {
    const instance = applyStatusInstance(
      undefined,
      burning,
      { stacks: 1, durationTicks: 9999 },
      0,
      'src',
    );
    expect(instance.remainingTicks).toBe(120);
  });

  it('sets the first DoT tick from the interval', () => {
    const instance = applyStatusInstance(
      undefined,
      burning,
      { stacks: 1, durationTicks: 60 },
      10,
      'src',
    );
    expect(instance.nextDotTick).toBe(40);
  });
});
