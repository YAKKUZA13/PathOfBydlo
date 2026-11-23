import { resolve } from 'node:path';
import { createApp } from './app';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const storePath = process.env.ARPG_DB ?? resolve(process.cwd(), 'data', 'db.json');

const app = createApp({ storePath, demoAuth: process.env.ARPG_DEMO_AUTH === '1' });
const actual = await app.listen(port, host);
// eslint-disable-next-line no-console
console.log(`[voxkera-arpg] API listening on http://${host}:${actual}`);
// eslint-disable-next-line no-console
console.log(`[voxkera-arpg] store: ${storePath}`);

const shutdown = (): void => {
  void app.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
