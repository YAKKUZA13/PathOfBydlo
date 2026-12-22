import { describe, expect, it } from 'vitest';
import type { RunStepRequest, RunStepResponse } from '@arpg/game-protocol';
import { RemoteInput, releaseControls } from '../../apps/web/src/remote-input';
import { networkTrial } from '../../scripts/gameplay-network';
import { makeSim } from '../../packages/game-simulation/test/helpers';
import { spawnMobEntity } from '../../packages/game-simulation/src/state';
import { processCommands } from '../../packages/game-simulation/src/commands';
import { resolveHitAttempt } from '../../packages/game-simulation/src/combat';
import { parseCommands } from '../../apps/server/src/commands';

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
function fixture() {
  const sim = makeSim();
  const snapshot = sim.getSnapshot();
  const applied: number[] = [],
    errors: unknown[] = [],
    requests: RunStepRequest[] = [];
  const reply = (serverTick: number): RunStepResponse => ({
    serverTick,
    snapshot,
    events: [],
    stateHash: '',
    finished: false,
  });
  let committed = 0;
  const transport = {
    step: async (batch: RunStepRequest) => {
      requests.push(batch);
      committed = batch.expectedTick + 6;
      return reply(committed);
    },
    status: async () => ({
      serverTick: committed,
      snapshot,
      runId: 'test',
      status: 'active' as const,
    }),
    apply: (r: { serverTick: number }) => {
      applied.push(r.serverTick);
    },
    fail: (e: unknown) => {
      errors.push(e);
    },
  };
  const input = new RemoteInput(0, transport);
  return { input, requests, transport, applied, errors, reply };
}

describe('six-tick authoritative input', () => {
  it('matches training events and hashes with two windows in flight and 0–12 inputs per tick', async () => {
    const row = await networkTrial(30, 150, 12);
    expect(row.display.n).toBe(12);
    expect(row.confirmation.max).toBeLessThanOrEqual(250);
    expect(row.display.p95).toBeGreaterThan(row.confirmation.p95);
  }, 20000);

  it('applies a same-tick terminal receipt once with two windows in flight', async () => {
    const { input, transport, reply, applied } = fixture();
    for (let i = 0; i < 6; i++) input.sample([]);
    await flush();
    transport.step = async () => ({ ...reply(6), finished: true });
    for (let i = 0; i < 12; i++) input.sample([]);
    await flush();
    expect(applied).toEqual([6, 6]);
    expect(input.canSample).toBe(false);
  });

  it('preserves played ticks across blur and releases once on resume', async () => {
    const { input, requests } = fixture();
    input.sample([]);
    input.sample([{ kind: 'guard', enabled: true, tick: 1, actorId: 'player' }]);
    input.reset();
    input.reset();
    while (input.tick < 6) input.sample([]);
    await flush();
    expect(requests[0]!.commands).toEqual([
      { kind: 'guard', enabled: true, tick: 1, actorId: 'player' },
      ...releaseControls(2),
    ]);
    const sim = makeSim();
    for (const c of parseCommands(requests[0]!.commands)) sim.enqueue(c);
    for (let i = 0; i < 6; i++) sim.step();
    expect(sim.debug.player()).toMatchObject({ guard: false, moveIntent: { x: 0, z: 0 } });
  });

  it('orders reversed responses and bounds sampling during a stall', async () => {
    const { input, transport, reply, applied } = fixture();
    let resume!: () => void;
    transport.step = async (b) => {
      if (!b.expectedTick)
        await new Promise<void>((resolve) => {
          resume = resolve;
        });
      return reply(b.expectedTick + 6);
    };
    while (input.canSample) input.sample([]);
    expect(input.tick).toBe(17);
    await flush();
    expect(applied).toEqual([]);
    resume();
    await flush();
    expect(applied).toEqual([6, 12]);
    expect(input.canSample).toBe(true);
  });

  it.each(['lost-before', 'lost-after', 'reordered'])(
    'reconciles %s without a duplicate commit',
    async (fault) => {
      const { input, transport, requests, errors, applied } = fixture();
      const commit = transport.step;
      let failed = false;
      transport.step = async (batch) => {
        if (!failed && batch.expectedTick === (fault === 'reordered' ? 6 : 0)) {
          failed = true;
          if (fault === 'lost-after') await commit(batch);
          throw { code: fault === 'reordered' ? 'TICK_MISMATCH' : 'NETWORK' };
        }
        return commit(batch);
      };
      for (let i = 0; i < 6; i++) input.sample([]);
      if (fault === 'lost-before') await flush();
      for (let i = 0; i < 6; i++) input.sample([]);
      await flush();
      expect(errors).toEqual([]);
      expect(requests.map((b) => b.expectedTick)).toEqual([0, 6]);
      expect(applied.at(-1)).toBe(12);
    },
  );

  it('parries a frontal hit exactly on offsets 0 through 6 across batch boundaries', async () => {
    const { input, requests } = fixture();
    for (let tick = 0; tick < 18; tick++) {
      if (!input.canSample) await flush();
      input.sample(tick === 5 ? [{ kind: 'parry', actorId: 'player', tick }] : []);
    }
    const commands = requests.flatMap((r) => parseCommands(r.commands));
    expect(commands).toEqual([{ kind: 'parry', actorId: 'player', tick: 5 }]);
    for (let offset = -1; offset <= 7; offset++) {
      const sim = makeSim();
      for (const c of commands) sim.enqueue(c);
      while (sim.currentTick < 5 + offset) sim.step();
      const world = sim.debug.world();
      processCommands(world, world.tick);
      const target = sim.debug.player();
      target.facing = { x: 0, z: -1 };
      const mob = spawnMobEntity(world, 'ash-stalker', 'test', target.x, target.z - 2);
      resolveHitAttempt(world, {
        sourceId: mob.id,
        targetId: target.id,
        actionInstanceId: 'test',
        skillId: 'mob.ash_stalker_claw',
        hitSequence: 1,
        damage: [{ type: 'physical', baseAmount: 30, tags: [] }],
        avoidance: 'dodgeableStrike',
        blockable: true,
        parryable: true,
        staggerPower: 0,
        knockbackDistance: 0,
        hitPoint: { x: target.x, z: target.z },
        damageMultiplier: 1,
        critChance: 0,
        critMultiplier: 1.5,
      });
      expect(
        world.events.some((e) => e.kind === 'ParrySucceeded'),
        String(offset),
      ).toBe(offset >= 0 && offset < 7);
      expect(target.hp < target.maxHp).toBe(offset < 0 || offset >= 7);
    }
  });
});
