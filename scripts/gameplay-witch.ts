import { CONTENT_CATALOG as catalog, trainingDungeon } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';

export const plans = [
  'basic',
  'unmarked',
  'noCombo',
  'early',
  'three',
  'wisp',
  'nearest',
  'marked',
] as const;
type Plan = (typeof plans)[number];
const build = resolveBuild(catalog, defaultBuildFor(catalog, 'witch'));
const [sigil, burst, wisp] = build.skills;
export function witchTrial(plan: Plan, group: boolean, seed: number, prepared = false) {
  const base = trainingDungeon('armored');
  const dungeon = compileDungeon(
    { ...base, encounters: [{ ...base.encounters[0]!, count: group ? 3 : 1 }] },
    catalog,
  );
  const sim = new Simulation({
    runId: 'witch-trial',
    seed,
    dungeon,
    build,
    catalog: plan === 'noCombo' ? { ...catalog, combos: [] } : catalog,
    rulesetVersion: catalog.combatRulesetVersion,
    finishAfterEncounters: true,
    wispTargeting: plan === 'marked' ? 'marked' : 'nearest',
  });
  // A separate fixture starts with the essence of seven basic hits.
  if (prepared) sim.debug.setPlayerResource(90, 28);
  const bot = new ValidationPlayer(dungeon, build);
  let snap = sim.getSnapshot(),
    mana = 0,
    entry = -1,
    comboDamage = 0,
    wispDamage = 0;
  const combos: { tick: number; stacks: number }[] = [],
    casts: Record<string, number> = {};
  while (!snap.outcome && sim.currentTick < 3600) {
    const tick = sim.currentTick,
      p = snap.entities.find((e) => e.kind === 'player')!;
    const commands = bot.commands(snap, tick);

    const mobs = snap.entities.filter((e) => e.kind === 'mob' && e.hp > 0);
    const activeWisp = snap.entities.some((e) => e.kind === 'summon');
    const activeSeal = snap.entities.some((e) => e.zone && e.faction === 'player');
    const ready = (s: typeof sigil) =>
      s &&
      p.mana >= (s.cost.mana ?? 0) &&
      p.secondary >= (s.cost.secondary ?? 0) &&
      !p.cooldowns?.[s.id];
    const marked = mobs
      .filter((m) => m.statusStacks.bloodMark)
      .sort((a, b) => b.statusStacks.bloodMark! - a.statusStacks.bloodMark!)[0];
    const stacks = marked?.statusStacks.bloodMark ?? 0;
    let id = 'basic';
    if (plan === 'wisp' || plan === 'nearest' || plan === 'marked') {
      if (!activeWisp && ready(wisp)) id = wisp!.id;
      else if (plan !== 'wisp' && activeWisp && !activeSeal && !stacks && ready(sigil))
        id = sigil!.id;
    } else if (plan !== 'basic' && ready(burst)) {
      if (plan === 'unmarked' || stacks >= (plan === 'three' && activeSeal ? 3 : 1)) id = burst!.id;
      else if (!activeSeal && !stacks && p.mana >= sigil!.cost.mana! + burst!.cost.mana!)
        id = sigil!.id;
    }
    // The probe sends ordinary point commands, with no changes to player aim handling.
    if (mobs.length) {
      const pos = p.pose.position;
      const close = mobs
        .slice()
        .sort(
          (a, b) =>
            Math.hypot(a.pose.position.x - pos.x, a.pose.position.z - pos.z) -
            Math.hypot(b.pose.position.x - pos.x, b.pose.position.z - pos.z),
        )[0]!;
      const seal = id === sigil!.id || p.action?.actionId === sigil!.id;
      const strong = mobs.slice().sort((a, b) => b.hp - a.hp)[0]!;
      const target = seal
        ? strong
        : (p.action?.actionId === burst!.id || id === burst!.id) && marked
          ? marked
          : close;
      const point = target.pose.position;
      // Put the seal on the approach, where advancing enemies will stop to attack.
      const d = Math.hypot(point.x - pos.x, point.z - pos.z);
      const k = seal && plan === 'three' && d > 1.5 ? 1.5 / d : 1;
      const x = pos.x + (point.x - pos.x) * k,
        z = pos.z + (point.z - pos.z) * k;
      sim.enqueue({ tick, actorId: 'player', kind: 'move', dir: { x: 0, z: 0 } });
      sim.enqueue({
        tick,
        actorId: 'player',
        kind: 'aim',
        target: { kind: 'worldPoint', value: { x, z } },
      });
      if (!p.action) {
        if (p.hp < 65 && p.healCharges) sim.enqueue({ tick, actorId: 'player', kind: 'use-heal' });
        else if (!(plan === 'three' && stacks > 0 && stacks < 3 && activeSeal))
          sim.enqueue({ tick, actorId: 'player', kind: 'action-start', actionId: id });
      }
    } else for (const c of commands) sim.enqueue(c);
    const step = sim.step({ checksum: false });
    snap = step.snapshot;
    bot.observe(step.events);
    for (const e of step.events) {
      if (e.kind === 'EncounterStarted' && entry < 0) entry = tick;
      if (e.kind === 'ActionStarted' && e.actorId === 'player') {
        casts[e.actionId] = (casts[e.actionId] ?? 0) + 1;
        mana += catalog.skills[e.actionId]?.cost.mana ?? 0;
      }
      if (e.kind === 'ComboTriggered') combos.push({ tick, stacks: e.consumedStacks! });
      if (e.kind === 'DamageDealt' && e.actionInstanceId.startsWith('burst:'))
        comboDamage += e.amount;
      if (e.kind === 'DamageDealt' && e.sourceId.startsWith('summon_')) wispDamage += e.amount;
    }
  }
  const row = {
    prepared,
    seed,
    group,
    plan,
    entry,
    outcome: snap.outcome ?? 'timeout',
    ticks: sim.currentTick,
    combatTicks: sim.currentTick - entry,
    mana,
    casts,
    combos,
    comboDamage,
    wispDamage,
    deaths: sim.getTelemetry().attemptsUsed,
    stateHash: sim.getStateHash(),
  };
  sim.dispose();
  return row;
}
if (import.meta.main)
  for (const prepared of [false, true])
    for (const group of [false, true])
      for (const plan of plans)
        for (const seed of [42, 1337, 7, 19, 73, 101])
          console.log(JSON.stringify(witchTrial(plan, group, seed, prepared)));
