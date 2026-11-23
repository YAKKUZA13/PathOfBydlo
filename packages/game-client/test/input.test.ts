import { describe, it, expect } from 'vitest';
import { CompositeInput } from '../src/input/index';
import { TouchInput } from '../src/input/touch';
describe('input ownership', () => {
  it('retains held touch movement despite idle keyboard and releases controls', () => {
    const touch = new TouchInput();
    const input = new CompositeInput([
      { sample: (tick, actorId) => [{ kind: 'move', tick, actorId, dir: { x: 0, z: 0 } }] },
      touch,
    ]);
    touch.setMove(1, 0);
    input.sample(0, 'player');
    expect(input.sample(1, 'player').find((c) => c.kind === 'move')).toMatchObject({
      dir: { x: 1, z: 0 },
    });
    touch.setSprint(true);
    expect(input.sample(2, 'player')).toContainEqual({
      kind: 'sprint',
      actorId: 'player',
      tick: 2,
      enabled: true,
    });
    touch.setMove(0, 0);
    touch.setSprint(false);
    expect(input.sample(3, 'player')).toContainEqual({
      kind: 'sprint',
      actorId: 'player',
      tick: 3,
      enabled: false,
    });
    expect(input.sample(4, 'player').find((c) => c.kind === 'move')).toMatchObject({
      dir: { x: 0, z: 0 },
    });
    input.reset();
    expect(input.sample(5, 'player').find((c) => c.kind === 'move')).toMatchObject({
      dir: { x: 0, z: 0 },
    });
  });
});
