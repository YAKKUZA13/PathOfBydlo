import { it, expect } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { clockOffset, GroundWarning, warningProgress } from '../src/presentation/ground-warning';

it('fills from simulation ticks and clamps skipped frames', () => {
  expect([1, 10, 20, 30, 40].map((t) => warningProgress(t, 10, 30))).toEqual([0, 0, 0.5, 1, 1]);
});
it('keeps hostile outlines fixed while time advances independently of friendly markings', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const material = new StandardMaterial('warning', scene);
    const make = (hostile: boolean) =>
      new GroundWarning('test', material, Color3.Green(), hostile, () => 0);
    const enemy = make(true),
      own = make(false),
      center = { x: 2, z: 3 };
    enemy.update(1, center, 3, 0);
    own.update(1, center, 3, 0);
    const points = Float32Array.from(enemy.mesh.getVerticesData('position')!);
    const colors = Float32Array.from(enemy.mesh.getVerticesData('color')!);
    expect(enemy.mesh.getTotalVertices()).toBeGreaterThan(own.mesh.getTotalVertices());
    expect(enemy.mesh.alphaIndex).toBeGreaterThan(own.mesh.alphaIndex);
    enemy.update(2, center, 3, 0.9);
    expect(Float32Array.from(enemy.mesh.getVerticesData('position')!)).toEqual(points);
    expect(Float32Array.from(enemy.mesh.getVerticesData('color')!)).not.toEqual(colors);
    expect(enemy.mesh.isPickable).toBe(false);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
it('leaves the space between opposite lanes empty and stops arrows at the clipped end', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const warning = new GroundWarning(
      'ring',
      new StandardMaterial('ink', scene),
      Color3.Red(),
      true,
      () => 0,
    );
    warning.update(
      2,
      { x: 0, z: 0 },
      1,
      0.6,
      360,
      undefined,
      [-1, 1].map((z) => ({ direction: { x: 0, z }, offset: 1, length: 1.6, radius: 0.32 })),
    );
    const vertices = warning.mesh.getVerticesData('position')!;
    for (let i = 0; i < vertices.length; i += 3) {
      expect(Math.abs(vertices[i]!)).toBeLessThanOrEqual(0.321);
      expect(Math.abs(vertices[i + 2]!)).toBeGreaterThanOrEqual(1);
      expect(Math.abs(vertices[i + 2]!)).toBeLessThanOrEqual(2.601);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

it('keeps edge countdowns readable without moving offscreen labels into view', () => {
  expect(clockOffset(4.8, 1, -5, 5)).toBeCloseTo(-0.8);
  expect(clockOffset(-4.8, 1, -5, 5)).toBeCloseTo(0.8);
  expect(clockOffset(2, 1, -5, 5)).toBe(0);
  expect(clockOffset(6.5, 1, -5, 5)).toBe(0);
});

it('brightens the miasma teeth before a pulse without shifting the damage rim', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  try {
    const ink = new StandardMaterial('ink', scene);
    const pool = new GroundWarning('miasma', ink, Color3.Green(), true, () => 0, 'active');
    const ordinary = new GroundWarning('ordinary', ink, Color3.Green(), true, () => 0);
    const center = { x: 0, z: 0 };
    pool.update(1, center, 3.15, 0.79);
    ordinary.update(1, center, 3.15, 0.79);
    expect(pool.mesh.getTotalVertices()).toBeGreaterThan(ordinary.mesh.getTotalVertices());
    const before = Float32Array.from(pool.mesh.getVerticesData('position')!);
    const orange = () =>
      Array.from(pool.mesh.getVerticesData('color')!).filter(
        (v, i) => i % 4 === 1 && Math.abs(v - 0.42) < 0.001,
      ).length;
    expect(orange()).toBe(24 * 4);
    pool.update(2, center, 3.15, 0.8);
    expect(orange()).toBe(0);
    expect(Float32Array.from(pool.mesh.getVerticesData('position')!)).toEqual(before);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
