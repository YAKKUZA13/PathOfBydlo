import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { xpForLevel, type CombatCommand, type Vec2 } from '@arpg/game-domain';
import { ValidationPlayer } from '@arpg/game-simulation';
import { ensureHero } from '../apps/server/src/accounts';
import { RunManager } from '../apps/server/src/runs';
import { JsonStore } from '../apps/server/src/store';
import { makeReplaySimulation, replay } from '../tests/e2e/replay/main';
const output = resolve('artifacts/acceptance/replay');
mkdirSync(output, { recursive: true });
function record(
  name: string,
  map: 'legacy' | 'courtyard',
  approach: readonly Vec2[],
  expectedFirstGroup?: string,
) {
  const runId = `replay-${name.replaceAll(' ', '-')}`;
  const sim = makeReplaySimulation(map, runId);
  const bot = new ValidationPlayer(sim.setUp.dungeon, sim.setUp.build);
  const trace: CombatCommand[] = [];
  const cleared: string[] = [];
  let waypoint = 0;
  let completions = 0;
  try {
    while (sim.currentTick < 36000 && !sim.getSnapshot().outcome) {
      const snapshot = sim.getSnapshot();
      const tick = sim.currentTick;
      const target = approach[waypoint];
      let commands: CombatCommand[];
      if (target) {
        const player = snapshot.entities.find((e) => e.kind === 'player')!;
        const x = target.x - player.pose.position.x;
        const z = target.z - player.pose.position.z;
        const distance = Math.hypot(x, z);
        const arrived = distance < 0.23;
        if (arrived) waypoint++;
        commands = [
          {
            kind: 'move',
            tick,
            actorId: 'player',
            dir: arrived ? { x: 0, z: 0 } : { x: x / distance, z: z / distance },
          },
        ];
      } else {
        commands = bot.commands(snapshot, tick);
      }
      trace.push(...commands);
      for (const command of commands) sim.enqueue(command);
      const step = sim.step({ checksum: false });
      bot.observe(step.events);
      for (const event of step.events) {
        if (event.kind === 'EncounterCleared') cleared.push(event.encounterId);
        if (event.kind === 'RunCompleted') completions++;
      }
    }
    assert.equal(sim.getResult()?.outcome, 'victory', name);
    assert.equal(waypoint, approach.length, name);
    assert.equal(completions, 1, name);
    if (expectedFirstGroup) {
      assert.equal(cleared[0], expectedFirstGroup, name);
      assert.deepEqual([...cleared].sort(), ['court-watch', 'forecourt'], name);
      assert.equal(
        sim
          .getSnapshot()
          .entities.filter((entity) => entity.encounterId === 'ossuary' && entity.hp > 0).length,
        2,
        name,
      );
    }
    return { name, map, runId, trace, ticks: sim.currentTick, build: sim.setUp.build.build };
  } finally {
    sim.dispose();
  }
}

const runs = [
  record('ordered waves', 'legacy', []),
  record('open court', 'courtyard', [{ x: -14, z: 0 }], 'court-watch'),
  record(
    'north gallery',
    'courtyard',
    [
      { x: -18, z: -8 },
      { x: -4, z: -8 },
      { x: -1, z: -11 },
      { x: 8.5, z: -11 },
      { x: 8.5, z: -8.5 },
    ],
    'forecourt',
  ),
];
const alias = Object.fromEntries(
  ['domain', 'content', 'simulation', 'dungeon', 'editor', 'protocol', 'client'].map((name) => [
    `@arpg/game-${name}`,
    resolve(`packages/game-${name}/src/index.ts`),
  ]),
);
const config = {
  root: resolve('tests/e2e/replay'),
  configFile: false as const,
  resolve: { alias },
  build: { outDir: join(output, 'production'), emptyOutDir: true },
  logLevel: 'warn' as const,
};
await build(config);
const server = await preview({ ...config, preview: { port: 0, host: '127.0.0.1' } });
const address = server.httpServer.address();
assert.ok(address && typeof address === 'object');
const store = new JsonStore(
  join(mkdtempSync(join(tmpdir(), 'arpg-replay-')), 'db.json'),
  CONTENT_CATALOG,
);
let nextServerRun = 0;
const trusted = new RunManager(store, CONTENT_CATALOG, {
  seedFactory: () => 42,
  runIdFactory: () => runs[nextServerRun++]!.runId,
});
const user = store.data().users.user_002!;
ensureHero(store, user, CONTENT_CATALOG);
store.transaction((db) => {
  const hero = db.heroes[user.id]!;
  hero.level = runs[0]!.build.level;
  hero.xp = xpForLevel(hero.level);
});
let browser;
try {
  try {
    browser = await chromium.launch({ headless: true });
  } catch {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  }
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${address.port}`);
  await page.waitForFunction(() => typeof (globalThis as any).replay === 'function');
  const scenarios = [];
  for (const { name, runId, trace, ticks, map, build } of runs) {
    const node = replay(trace, ticks, map, runId);
    const chromiumResult = await page.evaluate(
      ({ trace, ticks, map, runId }) =>
        (globalThis as unknown as { replay: typeof replay }).replay(trace, ticks, map, runId),
      { trace, ticks, map, runId },
    );
    assert.deepEqual(chromiumResult, node, name);
    const authoritative = trusted.start(user, 'crypt-of-ashes', map === 'legacy' ? 1 : 2, build);
    let cursor = 0;
    let result;
    for (let tick = 0; tick < ticks; tick += 6) {
      const end = Math.min(tick + 6, ticks);
      const first = cursor;
      while (cursor < trace.length && trace[cursor]!.tick < end) cursor++;
      result = trusted.step(user, authoritative.runId, {
        expectedTick: tick,
        steps: end - tick,
        commands: trace.slice(first, cursor),
      });
    }
    assert.equal(result?.result?.outcome, 'victory', name);
    assert.equal(result.stateHash, node.finalHash, name);
    assert.deepEqual(result.snapshot, node.snapshot, name);
    scenarios.push({
      name,
      ticks,
      commandCount: trace.length,
      checkpoints: node.hashes.length,
      finalHash: node.finalHash,
      outcome: node.result?.outcome,
      serverMatched: true,
    });
  }
  const report = {
    ok: true,
    scenarios,
    browser: await browser.version(),
    comparison:
      'exact canonical dynamic state checksums (1e-4 number precision) and transport snapshot',
  };
  writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report);
} finally {
  await browser?.close();
  trusted.dispose();
  await new Promise<void>((r) => server.httpServer.close(() => r()));
}
