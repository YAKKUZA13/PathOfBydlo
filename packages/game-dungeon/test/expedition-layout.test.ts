import { expect, it } from 'vitest';
import { createExpeditionLayout } from '../src/expedition-layout';

it('adds a separate passage but still leads through every required chamber', () => {
  for (const wide of [false, true]) {
    for (const seed of [0, 29, 123, 663118744, 0xffffffff]) {
      const { floor, columns, rows, rooms, alternate, alternateFrom } = createExpeditionLayout(
        seed,
        wide,
      );
      type Room = (typeof rooms)[number];
      const inside = (x: number, z: number, room: Room) =>
        Math.abs(x - room.x) < room.width / 2 && Math.abs(z - room.z) < room.depth / 2;
      const reachable = (
        start: Room,
        exit: Room,
        allowed: (x: number, z: number, cell: number) => boolean,
      ) => {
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
            const next = nz * columns + nx;
            if (!floor[next] || visited.has(next) || !allowed(nx, nz, next)) continue;
            visited.add(next);
            queue.push(next);
          }
        }
        return false;
      };
      const start = rooms[0]!,
        exit = rooms[rooms.length - 1]!;
      const fork = rooms[alternateFrom]!,
        join = rooms[alternateFrom + 1]!;
      const side = new Set(alternate);
      expect(side.size).toBeGreaterThanOrEqual(3);
      expect(reachable(start, exit, (_, _z, cell) => !side.has(cell))).toBe(true);
      expect(
        reachable(
          fork,
          join,
          (x, z, cell) => side.has(cell) || inside(x, z, fork) || inside(x, z, join),
        ),
      ).toBe(true);
      for (const room of rooms.slice(1, -1))
        expect(reachable(start, exit, (x, z) => !inside(x, z, room))).toBe(false);
    }
  }
});
