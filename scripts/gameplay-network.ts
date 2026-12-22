import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CombatCommand, CombatEvent } from '@arpg/game-domain';
import { Simulation } from '@arpg/game-simulation';
import { createApp } from '../apps/server/src/app';
import { RemoteInput } from '../apps/web/src/remote-input';
import { CombatTrace } from '../apps/web/src/combat-trace';

function distribution(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p: number) => Number(sorted[Math.ceil(sorted.length * p) - 1]!.toFixed(2));
  return {
    n: values.length,
    min: percentile(0.001),
    p50: percentile(0.5),
    p95: percentile(0.95),
    max: percentile(1),
  };
}

// Integer clock in thirds of a millisecond. Replay preassigned ticks, varying
// input phase within each tick. No real HTTP, worker, GPU or device timing.
export async function networkTrial(fps: 30 | 60, rtt: number, attacks = 36) {
  const folder = mkdtempSync(join(tmpdir(), 'arpg-network-'));
  const app = createApp({ storePath: join(folder, 'db.json'), seedFactory: () => 42 });
  try {
    const { runs, store } = app.context;
    const user = store.data().users.user_001!;
    const { runId } = runs.start(user, 'crypt-of-ashes');
    const authoritative = runs.getSimulation(runId)!;
    const local = new Simulation(authoritative.setUp);
    let time = 0,
      latest = authoritative.getSnapshot(),
      failure: unknown;
    const training = new CombatTrace(() => time / 3, fps);
    const trace = new CombatTrace(() => time / 3, fps);
    const deliveries: { time: number; deliver: () => void }[] = [];
    const localEvents: CombatEvent[] = [];
    const sent: CombatCommand[] = [];
    const received: CombatCommand[] = [];
    const remote = new RemoteInput(0, {
      trace,
      step: (batch) => {
        assert.equal(batch.expectedTick, authoritative.currentTick);
        assert.equal(batch.steps, 6);
        const wire = JSON.parse(JSON.stringify(batch));
        received.push(...wire.commands);
        const response = runs.step(user, runId, wire);
        assert.equal(response.stateHash, local.getStateHash());
        assert.deepEqual(response.events, localEvents.splice(0));
        return new Promise((resolve) =>
          deliveries.push({ time: time + rtt * 3, deliver: () => resolve(response) }),
        );
      },
      status: async () => runs.status(user, runId),
      apply: (r) => {
        latest = r.snapshot;
        trace.observe(latest, r.events);
      },
      fail: (e) => {
        failure = e;
      },
    });
    const ticks = Math.ceil((attacks * 37) / 6) * 6;
    const frameTicks = 60 / fps;
    for (
      let frame = frameTicks;
      frame <= ticks + Math.ceil((rtt * 3) / 50) + frameTicks;
      frame += frameTicks
    ) {
      const end = frame * 50;
      while (deliveries.length && deliveries[0]!.time <= end) {
        const next = deliveries.shift()!;
        time = next.time;
        next.deliver();
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      if (failure) throw failure;
      time = end;
      for (let tick = frame - frameTicks; tick < Math.min(ticks, frame); tick++) {
        assert.equal(remote.tick, tick);
        const commands: CombatCommand[] = [];
        const actorId = 'player';
        if (tick % 37 === 0 && tick / 37 < attacks) {
          time = 50 * tick + 1 + ((tick * 13) % 49);
          trace.press('basic');
          training.press('basic');
          time = end;
          commands.push({ kind: 'action-start', actionId: 'basic', actorId, tick });
        }
        for (let i = 0; i < tick % 12; i++)
          commands.push({
            kind: 'aim',
            actorId,
            tick,
            target: { kind: 'direction', value: { x: i / 12, z: -1 } },
          });
        trace.sample(commands);
        training.sample(commands);
        sent.push(...commands);
        for (const c of commands) local.enqueue(c);
        const step = local.step({ checksum: false, onCommand: training.applied });
        training.observe(step.snapshot, step.events);
        localEvents.push(...step.events);
        remote.sample(commands);
      }
      training.submit(local.getSnapshot());
      trace.submit(latest);
    }
    assert.deepEqual(received, sent);
    assert.equal(latest.tick, ticks - 1);
    const report = trace.report(),
      control = training.report();
    assert.equal(report.presses.length, attacks);
    const samples = report.presses.map((p, i) => {
      const base = control.presses[i]!;
      assert.equal(p.appliedTick, p.command!.tick);
      assert.equal(p.instanceId, base.instanceId);
      const ack = report.requests[p.request!]!.responseMs!;
      const visible = report.actions[p.instanceId!]!.firstFrameMs!;
      const localFrame = control.actions[base.instanceId!]!.firstFrameMs!;
      assert.ok(visible >= ack && localFrame >= p.pressedMs!);
      return {
        tick: p.appliedTick,
        trainingMs: localFrame - p.pressedMs!,
        ackMs: ack - p.pressedMs!,
        frameMs: visible - p.pressedMs!,
      };
    });
    return {
      fps,
      rtt,
      ticks,
      commands: sent.length,
      windows: report.requests.length,
      training: distribution(samples.map((s) => s.trainingMs)),
      confirmation: distribution(samples.map((s) => s.ackMs)),
      display: distribution(samples.map((s) => s.frameMs)),
      samples,
    };
  } finally {
    app.context.runs.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = [];
  for (const fps of [30, 60] as const)
    for (const rtt of [30, 80, 150]) rows.push(await networkTrial(fps, rtt));
  console.log(JSON.stringify(rows, null, 2));
}
