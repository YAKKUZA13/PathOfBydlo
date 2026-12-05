import { readFileSync } from 'node:fs';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG } from '@arpg/game-content';
import type { ActionInstance } from '@arpg/game-domain';
import { CharacterLibrary } from '../src/presentation/characters';
import { createMissile, HandWeapon } from '../src/presentation/combat-meshes';
import { combatClip, combatClipTime, missileKind } from '../src/presentation/combat-visuals';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';

const skillId = 'ranger.basic_piercing_shot';
const action: ActionInstance = {
  actorId: 'player',
  actionId: skillId,
  instanceId: 'first',
  startTick: 10,
  activeStartTick: 23,
  activeEndTick: 25,
  endTick: 44,
  snapshotHash: '',
  committedMana: 0,
  committedSecondary: 0,
  aimPoint: { x: 0, z: 12 },
};

describe('combat presentation from authoritative actions', () => {
  it('lands the release on the active tick at unrelated frame rates and shortened windups', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const library = new CharacterLibrary(scene);
    try {
      const ranger = library.load(
        'ranger',
        JSON.parse(readFileSync('assets/characters/ranger.json', 'utf8')),
      );
      const slow = ranger.createAnimator();
      const fast = ranger.createAnimator();
      const signal = { hp: 100, locomotion: 'idle' as const, action };
      const clip = 'bow-draw';
      const arms = (pose: ReturnType<typeof slow.advance>['pose']) =>
        pose.filter((part) => part.part.startsWith('upperArm') || part.part.startsWith('forearm'));
      const expected = arms(slow.releasePose(clip)!);
      const first = slow.advance(signal, 0.01, { distance: 0, renderTick: 22, actionClip: clip });
      expect(arms(first.pose)).not.toEqual(expected);
      const released = slow.advance(signal, 0.012, {
        distance: 0,
        renderTick: 23,
        actionClip: clip,
      });
      expect(arms(released.pose)).toEqual(expected);
      const quickAction = { ...action, activeStartTick: 16, activeEndTick: 17 };
      const quick = fast.advance({ ...signal, action: quickAction }, 0.13, {
        distance: 0,
        renderTick: 16,
        actionClip: clip,
      });
      expect(arms(quick.pose)).toEqual(expected);
      expect(combatClipTime(quickAction, 44)).toBe(1);
      expect(
        fast.advance({ hp: 100, locomotion: 'dodge' }, 0.016).actionInstanceId,
      ).toBeUndefined();
    } finally {
      library.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('starts the bow missile at the animated nock and releases all weapon nodes on a swap', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const library = new CharacterLibrary(scene);
    const material = new StandardMaterial('test-shared', scene);
    const tracked = new Set<string>();
    const weapon = new HandWeapon(
      scene,
      () => material,
      (mesh) => tracked.add(mesh.id),
      (mesh) => tracked.delete(mesh.id),
    );
    try {
      const template = library.load(
        'ranger',
        JSON.parse(readFileSync('assets/characters/ranger.json', 'utf8')),
      );
      const rig = template.instantiate();
      const animator = template.createAnimator();
      rig.root.position.set(1.7, 0, -3.2);
      rig.root.rotation.y = Math.PI / 3;
      rig.applyPose(animator.releasePose('bow-draw')!);
      const string = weapon.update('bow', rig, rig.root.rotation.y, 0.5)!;
      const wrist = rig.sockets.get('hand_r')!.computeWorldMatrix(true).getTranslation();
      expect(Vector3.Distance(string, wrist)).toBeLessThan(0.001);
      expect(scene.getMeshByName('nocked:bow')?.isEnabled()).toBe(false);
      weapon.update('bow', rig, rig.root.rotation.y, 0.49);
      expect(scene.getMeshByName('nocked:bow')?.isEnabled()).toBe(true);

      rig.applyPose(animator.releasePose('crossbow-fire')!);
      expect(weapon.update('crossbow', rig, rig.root.rotation.y, 0.5)).toBeDefined();
      expect(scene.getTransformNodeByName('weapon:bow')).toBeNull();
      expect(scene.getMeshByName('bolt-rail')).not.toBeNull();
      const missile = createMissile(
        scene,
        'flight',
        missileKind('ranger.basic_crossbow', 'physical'),
        Color3.White(),
        () => material,
      );
      expect(missile.getChildMeshes().map((mesh) => mesh.name)).toContain('forged-tip');
      missile.dispose();
      weapon.dispose();
      expect(tracked.size).toBe(0);
      expect(scene.getTransformNodeByName('weapon:crossbow')).toBeNull();
      rig.dispose();
    } finally {
      weapon.dispose();
      library.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('selects separate authored poses for the two beast forms and the construct attacks', () => {
    const choose = (
      kind: 'player' | 'boss',
      id: string,
      character: string,
      form?: 'bear' | 'wolf',
    ) =>
      combatClip({ kind, archetypeId: character, form }, character, CONTENT_CATALOG.skills[id], id);
    expect(choose('player', 'druid.basic_bear', 'druid-bear', 'bear')).toBe('bear-maul');
    expect(choose('player', 'druid.basic_wolf', 'druid-wolf', 'wolf')).toBe('wolf-pounce');
    const boss = CONTENT_CATALOG.bosses['chaos-construct']!;
    const clips = ['arc_slam', 'void_burst', 'radial_shards'].map((suffix) =>
      choose(
        'boss',
        boss.abilities.find((ability) => ability.abilityId.endsWith(suffix))!.skillId,
        boss.characterId,
      ),
    );
    expect(new Set(clips).size).toBe(3);
  });
});
