import { growRoots } from '../src/presentation/entangling-roots';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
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
  it('animates the imported knight and hides its built-in blade only for swaps and rolls', () => {
    const engine = new NullEngine(),
      scene = new Scene(engine),
      library = new CharacterLibrary(scene);
    try {
      const template = library.load(
        'knight',
        JSON.parse(readFileSync('assets/characters/knight.json', 'utf8')),
      );
      const rig = template.instantiate();
      const material = new StandardMaterial('shared', scene);
      const held = new HandWeapon(
        scene,
        () => material,
        () => {},
        () => {},
      );
      const blade = rig.parts.get('greatsword')!;
      const tip = () => rig.sockets.get('blade-tip')!.computeWorldMatrix(true).getTranslation();
      const animator = template.createAnimator();
      for (let i = 0; i < 30; i++) {
        rig.applyPose(animator.advance({ hp: 100, locomotion: 'idle' }, 0.1).pose);
        expect(tip().y).toBeGreaterThan(-0.015);
        expect(tip().y).toBeLessThan(0.08);
      }
      for (const locomotion of ['walk', 'sprint'] as const) {
        rig.applyPose(animator.advance({ hp: 100, locomotion }, 0.16, { distance: 0.64 }).pose);
        expect(tip().y).toBeGreaterThan(1.7);
        expect(tip().z).toBeLessThan(-0.6);
      }
      for (const id of ['knight.basic_cut', ...CONTENT_CATALOG.classes.knight!.defaultSkillIds]) {
        const clip = combatClip(
          { kind: 'player', archetypeId: 'knight' },
          'knight',
          CONTENT_CATALOG.skills[id],
          id,
        )!;
        const pose = template.createAnimator().releasePose(clip)!;
        rig.applyPose(pose);
        expect(
          Vector3.Distance(
            tip(),
            rig.sockets.get('grip')!.computeWorldMatrix(true).getTranslation(),
          ),
        ).toBeGreaterThan(1.5);
        if (id !== 'knight.whirl') expect(tip().z).toBeGreaterThan(1.7);
      }
      held.update('greatsword', rig, 0);
      expect(blade.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName('weapon:greatsword')).toBeNull();
      held.update('bow', rig, 0);
      expect(blade.isEnabled()).toBe(false);
      held.update('greatsword', rig, 0, 1, 0, false, true);
      expect(blade.isEnabled()).toBe(false);
      held.update('greatsword', rig, 0);
      expect(blade.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName('weapon:bow')).toBeNull();
      held.dispose();
      rig.dispose();
    } finally {
      library.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('keeps the druid roots inside the target and disposes them with the zone', () => {
    const engine = new NullEngine(),
      scene = new Scene(engine);
    try {
      const baseline = scene.materials.length;
      const zone = new Mesh('zone', scene);
      const root = growRoots(zone, 2.8);
      const points = root.getVerticesData('position')!;
      let reach = 0;
      for (let i = 0; i < points.length; i += 3)
        reach = Math.max(reach, Math.hypot(points[i]!, points[i + 2]!));
      expect(reach).toBeGreaterThan(2.6);
      expect(reach).toBeLessThanOrEqual(2.8);
      expect(root.isPickable).toBe(false);
      zone.dispose();
      expect(root.isDisposed()).toBe(true);
      expect(scene.materials).toHaveLength(baseline);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it.each(['ranger', 'druid', 'witch'])('preserves cross-class casting and grips for %s', (id) => {
    const engine = new NullEngine(),
      scene = new Scene(engine),
      library = new CharacterLibrary(scene);
    try {
      const template = library.load(
        id,
        JSON.parse(readFileSync('assets/characters/' + id + '.json', 'utf8')),
      );
      const rig = template.instantiate();
      const animator = template.createAnimator();
      for (const clip of ['bow-draw', 'druid-roots', 'witch-ritual']) {
        const pose = animator.releasePose(clip)!;
        expect(pose.some((t) => t.part === 'forearmL')).toBe(true);
        rig.applyPose(pose);
        for (const socket of ['hand_l', 'hand_r']) {
          const wrist = rig.sockets.get(socket)!.computeWorldMatrix(true).getTranslation();
          expect(wrist.y).toBeGreaterThan(0.4);
          expect(wrist.y).toBeLessThan(2);
        }
      }
      rig.dispose();
    } finally {
      library.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('keeps one vortex through a dodge and frees the lantern and its effects on disposal', () => {
    const engine = new NullEngine(),
      scene = new Scene(engine),
      library = new CharacterLibrary(scene);
    try {
      const template = library.load(
        'witch',
        JSON.parse(readFileSync('assets/characters/witch.json', 'utf8')),
      );
      const rig = template.instantiate();
      const material = new StandardMaterial('shared', scene);
      const counts = () => [
        scene.meshes.length,
        scene.materials.length,
        scene.transformNodes.length,
        scene.geometries.length,
      ];
      const baseline = counts();
      const held = new HandWeapon(
        scene,
        () => material,
        () => {},
        () => {},
      );
      held.update('wand', rig, 0, 0.5);
      const orb = scene.getMeshByName('witch:souls')!;
      expect(orb.isEnabled()).toBe(true);
      held.update('wand', rig, 0, 1, 0.25, false, true);
      expect(orb.isEnabled()).toBe(false);
      held.update('wand', rig, 0);
      expect(orb.isEnabled()).toBe(true);
      held.dispose();
      expect(counts()).toEqual(baseline);
      rig.dispose();
    } finally {
      library.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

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
