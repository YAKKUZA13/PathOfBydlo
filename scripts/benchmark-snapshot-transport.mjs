import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, platform, release } from 'node:os';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import {
  CompactSnapshotReader,
  CompactSnapshotWriter,
} from '../apps/web/src/snapshot-transport.ts';

const now = () => performance.timeOrigin + performance.now();
const seed = 1348;
const warmup = 12;

function createFixture(count) {
  const entities = Array.from({ length: count }, (_, index) => ({
    id: `mob-${index}`,
    kind: 'mob',
    faction: 'enemy',
    archetypeId: 'arena-mob',
    pose: { position: { x: index * 0.03125, y: 0, z: (index % 80) * 0.5 }, facing: { x: 0, z: 1 } },
    radius: 0.375,
    hp: 100,
    maxHp: 100,
    mana: 5,
    maxMana: 5,
    secondary: 0,
    maxSecondary: 0,
    energyShield: 0,
    energyShieldMax: 0,
    locomotion: 'walk',
    action: undefined,
    dodgeStartTick: undefined,
    form: undefined,
    aim: undefined,
    healCharges: undefined,
    encounterId: 'scalability',
    statusIds: [],
    statusStacks: {},
    cooldowns: {},
  }));
  return {
    tick: 0,
    runId: 's6',
    rngStateHash: 'fixed',
    contentHash: 'synthetic-s6',
    dungeonRevisionHash: 'synthetic-s6',
    eventSequence: 0,
    entities,
    attemptsRemaining: 3,
    outcome: null,
  };
}

function runWorker() {
  const { count, ratio, mode, burst } = workerData;
  const snapshot = createFixture(count);
  const writer = mode === 'clone' ? null : new CompactSnapshotWriter(mode);
  const edits = Math.round(count * ratio);
  let previousEnqueueMs = null;
  let stateSent;

  parentPort.on('message', (message) => {
    if (message.kind === 'return') {
      assert.ok(writer.release(message.location));
      return;
    }
    if (stateSent) {
      assert.equal(message.ack.sequence, stateSent.sequence);
      assert.equal(message.ack.eventThrough, stateSent.eventThrough);
      writer.acknowledge(stateSent.location.epoch, stateSent.revision);
    }
    const events = [];
    for (let step = 0; step < burst; step++) {
      snapshot.tick++;
      for (let index = 0; index < edits; index++) {
        const row = (index * 17 + snapshot.tick * 59 + seed) % count;
        const position = snapshot.entities[row].pose.position;
        position.x += 1 / 1024;
      }
      if (snapshot.tick % 5 === 0)
        events.push({ kind: 'EncounterStarted', tick: snapshot.tick, encounterId: 'scalability' });
    }
    snapshot.eventSequence += events.length;
    const encodeAt = now();
    stateSent = writer?.write(snapshot, snapshot.eventSequence);
    if (writer) assert.ok(stateSent, 'The consumed lease should already have returned');
    const location = stateSent?.location;
    const sentAt = now();
    const frame = {
      sentAt,
      encodeMs: sentAt - encodeAt,
      previousEnqueueMs,
      transferredBackingBytes: location?.kind === 'transfer' ? location.buffer.byteLength : null,
      sharedBytesWritten: location?.kind === 'shared' ? stateSent.binaryBytes : null,
      binaryBytes: stateSent?.binaryBytes ?? null,
      retainedBinaryBytes: writer?.retainedBytes ?? null,
      events,
      snapshot: stateSent ? null : snapshot,
      state: stateSent,
    };
    if (location?.kind === 'transfer') parentPort.postMessage(frame, [location.buffer]);
    else parentPort.postMessage(frame);
    previousEnqueueMs = now() - sentAt;
  });
}

const median = (series) => {
  const values = series.slice().sort((a, b) => a - b);
  return values.length
    ? (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)]) / 2
    : null;
};

