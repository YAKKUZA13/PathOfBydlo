// Run against the local Vite + API pair. Only --save writes a card into the web app.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const id = process.argv[2];
assert.match(id ?? '', /^[a-z][a-z0-9-]+$/, 'Expected a terrace id');
const url = 'http://127.0.0.1:5173';
const browser = await chromium
  .launch({ channel: process.env.BROWSER_CHANNEL })
  .catch(() => chromium.launch({ channel: 'chrome' }));
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 840 } });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });
  const folder = 'artifacts/terraces/' + id;
  mkdirSync(folder, { recursive: true });
  await page.goto(url + '/#/play/' + id + '?mode=sandbox&class=witch&sim=main');
  await page.waitForFunction(
    () => window.__arpg?.snapshot()?.tick > 2 && window.__arpg.renderer.hasOverview,
  );
  const shot = async (name) => {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
        ),
    );
    await page.screenshot({ path: folder + '/' + name + '.png' });
  };
  await page.waitForFunction(() => window.__arpg.renderer.scene.isReady());
  await page
    .locator('.floor-change')
    .evaluate((el) => Promise.all(el.getAnimations().map((anim) => anim.finished)));
  await shot('start');
  const overview = page.getByRole('button', { name: 'Обзор ярусов' });
  await overview.click();
  await page.waitForFunction(() =>
    window.__arpg.renderer.overviewPins.some((pin) => pin.isEnabled()),
  );
  await shot('overview');
  const image = await page.evaluate(() =>
    window.__arpg.renderer.engine.getRenderingCanvas().toDataURL('image/webp', 0.94),
  );
  assert.ok(image.startsWith('data:image/webp;base64,'));
  await page.keyboard.press('m');
  await page.waitForFunction(() =>
    window.__arpg.renderer.overviewPins.every((pin) => !pin.isEnabled()),
  );
  await page.setViewportSize({ width: 412, height: 860 });
  await overview.click();
  await shot('portrait');
  // Inspect each lower cutaway independently. This is a visual probe only.
  // The simulation test walks the stairs and defeats the boss.
  await page.setViewportSize({ width: 1360, height: 840 });
  const count = await page.evaluate(() => window.__arpg.renderer.floors.length);
  for (let i = 1; i < count; i++) {
    await page.evaluate((index) => {
      const { renderer, sim } = window.__arpg;
      const floor = renderer.floors[index].floor;
      const arrival = floor.tiles.find((t) => t.to > floor.base && t.from === floor.base);
      const room = floor.tiles.find(
        (t) =>
          t.kind === 'court' &&
          t.x === arrival.x &&
          Math.abs(t.z + t.depth / 2 - (arrival.z - arrival.depth / 2)) < 0.001,
      );
      if (!room) throw Error('Missing arrival room on floor ' + index);
      Object.assign(sim.debug.player(), { x: room.x, z: room.z });
    }, i);
    await page.waitForFunction(
      (index) => window.__arpg.renderer.activeFloor.floor.index === index,
      i,
    );
    await page.waitForFunction(
      () =>
        document.querySelector('.floor-change')?.textContent === window.__arpg.renderer.floorName,
    );
    await page.waitForFunction(() => window.__arpg.renderer.scene.isReady());
    await page
      .locator('.floor-change')
      .evaluate((el) => Promise.all(el.getAnimations().map((anim) => anim.finished)));
    await shot('floor-' + i);
  }
  assert.deepEqual(errors, []);
  if (process.argv.includes('--save'))
    writeFileSync(
      'apps/web/src/assets/locations/' + id + '-' + id + '-v1.webp',
      Buffer.from(image.split(',')[1], 'base64'),
    );
  console.log('OK', folder, process.argv.includes('--save') ? 'card saved' : '');
} finally {
  await browser.close();
}
