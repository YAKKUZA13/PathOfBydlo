import { useState, useRef } from 'react';
import type { TouchInput } from '@arpg/game-client';
import type { Vec2 } from '@arpg/game-domain';
export function TouchControls({
  input,
  onPause,
  skillNames,
  toWorld,
}: {
  input: TouchInput;
  onPause: () => void;
  skillNames: readonly string[];
  toWorld?: (x: number, y: number) => Vec2 | null;
}) {
  const [move, setMove] = useState({ x: 0, y: 0 }),
    [aim, setAim] = useState({ x: 0, y: 0 }),
    [placement, setPlacement] = useState(false);
  const ids = useRef<Record<string, number | null>>({ move: null, aim: null });
  const stick = (name: 'move' | 'aim') => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      ids.current[name] = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (ids.current[name] !== e.pointerId) return;
      const r = e.currentTarget.getBoundingClientRect(),
        dx = (e.clientX - r.left - r.width / 2) / 44,
        dy = (e.clientY - r.top - r.height / 2) / 44,
        length = Math.max(1, Math.hypot(dx, dy)),
        x = dx / length,
        y = dy / length;
      (name === 'move' ? setMove : setAim)({ x, y });
      if (name === 'move') input.setMove(x, -y);
      else {
        input.setAim(x, -y);
        setPlacement(false);
      }
    },
    onPointerUp: () => {
      ids.current[name] = null;
      (name === 'move' ? setMove : setAim)({ x: 0, y: 0 });
      if (name === 'move') input.setMove(0, 0);
    },
    onPointerCancel: () => {
      ids.current[name] = null;
      if (name === 'move') {
        input.setMove(0, 0);
        setMove({ x: 0, y: 0 });
      }
    },
  });
  const hold = (action: 'sprint' | 'guard' | 'basic') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (action === 'sprint') input.setSprint(true);
      else if (action === 'guard') input.setGuard(true);
      else input.setBasicHeld(true);
    },
    onPointerUp: () => {
      if (action === 'sprint') input.setSprint(false);
      else if (action === 'guard') input.setGuard(false);
      else input.setBasicHeld(false);
    },
    onPointerCancel: () => {
      if (action === 'sprint') input.setSprint(false);
      else if (action === 'guard') input.setGuard(false);
      else input.setBasicHeld(false);
    },
  });
  const skillOrigin = useRef({ x: 0, y: 0 });
  const point = (e: React.PointerEvent) => {
    const p = toWorld?.(e.clientX, e.clientY);
    if (p) input.setAimPoint(p);
  };
  return (
    <>
      <div className="touch-controls">
        <div className="touch-left">
          <div className="touch-stick" aria-label="Движение" {...stick('move')}>
            <span style={{ transform: `translate(${move.x * 30}px,${move.y * 30}px)` }} />
          </div>
          <button {...hold('sprint')}>Бег</button>
          <button {...hold('guard')}>Блок</button>
        </div>
        <div className="touch-actions">
          <div>
            {skillNames.map((name, i) => (
              <button
                key={i}
                onPointerDown={(e) => {
                  skillOrigin.current = { x: e.clientX, y: e.clientY };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (
                    e.buttons &&
                    Math.hypot(
                      e.clientX - skillOrigin.current.x,
                      e.clientY - skillOrigin.current.y,
                    ) > 10
                  )
                    point(e);
                }}
                onPointerUp={() => {
                  input.press(`skill${i + 1}` as 'skill1');
                  setPlacement(false);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div>
            <button {...hold('basic')}>Атака</button>
            <button onPointerDown={() => input.press('dodge')}>Перекат</button>
            <button onPointerDown={() => input.press('parry')}>Парировать</button>
            <button aria-pressed={placement} onClick={() => setPlacement(!placement)}>
              Точка
            </button>
            <button onClick={onPause}>Пауза</button>
          </div>
        </div>
        <div className="touch-stick touch-aim" aria-label="Прицеливание" {...stick('aim')}>
          <span style={{ transform: `translate(${aim.x * 30}px,${aim.y * 30}px)` }} />
        </div>
      </div>
      {placement && (
        <div
          className="ground-target-surface"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            point(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons) point(e);
          }}
        >
          <span>Перетащите прицел на землю и нажмите навык</span>
        </div>
      )}
    </>
  );
}