async function trial(mode, count, ratio, burst, frames) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { mode, count, ratio, burst },
  });
  const reader = new CompactSnapshotReader();
  let ack;
  let events = 0;
  let consumed;
  const samples = [];
  try {
    for (let frame = 0; frame < warmup + frames; frame++) {
      const receive = once(worker, 'message');
      worker.postMessage({ kind: 'pull', ack });
      const [packet] = await receive;
      const deliveredAt = now();
      const read = packet.state ? reader.read(packet.state) : null;
      const decodeMs = now() - deliveredAt;
      consumed = read?.snapshot ?? packet.snapshot;
      events += packet.events.length;
      assert.equal(consumed.tick, (frame + 1) * burst);
      assert.equal(consumed.eventSequence, events);
      if (packet.state) {
        const { location, sequence, eventThrough } = packet.state;
        assert.equal(eventThrough, events);
        ack = { sequence, eventThrough };
        if (location.kind === 'transfer') {
          worker.postMessage({ kind: 'return', location: { ...location, sequence } }, [
            location.buffer,
          ]);
          assert.equal(location.buffer.byteLength, 0);
        }
      }
      const previous = samples.at(-1);
      if (previous) {
        previous.enqueueMs = packet.previousEnqueueMs;
        previous.observedTransportCpuMs =
          previous.encodeMs + previous.enqueueMs + previous.decodeMs;
      }
      if (frame >= warmup)
        samples.push({
          encodeMs: packet.encodeMs,
          deliveryMs: deliveredAt - packet.sentAt,
          decodeMs,
          enqueueMs: null,
          observedTransportCpuMs: null,
          hotBinaryBytes: packet.binaryBytes,
          transferredBackingBytes: packet.transferredBackingBytes,
          sharedBytesWritten: packet.sharedBytesWritten,
          sharedBytesRead: mode === 'shared' ? read.bytes : null,
          retainedBinaryBytes: packet.retainedBinaryBytes,
          explicitCopyBytes: null,
          hiddenStructuredCloneBytes: null,
          dirtyRows: read?.dirtyRows ?? null,
        });
    }
    const positionChecksum = consumed.entities.reduce(
      (sum, entity) => sum + entity.pose.position.x,
      0,
    );
    return {
      mode,
      count,
      ratio,
      burst,
      events,
      positionChecksum,
      samples,
      medianMs: {
        encode: median(samples.map((sample) => sample.encodeMs)),
        enqueue: median(
          samples.flatMap((sample) => (sample.enqueueMs === null ? [] : [sample.enqueueMs])),
        ),
        delivery: median(samples.map((sample) => sample.deliveryMs)),
        decode: median(samples.map((sample) => sample.decodeMs)),
        elapsed: median(
          samples.map((sample) => sample.encodeMs + sample.deliveryMs + sample.decodeMs),
        ),
        observedTransportCpu: median(
          samples.flatMap((sample) =>
            sample.observedTransportCpuMs === null ? [] : [sample.observedTransportCpuMs],
          ),
        ),
      },
    };
  } finally {
    await worker.terminate();
  }
}

async function benchmark() {
  const { values } = parseArgs({
    options: {
      blocks: { type: 'string', default: '3' },
      frames: { type: 'string', default: '32' },
      output: { type: 'string', default: 'artifacts/scalability/transport-s6.json' },
    },
  });
  const blocks = Number(values.blocks);
  const frames = Number(values.frames);
  assert.ok(Number.isInteger(blocks) && blocks >= 1);
  assert.ok(Number.isInteger(frames) && frames >= 1);
  const modes = ['clone', 'transfer', 'shared'];
  const trials = [];
  for (let block = 0; block < blocks; block++) {
    for (const count of [100, 1000, 5000])
      for (const ratio of [0.01, 1]) {
        const burst = ratio === 0.01 ? 3 : 1;
        const start = block % modes.length;
        const order = modes.slice(start).concat(modes.slice(0, start));
        let checksum;
        for (const mode of order) {
          const result = await trial(mode, count, ratio, burst, frames);
          checksum ??= result.positionChecksum;
          assert.equal(result.positionChecksum, checksum);
          trials.push({ block, ...result });
          console.log(
            `S6 ${block + 1} ${count} ${ratio} ${mode} ${result.medianMs.elapsed.toFixed(3)} ms`,
          );
        }
      }
  }
  const output = resolve(values.output);
  await mkdir(dirname(output), { recursive: true });
  const paired = [];
  for (const count of [100, 1000, 5000])
    for (const ratio of [0.01, 1])
      for (const mode of modes.slice(1)) {
        const cases = trials.filter((trial) => trial.count === count && trial.ratio === ratio);
        const pairs = cases
          .filter((trial) => trial.mode === mode)
          .map((candidate) => {
            const baseline = cases.find(
              (trial) => trial.mode === 'clone' && trial.block === candidate.block,
            );
            const delta = (metric) => ({
              baselineMs: baseline.medianMs[metric],
              candidateMs: candidate.medianMs[metric],
              deltaPct:
                baseline.medianMs[metric] && candidate.medianMs[metric] !== null
                  ? 100 * (candidate.medianMs[metric] / baseline.medianMs[metric] - 1)
                  : null,
            });
            return {
              block: candidate.block,
              elapsed: delta('elapsed'),
              observedTransportCpu: delta('observedTransportCpu'),
            };
          });
        const summarize = (metric) => {
          const changes = pairs.flatMap((pair) =>
            pair[metric].deltaPct === null ? [] : [pair[metric].deltaPct],
          );
          return {
            medianDeltaPct: median(changes),
            wins: changes.filter((change) => change < 0).length,
            validPairs: changes.length,
          };
        };
        paired.push({
          count,
          ratio,
          mode,
          pairs,
          elapsed: summarize('elapsed'),
          observedTransportCpu: summarize('observedTransportCpu'),
        });
      }
  await writeFile(
    output,
    JSON.stringify(
      {
        seed,
        frames,
        warmup,
        blocks,
        environment: {
          node: process.version,
          os: platform(),
          release: release(),
          cpu: cpus()[0]?.model,
        },
        units: { timings: 'ms', bytes: 'B' },
        observations: {
          delivery:
            'Elapsed emission-to-handler time includes the synchronous enqueue, scheduling and runtime cloning.',
          elapsed: 'Encode + delivery + decode, with enqueue counted only once.',
          observedTransportCpu:
            'Synchronous encode, postMessage enqueue and explicit decode wall time. Hidden structured-clone delivery CPU is unavailable.',
          binary:
            'Encoded hot rows, header and page versions. Structured metadata and object clone sizes are unavailable.',
          retained:
            'Writer binary mirror plus fixed slot capacity only. Runtime heaps and metadata are unavailable.',
        },
        trials,
        paired,
      },
      null,
      2,
    ),
  );
}

if (isMainThread) await benchmark();
else runWorker();
