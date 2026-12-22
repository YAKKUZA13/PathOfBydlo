import { GameRenderer } from '@arpg/game-client';
import {
  CHARACTER_RECIPES,
  CONTENT_CATALOG as catalog,
  CRYPT_OF_ASHES_COURTYARD,
  trainingDungeon,
} from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import {
  defaultBuildFor,
  hashData,
  resolveBuild,
  SIMULATION_VERSION,
  type CombatCommand,
  type CombatEvent,
} from '@arpg/game-domain';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
import { createArena } from './scalability-arena';
import { CombatTrace } from './combat-trace';

export type CombatCase = 'courtyard' | 'mixed' | 'stress';

export function combatSetup(scene: CombatCase) {
  const dungeon =
    scene === 'stress'
      ? createArena(catalog, { enemies: 25, visible: 100 }, true)
      : compileDungeon(
          scene === 'mixed' ? trainingDungeon('mixed') : CRYPT_OF_ASHES_COURTYARD,
          catalog,
        );
  const build = resolveBuild(catalog, defaultBuildFor(catalog, 'witch'));
  return {
    catalog,
    dungeon,
    build,
    runId: 'combat-' + scene,
    seed: 42,
    rulesetVersion: catalog.combatRulesetVersion,
  };
}

// Record outside the measurement. Replaying never runs the decision logic.
export function recordCombat(scene: CombatCase, ticks = 360) {
  const setup = combatSetup(scene),
    sim = new Simulation(setup),
    bot = new ValidationPlayer(setup.dungeon, setup.build);
  const commands: CombatCommand[][] = [];
  let snapshot = sim.getSnapshot();
  while (sim.currentTick < ticks && !snapshot.outcome) {
    const batch = [...bot.commands(snapshot, sim.currentTick)];
    // Keep probing attack feedback even when the bot is only chasing or fleeing.
    if (
      scene !== 'courtyard' &&
      sim.currentTick % 36 === 0 &&
      !batch.some((c) => c.kind === 'action-start')
    ) {
      batch.push({
        kind: 'action-start',
        tick: sim.currentTick,
        actorId: 'player',
        actionId: setup.build.basicSkillId,
      });
    }
    commands.push(batch);
    for (const c of batch) sim.enqueue(c);
    const step = sim.step({ checksum: false });
    snapshot = step.snapshot;
    bot.observe(step.events);
  }
  const stateHash = sim.getStateHash();
  sim.dispose();
  return {
    scene,
    commands,
    stateHash,
    commandHash: hashData(commands),
    catalogHash: catalog.catalogHash,
    simulationVersion: SIMULATION_VERSION,
    revisionHash: setup.dungeon.dungeonRevisionHash,
    buildHash: setup.build.hash,
    seed: setup.seed,
  };
}

export function frameStats(values: readonly number[]) {
  const ordered = [...values].sort((a, b) => a - b);
  const at = (p: number) => ordered[Math.ceil(p * ordered.length) - 1] ?? null;
  return {
    samples: values.length,
    p50: at(0.5),
    p95: at(0.95),
    max: at(1),
    over50ms: ordered.filter((ms) => ms > 50).length,
  };
}

// Six simulation ticks per render, independent of the host refresh rate. This
// tests a deterministic workload, not real-time game speed or display scanout.
export async function renderCombat(
  canvas: HTMLCanvasElement,
  replay: ReturnType<typeof recordCombat>,
) {
  const setup = combatSetup(replay.scene);
  if (
    replay.commandHash !== hashData(replay.commands) ||
    setup.dungeon.dungeonRevisionHash !== replay.revisionHash ||
    setup.build.hash !== replay.buildHash ||
    setup.seed !== replay.seed ||
    replay.simulationVersion !== SIMULATION_VERSION ||
    replay.catalogHash !== catalog.catalogHash
  )
    throw Error('Replay inputs differ');
  const sim = new Simulation(setup),
    trace = new CombatTrace();
  const renderer = GameRenderer.create({
    canvas,
    catalog,
    dungeon: setup.dungeon,
    characterRecipes: CHARACTER_RECIPES,
    basicSkillId: setup.build.basicSkillId,
    diagnostics: true,
    quality: 'high',
  });
  const frames: number[] = [],
    cpu: number[] = [],
    events: CombatEvent[] = [];
  const ticksPerFrame = 6;
  let peakMobs = 0;
  renderer.engine.setHardwareScalingLevel(1);
  renderer.engine.setSize(canvas.width, canvas.height, true);
  renderer.pushSnapshot(sim.getSnapshot());
  try {
    await new Promise<void>((resolve, reject) => {
      let warmup = 0,
        previous = 0;
      renderer.engine.runRenderLoop(() => {
        try {
          if (warmup < 8 || !renderer.scene.isReady()) {
            renderer.render();
            warmup++;
            return;
          }
          const now = performance.now();
          if (previous) frames.push(now - previous);
          previous = now;
          if (sim.currentTick >= replay.commands.length) {
            renderer.engine.stopRenderLoop();
            resolve();
            return;
          }
          for (let i = 0; i < ticksPerFrame && sim.currentTick < replay.commands.length; i++) {
            if (sim.getSnapshot().outcome) throw Error('Replay ended early');
            const batch = replay.commands[sim.currentTick]!;
            trace.sample(batch);
            for (const c of batch) sim.enqueue(c);
            const step = sim.step({ checksum: false, onCommand: trace.applied });
            trace.observe(step.snapshot, step.events);
            events.push(...step.events);
            renderer.pushSnapshot(step.snapshot);
            renderer.applyEvents(step.events);
            peakMobs = Math.max(
              peakMobs,
              step.snapshot.entities.filter((e) => e.kind === 'mob').length,
            );
          }
          renderer.render();
          trace.submit(sim.getSnapshot());
          cpu.push(performance.now() - now);
        } catch (error) {
          renderer.engine.stopRenderLoop();
          reject(error);
        }
      });
    });
    if (sim.getStateHash() !== replay.stateHash) throw Error('Replay diverged');
    const report = trace.report();
    const accepted = report.presses.filter(
      (p) => p.status === 'accepted' && p.command?.kind === 'action-start',
    );
    const submitted = accepted.flatMap((p) => {
      const t = report.actions[p.instanceId!]?.firstFrameMs;
      return t === undefined ? [] : [t - p.sampledMs!];
    });
    return {
      scene: replay.scene,
      ticksPerFrame,
      peakMobs,
      frames,
      cpu,
      frame: frameStats(frames),
      cpuTime: frameStats(cpu),
      stateHash: replay.stateHash,
      commandHash: replay.commandHash,
      eventHash: hashData(events),
      events: events.length,
      accepted: accepted.length,
      unresolved: report.presses.filter((p) => p.status === 'sampled').length,
      notPresented: accepted.length - submitted.length,
      sampleToSubmit: frameStats(submitted),
      report,
    };
  } finally {
    renderer.dispose();
    sim.dispose();
  }
}
