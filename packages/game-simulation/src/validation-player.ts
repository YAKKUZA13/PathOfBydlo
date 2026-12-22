/** Offline acceptance/UGC validator only. Never used by interactive input adapters. */
import {
  NavGrid,
  type CombatCommand,
  type CombatEvent,
  type CompiledDungeon,
  type FrameSnapshot,
  type ResolvedBuild,
  type Vec2,
  circleOverlapsObstacle,
  hasLineOfSight,
  firstObstacleContact,
} from '@arpg/game-domain';
import { compiledToObstacle } from './world';
export class ValidationPlayer {
  private readonly optionalGroups: ReadonlySet<string>;
  private cleared = new Set<string>();
  private warnings = new Map<string, Extract<CombatEvent, { kind: 'TelegraphStarted' }>>();
  private path: Vec2[] = [];
  private nextPath = 0;
  constructor(
    private dungeon: CompiledDungeon,
    private build: ResolvedBuild,
    private readonly tactics: 'standard' | 'control' = 'standard',
  ) {
    this.optionalGroups = new Set(
      dungeon.encounters
        .filter((encounter) => encounter.optional)
        .map((encounter) => encounter.encounterId),
    );
  }
  observe(events: readonly CombatEvent[]) {
    for (const e of events) {
      if (e.kind === 'EncounterCleared') this.cleared.add(e.encounterId);
      if (e.kind === 'TelegraphStarted') this.warnings.set(e.actionInstanceId, e);
      if (e.kind === 'TelegraphEnded') this.warnings.delete(e.actionInstanceId);
    }
  }
  commands(snapshot: Readonly<FrameSnapshot>, tick: number): CombatCommand[] {
    const p = snapshot.entities.find((e) => e.kind === 'player');
    if (!p || p.hp <= 0 || snapshot.outcome) return [];
    const pos = p.pose.position,
      enemies = snapshot.entities
        .filter(
          (e) =>
            (e.kind === 'mob' || e.kind === 'boss') &&
            e.hp > 0 &&
            !this.optionalGroups.has(e.encounterId ?? ''),
        )
        .sort(
          (a, b) =>
            Math.hypot(a.pose.position.x - pos.x, a.pose.position.z - pos.z) -
            Math.hypot(b.pose.position.x - pos.x, b.pose.position.z - pos.z),
        );
    const target = enemies[0];
    const commands: CombatCommand[] = [];
    const emit = (c: Omit<CombatCommand, 'tick' | 'actorId'>) =>
      commands.push({ ...c, tick, actorId: 'player' } as CombatCommand);
    const stage = this.dungeon.encounters.find(
      (e) => !e.optional && !this.cleared.has(e.encounterId),
    );
    const arena = this.dungeon.arenas.find((a) => a.id === this.dungeon.boss.arenaId)!;
    const destination = snapshot.expedition?.exitUnlocked
      ? this.dungeon.exit
      : target?.pose.position ?? stage?.spawnZone ?? arena;
    let dx = destination.x - pos.x,
      dz = destination.z - pos.z,
      dist = Math.hypot(dx, dz);
    const melee = p.form || this.build.basicSkill.hit?.hitShape.kind === 'arcSector';
    const range = melee ? 1.8 : 5.5;
    const approach = melee && this.tactics === 'standard';
    const shape = this.build.basicSkill.hit?.hitShape;
    const reach = (shape?.kind === 'arcSector' ? shape.radius : range) + (target?.radius ?? 0);
    if (target) {
      commands.push({
        kind: 'aim',
        tick,
        actorId: 'player',
        target: { kind: 'worldPoint', value: { x: destination.x, z: destination.z } },
      });
      if (!approach && dist < range) {
        const sign = Math.sin(tick / 160) > 0 ? 1 : -1;
        const ax = -dx,
          dzAway = -dz;
        dx = ax * 0.9 - dzAway * 0.55 * sign;
        dz = dzAway * 0.9 + ax * 0.55 * sign;
      } else if (!approach && dist < range + 1.5) {
        const tx = dx;
        dx = -dz * 0.4;
        dz = tx * 0.4;
      }
    }
    let urgent = false;
    const threats = [...this.warnings.values()]
      .filter((w) => w.sourceId !== 'player' && w.endTick >= tick && w.endTick - tick < 30)
      .map((w) => {
        // A line's radius is its length. Step off its axis instead of
        // running away from the caster across the entire firing range.
        if (approach && w.shape === 'line' && w.direction) {
          const { x, z } = w.direction;
          const along = Math.max(
            0,
            Math.min(w.radius, (pos.x - w.center.x) * x + (pos.z - w.center.z) * z),
          );
          return {
            x: w.center.x + along * x,
            z: w.center.z + along * z,
            radius: 0.35,
            axis: w.direction,
          };
        }
        return { x: w.center.x, z: w.center.z, radius: w.radius, axis: undefined };
      });
    for (const e of snapshot.entities)
      if (e.zone && e.faction === 'enemy')
        threats.push({
          x: e.pose.position.x,
          z: e.pose.position.z,
          radius: e.zone.radius,
          axis: undefined,
        });
    for (const zone of threats)
      if (Math.hypot(pos.x - zone.x, pos.z - zone.z) < zone.radius + 1) {
        dx = pos.x - zone.x;
        dz = pos.z - zone.z;
        urgent = true;
        if (Math.hypot(dx, dz) < 0.1) {
          dx = zone.axis ? -zone.axis.z : 0;
          dz = zone.axis ? zone.axis.x : 1;
        }
      }
    const obstacles = this.dungeon.obstacles
      .filter(
        (o) =>
          !snapshot.entities.some(
            (e) => e.destructible?.broken && e.id === `destructible_${o.placementId}`,
          ),
      )
      .map(compiledToObstacle);
    const los = hasLineOfSight(
      { x: pos.x, z: pos.z },
      { x: destination.x, z: destination.z },
      obstacles,
    );
    // A clear centerline can still clip the edge of a pillar. Keep following
    // the route until the equipped arrow fits. Preserve the historical control.
    const firingLane =
      los &&
      !(
        this.tactics === 'standard' &&
        this.build.classId === 'ranger' &&
        target &&
        shape?.kind === 'projectileSphere' &&
        shape.stopOnWall &&
        firstObstacleContact(pos, destination, shape.radius, obstacles)
      );
    if (!firingLane) {
      if (tick >= this.nextPath || !this.path.length) {
        this.path = this.navigate({ x: pos.x, z: pos.z }, destination, obstacles);
        this.nextPath = tick + 45;
      }
      while (
        this.path.length &&
        Math.hypot(this.path[0]!.x - pos.x, this.path[0]!.z - pos.z) < 0.65
      )
        this.path.shift();
      const waypoint = this.path[0];
      if (waypoint) {
        dx = waypoint.x - pos.x;
        dz = waypoint.z - pos.z;
      }
    } else this.path = [];
    const b = this.dungeon.bounds;
    const candidates: Vec2[] = [];
    const angle = Math.atan2(dz, dx);
    for (const offset of [0, 0.5, -0.5, 1, -1, 1.57, -1.57, 3.14]) {
      const d = { x: Math.cos(angle + offset), z: Math.sin(angle + offset) },
        x = pos.x + d.x * 1.2,
        z = pos.z + d.z * 1.2;
      if (x < b.minX + 1 || x > b.maxX - 1 || z < b.minZ + 1 || z > b.maxZ - 1) continue;
      if (target?.kind === 'boss' && Math.hypot(x - arena.x, z - arena.z) > arena.radius - 1)
        continue;
      if (obstacles.some((o) => o.blocksNav && circleOverlapsObstacle(x, z, 0.5, o))) continue;
      if (threats.some((t) => Math.hypot(x - t.x, z - t.z) < t.radius + 0.4) && !urgent) continue;
      candidates.push(d);
    }
    const hold = approach && target && los && !urgent && dist <= reach * 0.6;
    const move =
      hold || (dist < 0.5 && !target) ? { x: 0, z: 0 } : (candidates[0] ?? { x: 0, z: 0 });
    commands.push({ kind: 'move', tick, actorId: 'player', dir: move });
    const retreat = !!target && !melee && dist < 3.7;
    commands.push({
      kind: 'sprint',
      tick,
      actorId: 'player',
      enabled: urgent || retreat || !target,
    });
    if (p.hp < p.maxHp * 0.5 && (p.healCharges ?? 0) > 0 && !p.action)
      commands.push({ kind: 'use-heal', tick, actorId: 'player' });
    if (urgent && tick % 35 === 0)
      commands.push({ kind: 'dodge', tick, actorId: 'player', dir: move });
    if (target && !p.action && !urgent && !retreat && firingLane) {
      let id = this.build.basicSkillId;
      const combo = this.build.skills.find((s) => s.id === 'witch.abyss_detonation');
      const sigil = this.build.skills.find((s) => s.id === 'witch.blood_sigil');
      const summon = this.build.skills.find((s) => s.effects.some((e) => e.kind === 'spawnSummon'));
      const usable = (s: typeof combo) =>
        s &&
        p.mana >= (s.cost.mana ?? 0) &&
        p.secondary >= (s.cost.secondary ?? 0) &&
        !(p.cooldowns?.[s.id] ?? 0);
      if (combo && usable(combo) && target.statusIds.includes('bloodMark')) id = combo.id;
      else if (combo && target.statusIds.includes('bloodMark') && !(p.cooldowns?.[combo.id] ?? 0)) {
        /* Reserve mana for the marked burst; basic refills both pools. */
      } else if (summon && usable(summon) && !snapshot.entities.some((e) => e.kind === 'summon'))
        id = summon.id;
      else if (
        sigil &&
        usable(sigil) &&
        !snapshot.entities.some((e) => e.zone && e.faction === 'player')
      )
        id = sigil.id;
      else if (!sigil) {
        const skill = this.build.skills.find(
          (s) => usable(s) && !s.effects.some((e) => e.kind === 'transform'),
        );
        if (skill) id = skill.id;
      }
      if (!melee || (approach ? dist <= reach : dist < 3))
        commands.push({ kind: 'action-start', tick, actorId: 'player', actionId: id });
    }
    void emit;
    return commands;
  }
  private navigate(from: Vec2, to: Vec2, obstacles: Parameters<typeof NavGrid.build>[2]): Vec2[] {
    // Half-unit cells preserve clearance in the narrow furnace corridors.
    const cellSize = this.dungeon.expedition ? 0.5 : 0.75;
    return NavGrid.build(this.dungeon.bounds, cellSize, obstacles, 0.5).pathBetween(from, to);
  }
}
