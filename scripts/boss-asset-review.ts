import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { compileCharacterAssetText } from '@voxkera/voxel-core';
import { build } from 'vite';
import { chromium } from 'playwright';
import type { reviewBoss } from '../tests/e2e/boss-review/main';

const [output, ...files] = process.argv.slice(2);
if (!output || !files.length)
  throw Error('Usage: tsx scripts/boss-asset-review.ts <new-directory> <recipe.json> [...]');
mkdirSync(output);
const built = await build({
  configFile: false,
  logLevel: 'error',
  resolve: { dedupe: ['@babylonjs/core'] },
  build: {
    target: 'es2022',
    write: false,
    lib: { entry: resolve('tests/e2e/boss-review/main.ts'), name: 'BossReview', formats: ['iife'] },
  },
});
const bundle = Array.isArray(built) ? built[0] : built;
if (!bundle || !('output' in bundle)) throw Error('No bundle');
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
try {
  for (const [i, file] of files.entries()) {
    const folder = join(output, String(i + 1));
    mkdirSync(folder);
    const save = (report: object) =>
      writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    const meta: Record<string, unknown> = { file, browser: browser.version() };
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    try {
      if (statSync(file).size > 1000000) throw Error('Input exceeds 1 MB');
      const data = readFileSync(file);
      meta.sha256 = createHash('sha256').update(data).digest('hex');
      const parsed = compileCharacterAssetText(
        new TextDecoder('utf8', { fatal: true }).decode(data),
      );
      if (!parsed.ok) throw Error(JSON.stringify(parsed.errors));
      const { recipe, metrics } = parsed.asset;
      meta.id = recipe.id;
      meta.metrics = metrics;
      meta.shapes = recipe.parts.reduce((n, p) => n + p.shapes.length, 0);
      const missing = [
        'idle',
        'walk',
        'hurt',
        'die',
        'boss-slam',
        'boss-sweep',
        'boss-channel',
        'boss-ring',
      ].filter(
        (id) =>
          !recipe.clips.some(
            (c) =>
              c.id === id &&
              c.loop === ['idle', 'walk'].includes(id) &&
              (!id.startsWith('boss-') || c.duration === 1),
          ),
      );
      if (missing.length) throw Error('Invalid boss clips: ' + missing.join(', '));
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setContent('<style>body{margin:0}</style><canvas></canvas>');
      await page.addScriptTag({ content: bundle.output[0].code });
      const { images, ...evidence }: Awaited<ReturnType<typeof reviewBoss>> = await page.evaluate(
        (r) => window.reviewBoss(r),
        recipe,
      );
      if (errors.length) throw Error(errors.join('\n'));
      for (const [name, base64] of Object.entries(images))
        writeFileSync(join(folder, name + '.png'), Buffer.from(base64, 'base64'));
      save({ ...meta, ...evidence, ok: true });
      console.log('PASS', file, metrics.voxels, evidence.combat.clip, evidence.preview.motion.walk);
    } catch (e) {
      save({ ...meta, ok: false, error: String(e) });
      console.error(file, String(e));
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
