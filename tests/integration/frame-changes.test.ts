import { describe, it, expect } from 'vitest';
import { compileDungeon } from '@arpg/game-dungeon';
import {
  CONTENT_CATALOG as catalog,
  CHARACTER_RECIPES as recipes,
  CRYPT_OF_ASHES_COURTYARD,
} from '@arpg/game-content';
import type { FrameSnapshot } from '@arpg/game-domain';
import { openWorkshop, commitWorkshop, propose } from '../../apps/web/src/frame-changes';

const dungeon = compileDungeon(CRYPT_OF_ASHES_COURTYARD, catalog);
const world = { dungeon, catalog, recipes };
const spawn = { kind: 'spawn', encounter: 'court-watch', slot: 1, x: -8.25, z: -0.75 };
const color = { kind: 'color', character: 'ash-stalker', material: 'mane', rgb: [0.1, 0.8, 0.6] };
const targets = {
  recipes: [
    { character: 'ash-stalker', source: 'assets/characters/ash-stalker.json', palette: {} },
  ],
  residents: [
    {
      id: 'mob_0002',
      encounter: 'court-watch',
      slot: 1,
      position: { x: -7, z: -1.1 },
      radius: 0.5,
      zone: dungeon.encounters[0]!.spawnZone,
    },
  ],
};
const frame = {
  entities: [{ id: 'mob_0002', pose: { position: { x: -7, y: 0, z: -1.1 } } }],
} as unknown as FrameSnapshot;
function store() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
}
const answer = (patch: unknown) => JSON.stringify({ reason: 'test', patch });
describe('dev sandbox proposals', () => {
  it('replays both edits, guards against stale tabs and undoes one revision at a time', () => {
    const storage = store();
    const base = openWorkshop(world, storage);
    const a = propose(base, frame, targets, answer(spawn));
    expect(a.frame.entities[0]!.pose.position.x).toBe(-8.25);
    expect(frame.entities[0]!.pose.position.x).toBe(-7);
    expect(a.dungeon.encounters[0]!.initialPositions![0]).toEqual({ x: -7, z: 0 });
    commitWorkshop(base, storage, a.entry);
    expect(() => commitWorkshop(base, storage)).toThrow(/вкладке/);
    const one = openWorkshop(world, storage);
    expect(one.dungeon).toEqual(a.dungeon);
    const b = propose(one, frame, targets, answer(color));
    expect(b.recipes['ash-stalker']).not.toEqual(recipes['ash-stalker']);
    expect(b.recipes.knight).toBe(recipes.knight);
    commitWorkshop(one, storage, b.entry);
    const both = openWorkshop(world, storage);
    expect(both.recipes).toEqual(b.recipes);
    expect(both.dungeon).toEqual(a.dungeon);
    const changedSource = openWorkshop({ ...world, recipes: b.recipes }, storage);
    expect(changedSource.invalid).toBe(true);
    expect(changedSource.dungeon).toBe(dungeon);
    expect(
      openWorkshop({ ...world, dungeon: { ...dungeon, dungeonRevisionHash: 'other' } }, storage)
        .stack,
    ).toEqual([]);
    commitWorkshop(both, storage);
    expect(openWorkshop(world, storage).recipes).toBe(recipes);
    commitWorkshop(openWorkshop(world, storage), storage);
    expect(storage.getItem(base.key)).toBeNull();
  });
  it('ignores malformed history without overwriting it until reset', () => {
    const storage = store();
    const { key } = openWorkshop(world, storage);
    storage.setItem(key, '{');
    const stale = openWorkshop(world, storage);
    expect(stale.invalid).toBe(true);
    expect(stale.dungeon).toBe(dungeon);
    expect(storage.getItem(key)).toBe('{');
    commitWorkshop(stale, storage);
    expect(storage.getItem(key)).toBeNull();
  });
  it.each([
    { ...color, character: 'knight' },
    { ...color, material: 'missing' },
    { ...color, rgb: [1, 2, 0] },
    { ...color, path: 'anything' },
    { ...spawn, x: -7, z: 0 },
    { ...spawn, x: -19 },
    { ...spawn, slot: 0 },
    { ...spawn, encounter: 'forecourt' },
    { kind: 'shell' },
    null,
  ])('rejects invalid or unselected edits %#', (patch) => {
    expect(() => propose(openWorkshop(world, store()), frame, targets, answer(patch))).toThrow();
  });
  it('rejects an obstructed spawn, invalid JSON and forbidden fields', () => {
    const obstacle = { ...dungeon.obstacles[0]!, x: spawn.x, z: spawn.z, blocksNav: true };
    const session = openWorkshop(
      { ...world, dungeon: { ...dungeon, obstacles: [obstacle] } },
      store(),
    );
    expect(() => propose(session, frame, targets, answer(spawn))).toThrow(/препятствием/);
    expect(() => propose(session, frame, targets, 'oops')).toThrow(/JSON/);
  });
});
