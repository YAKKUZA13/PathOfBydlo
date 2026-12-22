import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import {
  sweepObstacleContact,
  type CombatCommand,
  type FrameSnapshot,
  type Obstacle,
  type Vec2,
} from '@arpg/game-domain';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
import { CombatTrace } from '../apps/web/src/combat-trace';
import { baselineCases } from './gameplay-baseline';

const profiles = {
  parry: 'knight',
  guard: 'knight',
  dodge: 'knight',
  close: 'knight',
  bear: 'druid',
  wolf: 'druid',
  range: 'ranger',
  combo: 'witch',
  barrier: 'knight',
  control: 'knight',
} as const;
type Profile = keyof typeof profiles;
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

export function firstBarrier(from: Vec2, to: Vec2, radius: number, obstacles: readonly Obstacle[]) {
  let nearest: { id: string; time: number } | null = null;
  for (const o of obstacles) {
    if (!o.blocksNav || o.broken) continue;
    const hit = sweepObstacleContact(from, to, radius, o);
    if (hit && (!nearest || hit.time < nearest.time)) nearest = { id: o.id, time: hit.time };
  }
  return nearest?.id ?? null;
}

// A blocked direct route is evidence, not a proof that no alternate route exists.
export function classify(
  outcome: FrameSnapshot['outcome'],
  quietTicks: number,
  target: string | null,
  displacement: number,
  barrier: string | null,
  moving: boolean,
) {
  if (outcome) return outcome;
  if (quietTicks < 300) return 'time-limit';
  if (!target) return 'no-target';
  if (moving && displacement < 0.5 && barrier) return 'suspected-nav-stall';
  return 'no-contact';
}

