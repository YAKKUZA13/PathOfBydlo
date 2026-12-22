import { CONTENT_CATALOG as catalog, CRYPT_OF_ASHES } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, type CombatCommand } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation } from '@arpg/game-simulation';
import { resolveSkillSlots } from '../packages/game-client/src/input';

const dungeon = compileDungeon(CRYPT_OF_ASHES, catalog);
export function* inputTrials(windowTicks?: 6 | 9 | 12) {
  for (const classId of ['witch', 'knight', 'druid', 'ranger']) {
    const build = resolveBuild(catalog, defaultBuildFor(catalog, classId));
    const slots = build.skills.map((s) => s.id);
    const skill = slots[0]!;
    for (let offset = 0; offset < 60; offset++) {
      const sim = new Simulation({
        runId: 'test',
        seed: 42,
        dungeon,
        build,
        catalog,
        rulesetVersion: catalog.combatRulesetVersion,
        skillBufferTicks: windowTicks,
      });
      try {
        sim.debug.setPlayerResource(build.stats.maxMana, 40);
        const press = 30 + offset;
        let reason: string | undefined;
        let firstOpenTick = press;
        const starts: number[] = [],
          activations: number[] = [];
        const ids = new Set<string>();
        for (let tick = 0; tick <= press + 45; tick++) {
          const base = { tick, actorId: 'player', kind: 'action-start' } as const;
          const raw: CombatCommand[] = [];
          if (tick % 5 === 0) raw.push({ ...base, actionId: 'basic' });
          if (tick === press) {
            // Standard basics allow replacement at recovery, regardless of input order.
            firstOpenTick = Math.max(press, sim.debug.player().action?.activeEndTick ?? press);
            raw.push({ ...base, actionId: 'skill1' });
          }
          for (const c of resolveSkillSlots(raw, slots)) sim.enqueue(c);
          const step = sim.step({
            checksum: false,
            onCommand: (c, _t, why) => {
              if (c.kind === 'action-start' && c.actionId === skill) reason = why;
            },
          });
          for (const e of step.events) {
            if (e.kind === 'ActionStarted' && e.actionId === skill) {
              starts.push(tick);
              ids.add(e.actionInstanceId);
            }
            if (e.kind === 'ActionActivated' && ids.has(e.actionInstanceId)) activations.push(tick);
          }
        }
        yield {
          classId,
          skill,
          windowTicks: windowTicks ?? 'default',
          offset,
          press,
          firstOpenTick,
          starts,
          activations,
          reason: reason ?? null,
        };
      } finally {
        sim.dispose();
      }
    }
  }
}

if (import.meta.main)
  for (const ticks of [6, 9, 12] as const)
    for (const trial of inputTrials(ticks)) console.log(JSON.stringify(trial));
