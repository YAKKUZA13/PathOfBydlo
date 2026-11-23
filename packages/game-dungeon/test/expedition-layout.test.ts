import { expect, it } from 'vitest';
import { createExpeditionLayout } from '../src/expedition-layout';

it('keeps every intermediate room on the only route from entrance to exit', () => {
  for (const wide of [false, true]) {
    for (const seed of [0, 29, 123, 663118744, 0xffffffff]) {
      const { floor, columns, rows, rooms } = createExpeditionLayout(seed, wide);
      const start = rooms[0]!;
      const exit = rooms[rooms.length - 1]!;
      const reachable = (blocked?: (typeof rooms)[number]) => {
        const visited = new Set<number>();
        const queue = [start.z * columns + start.x];
        visited.add(queue[0]!);
        for (const cell of queue) {
          const x = cell % columns;
          const z = Math.floor(cell / columns);
          if (x === exit.x && z === exit.z) return true;
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const nx = x + dx,
              nz = z + dz;
            if (nx < 0 || nz < 0 || nx >= columns || nz >= rows) continue;
            if (
              blocked &&
              Math.abs(nx - blocked.x) < blocked.width / 2 &&
              Math.abs(nz - blocked.z) < blocked.depth / 2
            )
              continue;
            const next = nz * columns + nx;
            if (!floor[next] || visited.has(next)) continue;
            visited.add(next);
            queue.push(next);
          }
        }
        return false;
      };
      expect(reachable()).toBe(true);
      for (const room of rooms.slice(1, -1)) expect(reachable(room)).toBe(false);
    }
  }
});