const cases = [...baselineCases()];
export function runTactic(profile: Profile, limit = profile === 'control' ? 18000 : 540) {
  if (!Number.isSafeInteger(limit) || limit <= 0)
    throw new RangeError('Expected a positive tick limit');
  const scenario = cases.find(
    (c) =>
      c.dungeonId === 'crypt-of-ashes' &&
      c.classId === profiles[profile] &&
      c.seed === (profile === 'control' ? 1337 : 42),
  )!;
  const { dungeon, build, seed, runId, classId } = scenario;
  const sim = new Simulation({
    dungeon,
    build,
    seed,
    runId,
    catalog,
    rulesetVersion: catalog.combatRulesetVersion,
  });
  const bot = new ValidationPlayer(dungeon, build, 'control');
  const trace = new CombatTrace(() => (sim.currentTick * 1000) / 60);
  const optional = new Set(dungeon.encounters.filter((e) => e.optional).map((e) => e.encounterId));
  const forms: { tick: number; form: string }[] = [];
  const attacks: { tick: number; actionId: string; distance: number | null }[] = [];
  const comboEvents: { tick: number; comboId: string }[] = [];
  const samples: {
    tick: number;
    target: string | null;
    destination: Vec2 | null;
    distance: number | null;
    barrier: string | null;
    position: Vec2;
    moving: boolean;
  }[] = [];
  let deaths = 0,
    lastDeath = -1,
    held = 0;
  let snapshot = sim.getSnapshot();
  try {
    for (let tick = 0; tick < limit && !snapshot.outcome; tick++) {
      const player = snapshot.entities.find((e) => e.kind === 'player')!;
      const position = player.pose.position;
      const enemies = snapshot.entities
        .filter(
          (e) =>
            (e.kind === 'mob' || e.kind === 'boss') &&
            e.hp > 0 &&
            !optional.has(e.encounterId ?? ''),
        )
        .sort((a, b) => distance(position, a.pose.position) - distance(position, b.pose.position));
      const target = enemies[0];
      const commands: CombatCommand[] = [];
      const base = { tick, actorId: 'player' };
      // Deliberately walk straight into the cloister column to exercise the stall detector.
      const waypoint = profile === 'barrier' ? { x: -16.5, z: 10 } : null;
      const destination = waypoint ?? target?.pose.position ?? null;
      if (waypoint) {
        commands.push({
          ...base,
          kind: 'move',
          dir: { x: waypoint.x - position.x, z: waypoint.z - position.z },
        });
      } else if (profile === 'control') {
        commands.push(...bot.commands(snapshot, tick));
      } else if (target && player.hp > 0) {
        const point = target.pose.position;
        const dist = distance(position, point);
        const dir = {
          x: (point.x - position.x) / (dist || 1),
          z: (point.z - position.z) / (dist || 1),
        };
        const ranged = profile === 'range' || profile === 'combo';
        const factor = ranged ? (dist < 5 ? -1 : dist > 7 ? 1 : 0) : dist > 1.5 ? 1 : 0;
        commands.push(
          {
            ...base,
            kind: 'aim',
            target: { kind: 'worldPoint', value: { x: point.x, z: point.z } },
          },
          { ...base, kind: 'move', dir: { x: dir.x * factor, z: dir.z * factor } },
        );
        if (profile === 'combo') {
          if (!player.action && dist <= 9) {
            const burst = 'witch.abyss_detonation',
              sigil = 'witch.blood_sigil';
            const usable = (id: string) => {
              const skill = build.skills.find((s) => s.id === id);
              return (
                skill &&
                !(player.cooldowns?.[id] ?? 0) &&
                player.mana >= (skill.cost.mana ?? 0) &&
                player.secondary >= (skill.cost.secondary ?? 0)
              );
            };
            const marked = target.statusIds.includes('bloodMark');
            const actionId =
              marked && usable(burst) ? burst : !marked && usable(sigil) ? sigil : 'basic';
            commands.push({ ...base, kind: 'action-start', actionId });
          }
        } else if (profile === 'guard') commands.push({ ...base, kind: 'guard', enabled: true });
        else if (profile === 'parry' || profile === 'dodge') {
          // React to the visible windup, without changing enemy timing or damage.
          const lead = profile === 'parry' ? 2 : 4;
          if (
            enemies.some(
              (e) =>
                e.action &&
                e.action.activeStartTick - tick === lead &&
                distance(position, e.pose.position) < 3,
            )
          ) {
            commands.push(
              profile === 'parry' ? { ...base, kind: 'parry' } : { ...base, kind: 'dodge', dir },
            );
          }
        } else if (
          (profile === 'bear' || profile === 'wolf') &&
          !player.form &&
          player.secondary >= 10 &&
          !player.action
        ) {
          commands.push({ ...base, kind: 'action-start', actionId: 'druid.form_' + profile });
        } else if (dist <= (ranged ? 8 : 2) && tick % 5 === 0) {
          commands.push({ ...base, kind: 'action-start', actionId: 'basic' });
          held++;
        }
      }
      if (tick % 30 === 0 || tick === limit - 1) {
        const move = commands.find((c) => c.kind === 'move');
        samples.push({
          tick,
          target: waypoint ? 'cloister-waypoint' : (target?.id ?? null),
          destination,
          position,
          distance: destination ? distance(position, destination) : null,
          barrier: destination
            ? firstBarrier(position, destination, player.radius, sim.debug.world().obstacles)
            : null,
          moving: !!move && Math.hypot(move.dir.x, move.dir.z) > 0.1,
        });
      }
      trace.sample(commands);
      for (const c of commands) sim.enqueue(c);
      const step = sim.step({ checksum: false, onCommand: trace.applied });
      snapshot = step.snapshot;
      trace.observe(snapshot, step.events);
      bot.observe(step.events);
      for (const e of step.events) {
        if (e.kind === 'ComboTriggered') comboEvents.push({ tick, comboId: e.comboId });
        if (e.kind === 'ActionStarted' && e.actorId === 'player')
          attacks.push({
            tick,
            actionId: e.actionId,
            distance: destination ? distance(position, destination) : null,
          });
        if (e.kind === 'PlayerDied') {
          deaths++;
          lastDeath = tick;
        }
      }
      const form = snapshot.entities.find((e) => e.kind === 'player')?.form;
      if (form !== player.form) forms.push({ tick, form: form ?? 'normal' });
    }
    const report = trace.report();
    const end = samples.at(-1)!;
    const window = samples.filter((s) => end.tick - s.tick <= 300);
    const displacement = Math.max(...window.map((s) => distance(s.position, end.position)));
    const quietTicks = sim.currentTick - 1 - Math.max(lastDeath, report.lastContactTick ?? -1);
    const stable =
      window.every((s) => s.target === end.target && s.barrier === end.barrier) &&
      window.filter((s) => s.moving).length >= window.length / 2;
    const telemetry = sim.getTelemetry();
    return {
      profile,
      classId,
      seed,
      dungeonId: dungeon.id,
      ticks: sim.currentTick,
      stateHash: sim.getStateHash(),
      outcome: classify(
        snapshot.outcome,
        quietTicks,
        end.target,
        displacement,
        end.barrier,
        stable,
      ),
      deaths,
      quietTicks,
      forms,
      attacks,
      comboEvents,
      held,
      parries: telemetry.parrySuccess,
      blocked: telemetry.guardBlockedDamage,
      avoids: telemetry.dodgeAvoids,
      combos: telemetry.comboTriggerRate,
      firstContact: report.firstContactTick,
      displacement,
      end,
      window,
      report,
    };
  } finally {
    sim.dispose();
  }
}

if (import.meta.main) {
  for (const profile of Object.keys(profiles) as Profile[]) {
    const { report, ...summary } = runTactic(profile);
    console.log(
      JSON.stringify({
        ...summary,
        defenses: report.presses.filter((p) => ['parry', 'guard', 'dodge'].includes(p.key)),
        hits: Object.values(report.actions)
          .flatMap((a) => a.hits)
          .filter((hit) => hit.targetId === 'player'),
      }),
    );
  }
}
