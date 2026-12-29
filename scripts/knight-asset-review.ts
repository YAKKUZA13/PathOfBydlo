import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { CharacterRecipeV1 } from '@voxkera/engine-recipe';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { parseValidateCompile } from '@arpg/game-dungeon';
import type { DungeonDefinitionV1 } from '@arpg/game-domain';
import type { captureKnight } from '../tests/e2e/knight-review/main';
import { reviewKnightAsset } from '../packages/game-client/src/presentation/knight-review';

async function capture(recipe: CharacterRecipeV1, output: string, dungeon?: DungeonDefinitionV1) {
  const { build } = await import('vite');
  const { chromium } = await import('playwright');
  const built = await build({
    configFile: false,
    logLevel: 'error',
    resolve: { dedupe: ['@babylonjs/core'] },
    build: {
      target: 'es2022',
      write: false,
      lib: {
        entry: resolve('tests/e2e/knight-review/main.ts'),
        name: 'KnightReview',
        formats: ['iife'],
      },
    },
  });
  const bundle = Array.isArray(built) ? built[0] : built;
  if (!bundle || !('output' in bundle)) throw new Error('Expected one browser bundle');
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    channel: process.env.BROWSER_CHANNEL,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setContent('<canvas width="960" height="720"></canvas>');
    await page.addScriptTag({ content: bundle.output[0].code });
    const { images, ...evidence }: Awaited<ReturnType<typeof captureKnight>> = await page.evaluate(
      ({ candidate, level }) => window.captureKnight(candidate, level),
      { candidate: recipe, level: dungeon },
    );
    if (errors.length) throw new Error(errors.join('\n'));
    for (const [name, url] of Object.entries(images))
      await writeFile(join(output, name + '.png'), Buffer.from(url.split(',')[1]!, 'base64'), {
        flag: 'wx',
      });
    return { browser: browser.version(), ...evidence };
  } finally {
    await browser.close();
  }
}

const { positionals, values } = parseArgs({
  options: { capture: { type: 'string' }, dungeon: { type: 'string' } },
  allowPositionals: true,
});
if (positionals.length !== 1)
  throw new Error(
    'Usage: tsx scripts/knight-asset-review.ts <file.json> [--dungeon <level.json>] [--capture <new-directory>]',
  );
const file = resolve(positionals[0]!);
const bytes = await readFile(file);
const input = {
  file,
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
const result = isUtf8(bytes)
  ? reviewKnightAsset(new TextDecoder().decode(bytes))
  : ({
      ok: false,
      stage: 'input',
      issues: [{ path: '/', code: 'InvalidUtf8', message: 'Expected UTF-8 JSON' }],
    } as const);

async function review() {
  if (!result.ok) return { ...input, ...result };
  const { recipe, ...validation } = result;
  let level: DungeonDefinitionV1 | undefined;
  let dungeon;
  if (values.dungeon !== undefined) {
    const file = resolve(values.dungeon);
    const data = await readFile(file);
    const metadata = { file, sha256: createHash('sha256').update(data).digest('hex') };
    const failure = { ...input, dungeon: metadata, ok: false, stage: 'dungeon' };
    let decoded: unknown;
    try {
      decoded = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    } catch {
      return {
        ...failure,
        issues: [{ path: '/', code: 'InvalidDungeonJson', message: 'Expected UTF-8 dungeon JSON' }],
      };
    }
    const { parsed, validation: checks, compiled } = parseValidateCompile(decoded, CONTENT_CATALOG);
    if (!parsed.definition || !compiled) {
      return { ...failure, issues: checks?.diagnostics ?? parsed.diagnostics };
    }
    level = parsed.definition;
    dungeon = {
      ...metadata,
      id: compiled.id,
      dungeonRevisionHash: compiled.dungeonRevisionHash,
      seed: level.environment.seed,
    };
  }
  if (!values.capture) return { ...input, ...validation, dungeon };
  const output = resolve(values.capture);
  try {
    const evidence = await capture(recipe, output, level);
    if (dungeon && evidence.dungeonRevisionHash !== dungeon.dungeonRevisionHash)
      throw new Error('Rendered dungeon differs from validated revision');
    return { ...input, ...validation, dungeon, stage: 'capture', output, evidence };
  } catch (error) {
    return {
      ...input,
      ...validation,
      dungeon,
      ok: false,
      stage: 'capture',
      failure: String(error),
    };
  }
}

if (values.capture) await mkdir(values.capture);
const report = await review();
const json = JSON.stringify(report, null, 2);
if (values.capture)
  await writeFile(join(values.capture, 'report.json'), json + '\n', { flag: 'wx' });
console.log(json);
if (!report.ok) process.exitCode = 1;
