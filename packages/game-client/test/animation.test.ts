import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import type { ActionInstance } from '@arpg/game-domain';
import { DODGE_RULES, SIM_HZ } from '@arpg/game-domain';
import { CharacterPresentationAnimator } from '../src/presentation/animation';

const recipe = JSON.parse(
  readFileSync('assets/characters/ash-stalker.json', 'utf8'),
) as CharacterRecipeV1;
const action = (instanceId = 'strike-1'): ActionInstance => ({
  instanceId,
  actorId: 'actor',
  actionId: 'stalker.claw',
  startTick: 0,
  activeStartTick: 15,
  activeEndTick: 25,
  endTick: 40,
  snapshotHash: '',
  committedMana: 0,
  committedSecondary: 0,
  aimPoint: { x: 1, z: 0 },
});

describe('real asset pose composition', () => {
  it('plants the Witch’s feet during travel and turns her pelvis through a full forward roll', () => {
    const witch = JSON.parse(
      readFileSync('assets/characters/witch.json', 'utf8'),
    ) as CharacterRecipeV1;
    const animator = new CharacterPresentationAnimator(witch);
    const walk = { hp: 100, locomotion: 'walk' } as const;
    const moving = animator.advance(walk, 0.1, { distance: 0.54 });
    const left = moving.pose.find((part) => part.part === 'footL')!;
    const right = moving.pose.find((part) => part.part === 'footR')!;
    expect(left.translation[1]).not.toEqual(right.translation[1]);
    expect(animator.advance(walk, 0.1, { distance: 0 }).pose).toEqual(moving.pose);

    const duration = DODGE_RULES.durationTicks / SIM_HZ;
    const roll = { hp: 100, locomotion: 'dodge' } as const;
    const midway = animator.advance(roll, 1 / 60, { distance: 0.1, rollSeconds: duration / 2 });
    expect(midway.pose.find((part) => part.part === 'hips')!.rotation[0]).toBeGreaterThan(Math.PI);
    expect(midway.pose.find((part) => part.part === 'head')!.rotation[0]).toBeGreaterThan(0);
    const landing = animator.advance(roll, 1 / 60, { distance: 0, rollSeconds: duration });
    expect(landing.pose.find((part) => part.part === 'hips')!.rotation[0]).toBeCloseTo(Math.PI * 2);
  });
  it('uses independent robe panels and a longer forward-leaning sprint for the lich', () => {
    const recipe = JSON.parse(
      readFileSync('assets/characters/witch.json', 'utf8'),
    ) as CharacterRecipeV1;
    const pose = (locomotion: 'walk' | 'sprint') => {
      const animator = new CharacterPresentationAnimator(recipe);
      const frame = animator.advance({ hp: 100, locomotion }, 0.12, { distance: 0.32 });
      return (name: string) => frame.pose.find((p) => p.part === name)!.rotation[0];
    };
    const walk = pose('walk'),
      sprint = pose('sprint');
    expect(walk('panelL')).not.toBeCloseTo(walk('panelR'));
    expect(sprint('spine')).toBeGreaterThan(walk('spine'));
    expect(sprint('skirt')).toBeGreaterThan(walk('skirt'));
  });

  it('does not restart an action on every windup frame or a phase boundary', () => {
    const animator = new CharacterPresentationAnimator(recipe);
    let starts = 0,
      rotation = 0;
    for (let i = 0; i < 20; i++) {
      const frame = animator.advance({ hp: 100, locomotion: 'walk', action: action() }, 1 / 60);
      starts += frame.events.filter(
        (event) => event.type === 'started' && event.clip === 'attack',
      ).length;
      rotation = Math.max(
        rotation,
        Math.abs(frame.pose.find((part) => part.part === 'upperArmR')!.rotation[0]),
      );
    }
    expect(starts).toBe(1);
    expect(rotation).toBeGreaterThan(0.5);
    expect(
      animator
        .advance({ hp: 100, locomotion: 'walk', action: action('strike-2') }, 1 / 60)
        .events.filter((event) => event.type === 'started' && event.clip === 'attack'),
    ).toHaveLength(1);
  });

  it('keeps independent leg motion while applying an upper-body action', () => {
    const walking = new CharacterPresentationAnimator(recipe),
      attacking = new CharacterPresentationAnimator(recipe);
    let walk, attack;
    for (let i = 0; i < 12; i++) {
      walk = walking.advance({ hp: 100, locomotion: 'walk' }, 1 / 60);
      attack = attacking.advance({ hp: 100, locomotion: 'walk', action: action() }, 1 / 60);
    }
    for (const id of ['thighL', 'thighR', 'shinL', 'shinR']) {
      expect(attack!.pose.find((p) => p.part === id)).toEqual(
        walk!.pose.find((p) => p.part === id),
      );
    }
    expect(attack!.pose.find((p) => p.part === 'upperArmR')).not.toEqual(
      walk!.pose.find((p) => p.part === 'upperArmR'),
    );
  });

  it('overlays a single hurt reaction without restarting or replacing arm/leg motion', () => {
    const normal = new CharacterPresentationAnimator(recipe),
      hit = new CharacterPresentationAnimator(recipe);
    for (let i = 0; i < 12; i++) {
      normal.advance({ hp: 100, locomotion: 'walk', action: action() }, 1 / 60);
      hit.advance({ hp: 100, locomotion: 'walk', action: action() }, 1 / 60);
    }
    let hurts = 0,
      a,
      b;
    for (let i = 0; i < 5; i++) {
      a = normal.advance({ hp: 100, locomotion: 'walk', action: action() }, 1 / 60);
      b = hit.advance({ hp: 90, locomotion: 'walk', action: action() }, 1 / 60);
      hurts += b.events.filter((event) => event.type === 'started' && event.clip === 'hurt').length;
    }
    expect(hurts).toBe(1);
    expect(b!.hurt).toBe(true);
    for (const id of ['upperArmR', 'thighL'])
      expect(b!.pose.find((p) => p.part === id)).toEqual(a!.pose.find((p) => p.part === id));
    expect(b!.pose.find((p) => p.part === 'spine')).not.toEqual(
      a!.pose.find((p) => p.part === 'spine'),
    );
    for (let i = 0; i < 20; i++) b = hit.advance({ hp: 90, locomotion: 'walk' }, 1 / 60);
    expect(b!.hurt).toBe(false);
  });

  it('uses full-body death once and tolerates a non-humanoid limited clip set', () => {
    const animator = new CharacterPresentationAnimator(recipe);
    animator.advance({ hp: 100, locomotion: 'walk', action: action() }, 1 / 60);
    let deaths = 0;
    for (let i = 0; i < 30; i++) {
      const frame = animator.advance({ hp: 0, locomotion: 'idle', action: action() }, 1 / 60);
      deaths += frame.events.filter((e) => e.type === 'started' && e.clip === 'die').length;
      expect(frame.actionInstanceId).toBeUndefined();
      expect(frame.hurt).toBe(false);
    }
    expect(deaths).toBe(1);
    const wisp = JSON.parse(
      readFileSync('assets/characters/abyss-wisp.json', 'utf8'),
    ) as CharacterRecipeV1;
    expect(() =>
      new CharacterPresentationAnimator(wisp).advance({ hp: 10, locomotion: 'walk' }, 0.1),
    ).not.toThrow();
    expect(() => animator.advance({ hp: 0, locomotion: 'idle' }, NaN)).toThrow();
  });
});
