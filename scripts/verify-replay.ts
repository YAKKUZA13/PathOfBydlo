import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import { defaultBuildFor, resolveBuild, type CombatCommand } from '@arpg/game-domain';
import { compileDungeon } from '@arpg/game-dungeon';
import { Simulation, ValidationPlayer } from '@arpg/game-simulation';
import { replay } from '../tests/e2e/replay/main';
const output = resolve('artifacts/acceptance/replay');
mkdirSync(output, { recursive: true });
const dungeon = compileDungeon(CRYPT_OF_ASHES, CONTENT_CATALOG),
  resolved = resolveBuild(CONTENT_CATALOG, defaultBuildFor(CONTENT_CATALOG, 'witch'));
const sim = new Simulation({
    runId: 'cross-runtime',
    seed: 42,
    catalog: CONTENT_CATALOG,
    dungeon,
    build: resolved,
    rulesetVersion: CONTENT_CATALOG.combatRulesetVersion,
  }),
  bot = new ValidationPlayer(dungeon, resolved),
  trace: CombatCommand[] = [];
while (sim.currentTick < 36000 && !sim.getSnapshot().outcome) {
  const commands = bot.commands(sim.getSnapshot(), sim.currentTick);
  trace.push(...commands);
  for (const c of commands) sim.enqueue(c);
  bot.observe(sim.step({ checksum: false }).events);
}
assert.equal(sim.getResult()?.outcome, 'victory');
const ticks = sim.currentTick;
sim.dispose();
const node = replay(trace, ticks);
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
  const chromiumResult = await page.evaluate(
    ({ trace, ticks }) => (globalThis as any).replay(trace, ticks),
    { trace, ticks },
  );
  assert.deepEqual(chromiumResult, node);
  const report = {
    ok: true,
    ticks,
    commandCount: trace.length,
    checkpoints: node.hashes.length,
    finalHash: node.finalHash,
    outcome: node.result?.outcome,
    browser: await browser.version(),
    comparison:
      'exact canonical dynamic state checksums (1e-4 number precision) and transport snapshot',
  };
  writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(report);
} finally {
  await browser?.close();
  await new Promise<void>((r) => server.httpServer.close(() => r()));
}
