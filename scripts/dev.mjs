#!/usr/bin/env node
/**
 * Runs the API and the Vite dev server together so `npm run dev` never leaves
 * the client pointing at a dead proxy (502).
 */
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const node = process.execPath;
const children = [];
let shuttingDown = false;

function start(name, args, cwd) {
  const child = spawn(node, args, {
    cwd,
    env: { ...process.env, FORCE_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  child.stdout.on('data', (chunk) => process.stdout.write(`[${name}] ${chunk}`));
  child.stderr.on('data', (chunk) => process.stderr.write(`[${name}] ${chunk}`));
  child.on('exit', (code) => {
    if (shuttingDown) return;
    console.error(`[${name}] exited with code ${code ?? 'unknown'}; stopping the other process.`);
    shutdown(code ?? 1);
  });
  return child;
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  setTimeout(() => process.exit(code), 120);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

start(
  'api',
  [resolve(root, 'node_modules/tsx/dist/cli.mjs'), resolve(root, 'apps/server/src/index.ts')],
  root,
);
start(
  'web',
  [resolve(root, 'node_modules/vite/bin/vite.js'), '--port', '5173', '--host', '127.0.0.1'],
  resolve(root, 'apps/web'),
);

console.log('[dev] API on http://127.0.0.1:8787 · web on http://127.0.0.1:5173');
