import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompositeInput, GamepadInput, TouchInput } from '../src/input';

afterEach(() => vi.unstubAllGlobals());
describe('input release and gamepad pause', () => {
  it('holds a gamepad move across samples and releases on disconnect', () => {
    let connected = true;
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    const pad = { connected: true, axes: [1, 0, 1, 0], buttons };
    vi.stubGlobal('navigator', { getGamepads: () => (connected ? [pad] : []) });
    const input = new CompositeInput([new GamepadInput()]);
    for (let tick = 0; tick < 3; tick++)
      expect(input.sample(tick, 'player').find((c) => c.kind === 'move')).toMatchObject({
        dir: { x: 1, z: -0 },
      });
    buttons[12]!.pressed = true;
    expect(input.sample(3, 'player').find((c) => c.kind === 'aim')).toMatchObject({
      target: { distance: 8 },
    });
    connected = false;
    expect(input.sample(4, 'player').find((c) => c.kind === 'move')).toMatchObject({
      dir: { x: 0, z: 0 },
    });
  });
  it('fires pause once per press even when the handler resets adapters', () => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    vi.stubGlobal('navigator', {
      getGamepads: () => [{ connected: true, axes: [0, 0, 0, 0], buttons }],
    });
    let toggles = 0;
    const pad = new GamepadInput({
      onPause: () => {
        toggles++;
        pad.reset();
      },
    });
    buttons[9]!.pressed = true;
    for (let tick = 0; tick < 10; tick++) pad.sample(tick, 'player');
    expect(toggles).toBe(1);
    buttons[9]!.pressed = false;
    pad.sample(10, 'player');
    buttons[9]!.pressed = true;
    pad.sample(11, 'player');
    expect(toggles).toBe(2);
  });
  it('releases held touch attacks on interruption and distinguishes point from direction', () => {
    const touch = new TouchInput();
    touch.setBasicHeld(true);
    expect(touch.sample(0, 'player').some((c) => c.kind === 'action-start')).toBe(true);
    touch.reset();
    expect(touch.sample(10, 'player').some((c) => c.kind === 'action-start')).toBe(false);
    touch.setAimPoint({ x: 0, z: -1 });
    expect(touch.sample(11, 'player').find((c) => c.kind === 'aim')).toMatchObject({
      target: { kind: 'worldPoint' },
    });
    touch.setAim(0, -1);
    expect(touch.sample(12, 'player').find((c) => c.kind === 'aim')).toMatchObject({
      target: { kind: 'direction' },
    });
  });
});
