import { CONTENT_CATALOG as catalog, EMBER_VAULT } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, type Vec2 } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation } from '@arpg/game-simulation';

const dungeon = compileDungeon(EMBER_VAULT, catalog);
const build = resolveBuild(catalog, defaultBuildFor(catalog, 'knight'));
export function volleyTrial(gap: number | undefined, split = false, escape?: Vec2, seed = 42) {
  const sim = new Simulation({
    runId: 'volley',
    dungeon,
    build,
    catalog,
    seed,
    rulesetVersion: catalog.combatRulesetVersion,
    volleyGapTicks: gap,
  });
  const w = sim.debug.world(),
    p = sim.debug.player();
  const shots: { tick: number; id: string }[] = [],
    starts: { tick: number; id: string }[] = [],
    hits: number[] = [],
    spawns: Record<string, number> = {};
  let death: number | null = null;
  let peak = 0,
    first = -1,
    waitSteps = 0,
    moving = 0,
    release = -1;
  const base = { actorId: 'player' };
  // Only the lab caps the first batch. Four authored slots and the same
  // spawn indices remain in use. No map or stored definition is edited.
  if (split) w.dungeon = { ...dungeon, maxAliveMobs: 2 };
  for (let tick = 0; tick < 360; tick++) {
    if (split && release < 0 && first >= 0 && tick >= first + 90) {
      w.dungeon = dungeon;
      release = tick;
    }
    let dir: Vec2 | undefined;
    if (tick === 0) dir = { x: 1, z: 0 };
    if (tick === 50) dir = { x: 0, z: 0 };
    if (escape && tick === 60) dir = escape;
    if (escape && tick >= 140 && (tick - 140) % 100 === 0) {
      dir = (tick - 140) % 200 === 0 ? { x: -escape.x, z: -escape.z } : escape;
    }
    if (dir) sim.enqueue({ ...base, tick, kind: 'move', dir });
    const step = sim.step({ checksum: false });
    let aiming = 0;
    for (const e of w.entities.values())
      if (e.kind === 'mob') {
        spawns[e.id] ??= tick;
        if (e.action && !e.action.activated) aiming++;
        if (e.ai?.post?.waitingSince !== undefined) {
          waitSteps++;
          if (Math.hypot(e.vx, e.vz) > 0.1) moving++;
        }
      }
    peak = Math.max(peak, aiming);
    for (const e of step.events) {
      if (e.kind === 'EncounterStarted' && first < 0) first = tick;
      if (e.kind === 'ActionStarted' && e.actorId !== 'player')
        starts.push({ tick, id: e.actorId });
      if (e.kind === 'ActionActivated' && e.actorId !== 'player')
        shots.push({ tick, id: e.actorId });
      if (e.kind === 'HitResolved' && e.targetId === 'player' && e.resolution.result === 'hit')
        hits.push(tick);
    }
    if (step.events.some((e) => e.kind === 'PlayerDied')) {
      death = tick;
      break;
    }
  }
  const row = {
    seed,
    gap,
    split,
    escape,
    first,
    release,
    spawns,
    starts,
    shots,
    peak,
    waitSteps,
    moving,
    hits,
    death,
    hp: death === null ? p.hp : 0,
    position: { x: p.x, z: p.z },
    stateHash: sim.getStateHash(),
  };
  sim.dispose();
  return row;
}
if (import.meta.main) {
  for (const seed of [42, 1337])
    for (const gap of [0, 18, 24, 30, 32, 34, 36, 38, 40, 42, 45])
      for (const split of [false, true])
        for (const escape of [
          undefined,
          { x: 0, z: 1 },
          { x: 0, z: -1 },
          { x: 1, z: 0 },
          { x: -1, z: 0 },
        ])
          console.log(JSON.stringify(volleyTrial(gap, split, escape, seed)));
}
