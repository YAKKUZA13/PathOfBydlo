import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';

it('attributes allocations from archived maps and prefers a current plain map', () => {
  const dist = mkdtempSync(join(tmpdir(), 'pob-profile-'));
  try {
    mkdirSync(join(dist, 'assets'));
    const map = join(dist, 'assets/app.js.map');
    const profile = join(dist, 'case.heapprofile');
    const callFrame = {
      url: 'http://localhost/dist/assets/app.js',
      lineNumber: 0,
      columnNumber: 0,
      functionName: 'a',
    };
    const sourceMap = (source: string) =>
      JSON.stringify({ version: 3, sources: [source], names: [], mappings: 'AAAA' });
    writeFileSync(
      profile,
      JSON.stringify({
        head: { id: 1, callFrame, children: [] },
        samples: [{ nodeId: 1, size: 128 }],
      }),
    );
    const analyze = () => {
      const args = ['scripts/summarize-allocation-profile.mjs', dist, profile];
      return JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' })).case;
    };
    expect(analyze().routes).toEqual({});
    writeFileSync(map + '.gz', gzipSync(sourceMap('apps/web/src/snapshot-transport.ts')));
    expect(analyze()).toMatchObject({ total: 128, routes: { compactDecoder: 128 } });
    writeFileSync(map, sourceMap('apps/web/src/local-simulation.ts'));
    expect(analyze().routes).toEqual({ receiver: 128 });
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
