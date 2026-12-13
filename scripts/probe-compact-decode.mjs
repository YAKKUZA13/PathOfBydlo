import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, platform, release } from 'node:os';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CompactSnapshotReader, CompactSnapshotWriter } from '../apps/web/src/snapshot-transport.ts';

const { values } = parseArgs({ options: {
  blocks: { type: 'string', default: '3' },
  frames: { type: 'string', default: '32' },
  output: { type: 'string', default: 'artifacts/stage-iv/r11-decode-allocations.json' },
} });
const blocks = Number(values.blocks);
const frames = Number(values.frames);
assert.ok(Number.isInteger(blocks) && blocks >= 1);
assert.ok(Number.isInteger(frames) && frames >= 1);
const output = resolve(values.output);
const count = 1000;
const warmup = 12;
const seed = 1348;
const workloads = [
  { id: 'repeat-sparse', pullsPerTick: 2, dirty: .1, sidecar: 0, turn: false },
  { id: 'repeat-sparse-with-sidecars', pullsPerTick: 2, dirty: .1, sidecar: .25, turn: false },
  { id: 'moving', pullsPerTick: 1, dirty: 1, sidecar: 0, turn: false },
  { id: 'moving-and-turning', pullsPerTick: 1, dirty: 1, sidecar: 0, turn: true },
];
const modes = ['fresh', 'share-unchanged'];

function createFixture() {
  const entities = Array.from({ length: count }, (_, index) => ({
    id: `mob-${index}`, kind: 'mob', faction: 'enemy', archetypeId: 'arena-mob',
    pose: { position: { x: index * .03125, y: 0, z: (index % 80) * .5 }, facing: { x: 0, z: 1 } },
    radius: .375, hp: 100, maxHp: 100, mana: 5, maxMana: 5, secondary: 0, maxSecondary: 0,
    energyShield: 0, energyShieldMax: 0, locomotion: 'walk',
    encounterId: 'scalability', statusIds: [], statusStacks: {}, cooldowns: {},
  }));
  return {
    tick: 0, runId: 'r11', rngStateHash: 'fixed', contentHash: 'synthetic-s6',
    dungeonRevisionHash: 'synthetic-s6', eventSequence: 0, entities,
    attemptsRemaining: 3, outcome: null,
  };
}

function probe(policy, workload) {
  const writer = new CompactSnapshotWriter('transfer');
  const reader = new CompactSnapshotReader({ policy, countHotObjects: true });
  const snapshot = createFixture();
  const samples = [];
  let finalSnapshot;
  for (let frame = 0; frame < warmup + frames; frame++) {
    if (frame % workload.pullsPerTick === 0) {
      snapshot.tick++;
      for (let index = 0; index < count * workload.dirty; index++) {
        const row = (index * 17 + snapshot.tick * 59 + seed) % count;
        const { position, facing } = snapshot.entities[row].pose;
        position.x += 1 / 1024;
        if (workload.turn) facing.x += 1 / 1024;
      }
      for (let index = 0; index < count * workload.sidecar; index++) {
        snapshot.entities[index].cooldowns = { strike: (snapshot.tick % 9) + 1 };
      }
    }
    const state = writer.write(snapshot, snapshot.eventSequence);
    assert.ok(state);
    const sent = structuredClone(state, { transfer: [state.location.buffer] });
    const at = performance.now();
    const read = reader.read(sent);
    const decodeMs = performance.now() - at;
    finalSnapshot = read.snapshot;
    writer.acknowledge(sent.location.epoch, sent.revision);
    const location = { ...sent.location, sequence: sent.sequence };
    const returned = structuredClone(location, { transfer: [location.buffer] });
    assert.ok(writer.release(returned));
    if (frame >= warmup) samples.push({
      tick: snapshot.tick, decodeMs, hotObjectAllocations: read.hotObjectAllocations, binaryBytes: read.bytes,
    });
  }
  const equalityHash = createHash('sha256').update(JSON.stringify(finalSnapshot)).digest('hex');
  reader.clearReuseCache();
  return { policy, equalityHash, samples };
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return (sorted[Math.floor(sorted.length / 2)] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2;
}

function sum(trial) {
  const counts = { entities: 0, poses: 0, positions: 0, facings: 0 };
  for (const sample of trial.samples) for (const key of Object.keys(counts)) counts[key] += sample.hotObjectAllocations[key];
  return { ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}

const trials = [];
for (let block = 0; block < blocks; block++) for (const workload of workloads) {
  const order = block % 2 ? modes.toReversed() : modes;
  const paired = order.map(policy => ({ block, workload: workload.id, ...probe(policy, workload) }));
  assert.equal(paired[0].equalityHash, paired[1].equalityHash);
  trials.push(...paired);
}
const summaries = workloads.map(workload => {
  const variants = {};
  for (const policy of modes) {
    const rows = trials.filter(trial => trial.workload === workload.id && trial.policy === policy);
    variants[policy] = {
      trialAllocations: rows.map(sum),
      trialDecodeMedianMs: rows.map(trial => median(trial.samples.map(sample => sample.decodeMs))),
    };
  }
  return { workload: workload.id, variants };
});

await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({
  seed, count, frames, warmup, blocks, workloads, trials, summaries,
  environment: { node: process.version, os: platform(), release: release(), cpu: cpus()[0]?.model },
  units: { timings: 'ms', allocations: 'explicit hot decoded row objects', bytes: 'B' },
  observations: {
    allocations: 'Exact entity, pose, position and facing JS object constructions. Counts exclude typed views, envelopes, entity arrays, packet clone, other heap and sidecars.',
    scope: 'Deterministic S6-shaped consumer probe. Transfer still detaches and returns each buffer. Instrumented decode timing includes allocation counters.',
  },
}, null, 2));
console.log(`R11 decoder allocation probe wrote ${trials.length} trials to ${output}`);
