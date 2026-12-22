import {
  CONTENT_CATALOG as catalog,
  CRYPT_OF_ASHES_COURTYARD,
  EMBER_VAULT,
} from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, hasLineOfSight } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';

const build = resolveBuild(catalog, defaultBuildFor(catalog, 'druid'));
const rooms = [CRYPT_OF_ASHES_COURTYARD, EMBER_VAULT].map((d) => compileDungeon(d, catalog));
type Form = 'bear' | 'wolf' | 'human';
export function druidTrial(room: 0 | 1, seed: number, form: Form, charge: 0 | 10, roots: boolean) {
  const dungeon = rooms[room]!;
  const sim = new Simulation({
    runId: 'druid-opening',
    seed,
    build,
    dungeon,
    catalog,
    rulesetVersion: catalog.combatRulesetVersion,
  });
  const bot = new ValidationPlayer(dungeon, build);
  // Vary only the opening pool. No refill on respawn.
  if (sim.debug.player().secondary !== charge)
    sim.debug.setPlayerResource(build.stats.maxMana, charge);
  let snapshot = sim.getSnapshot(),
    reach: number | null = null,
    firstHit: number | null = null,
    shift: number | null = null,
    entry: number | null = null;
  let damage = 0,
    casts = 0,
    entangled = 0,
    cleared = false,
    died = false;
  const encounter = dungeon.encounters[0]!.encounterId;
  while (!cleared && !died && !snapshot.outcome && sim.currentTick < 5400) {
    const tick = sim.currentTick;
    const p = snapshot.entities.find((e) => e.kind === 'player')!;
    const mobs = snapshot.entities.filter(
      (e) => e.kind === 'mob' && e.encounterId === encounter && e.hp > 0,
    );
    const pos = p.pose.position;
    // Common contact distance, independent of the longer bear attack.
    if (
      reach === null &&
      mobs.some(
        (m) =>
          Math.hypot(pos.x - m.pose.position.x, pos.z - m.pose.position.z) <= 2.2 + m.radius &&
          hasLineOfSight(pos, m.pose.position, sim.debug.world().obstacles),
      )
    )
      reach = snapshot.tick;
    const commands = bot.commands(snapshot, tick);
    const attack = commands.some((c) => c.kind === 'action-start');
    for (const c of commands) if (c.kind !== 'action-start') sim.enqueue(c);
    if (!p.action && !commands.some((c) => c.kind === 'dodge' || c.kind === 'use-heal')) {
      const transform = form !== 'human' && shift === null && p.secondary >= 10 && p.mana >= 15;
      const castRoots =
        roots && p.secondary >= 20 && p.mana >= 22 && !p.cooldowns?.['druid.entangling_roots'];
      if (transform || attack)
        sim.enqueue({
          actorId: 'player',
          tick,
          kind: 'action-start',
          actionId: transform
            ? 'druid.form_' + form
            : castRoots
              ? 'druid.entangling_roots'
              : 'basic',
        });
    }
    const step = sim.step({ checksum: false });
    bot.observe(step.events);
    snapshot = step.snapshot;
    if (snapshot.entities.some((e) => e.kind === 'player' && e.form)) shift ??= tick;
    for (const e of step.events) {
      if (e.kind === 'EncounterStarted' && e.encounterId === encounter) entry = tick;
      if (e.kind === 'EncounterCleared' && e.encounterId === encounter) cleared = true;
      if (e.kind === 'PlayerDied') died = true;
      if (e.kind === 'DamageDealt' && e.targetId === 'player') damage += e.toHp + e.toShield;
      if (
        e.kind === 'DamageDealt' &&
        e.sourceId === 'player' &&
        mobs.some((m) => m.id === e.targetId)
      )
        firstHit ??= tick;
      if (e.kind === 'ActionStarted' && e.actionId === 'druid.entangling_roots') casts++;
      if (e.kind === 'StatusApplied' && e.statusId === 'entangled') entangled++;
    }
  }
  const result = {
    room,
    seed,
    form,
    charge,
    roots,
    entry,
    reach,
    firstHit,
    shift,
    damage,
    casts,
    entangled,
    outcome: died ? 'death' : cleared ? 'clear' : 'timeout',
    ticks: sim.currentTick,
    stateHash: sim.getStateHash(),
  };
  sim.dispose();
  return result;
}
if (import.meta.main)
  for (const room of [0, 1] as const)
    for (const form of ['human', 'bear', 'wolf'] as const)
      for (const charge of [0, 10] as const)
        for (const roots of [false, true])
          for (const seed of [42, 1337, 7, 19, 73, 101])
            console.log(JSON.stringify(druidTrial(room, seed, form, charge, roots)));
