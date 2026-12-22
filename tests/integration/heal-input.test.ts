import { it, expect, vi } from 'vitest';
import {
  CompositeInput,
  KeyboardMouseInput,
  GamepadInput,
  TouchInput,
} from '../../packages/game-client/src/input';
import { parseCommands } from '../../apps/server/src/commands';
import { makeSim } from '../../packages/game-simulation/test/helpers';

it.each(['keyboard', 'touch', 'gamepad'])(
  'routes a single %s press through server command parsing',
  (device) => {
    const keyboard = new EventTarget();
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    vi.stubGlobal('window', keyboard);
    vi.stubGlobal('navigator', {
      getGamepads: () => [{ connected: true, axes: [0, 0, 0, 0], buttons }],
    });
    const touch = new TouchInput();
    const input = new CompositeInput([
      new KeyboardMouseInput({
        canvas: new EventTarget() as HTMLCanvasElement,
        toWorld: () => null,
      }),
      new GamepadInput(),
      touch,
    ]);
    const sim = makeSim();
    try {
      sim.debug.damagePlayer(100);
      if (device === 'keyboard') {
        for (const type of ['keydown', 'keyup'])
          keyboard.dispatchEvent(Object.assign(new Event(type), { code: 'KeyH', repeat: false }));
      } else if (device === 'gamepad') buttons[5]!.pressed = true;
      else touch.press('heal');
      const batch = parseCommands(input.sample(0, 'player'));
      expect(batch.filter((c) => c.kind === 'use-heal')).toHaveLength(1);
      for (const c of batch) sim.enqueue(c);
      sim.step();
      expect(sim.debug.player()).toMatchObject({ hp: 88.5, healCharges: 0 });
      expect(input.sample(1, 'player').some((c) => c.kind === 'use-heal')).toBe(false);
      keyboard.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyH', repeat: false }));
      buttons[5]!.pressed = false;
      input.reset();
      expect(input.sample(2, 'player').some((c) => c.kind === 'use-heal')).toBe(false);
    } finally {
      sim.dispose();
      input.dispose();
      vi.unstubAllGlobals();
    }
  },
);
