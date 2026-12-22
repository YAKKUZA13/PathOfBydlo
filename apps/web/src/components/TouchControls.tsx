import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { TouchInput } from '@arpg/game-client';
import type { EntitySnapshot, ResolvedBuild, Vec2 } from '@arpg/game-domain';
import { TouchIcon } from './TouchArtwork';
import { SkillArt } from './hero/HeroArt';
import { combatSkillName, skillReadiness } from './combatHud';

const skillButtons = ['skill1', 'skill2', 'skill3'] as const;

export function TouchControls({
  input,
  build,
  player,
  toWorld,
}: {
  input: TouchInput;
  build: ResolvedBuild;
  player: Readonly<EntitySnapshot>;
  toWorld: (x: number, y: number) => Vec2 | null;
}) {
  const [move, setMove] = useState({ x: 0, y: 0 });
  const [placement, setPlacement] = useState(false);
  const movementPointer = useRef<number | null>(null);
  const attackOrigin = useRef<{ id: number; x: number; y: number } | null>(null);
  const skillOrigins = useRef(new Map<HTMLButtonElement, { id: number; x: number; y: number }>());
  const heldPointers = useRef(new Map<HTMLButtonElement, number>());

  const updateMove = (e: PointerEvent<HTMLDivElement>) => {
    if (movementPointer.current !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const radius = rect.width * 0.38;
    const dx = e.clientX - rect.left - rect.width / 2;
    const dy = e.clientY - rect.top - rect.height / 2;
    const distance = Math.max(radius, Math.hypot(dx, dy));
    input.setMove(dx / distance, -dy / distance);
    setMove({ x: (dx / distance) * radius, y: (dy / distance) * radius });
  };
  const releaseMove = (e: PointerEvent<HTMLDivElement>) => {
    if (movementPointer.current !== e.pointerId) return;
    movementPointer.current = null;
    input.setMove(0, 0);
    setMove({ x: 0, y: 0 });
  };
  const releaseAttack = (e: PointerEvent<HTMLButtonElement>) => {
    if (attackOrigin.current?.id !== e.pointerId) return;
    attackOrigin.current = null;
    input.setBasicHeld(false);
    e.currentTarget.removeAttribute('data-held');
  };
  const hold = (setHeld: (held: boolean) => void) => {
    const release = (e: PointerEvent<HTMLButtonElement>) => {
      if (heldPointers.current.get(e.currentTarget) !== e.pointerId) return;
      heldPointers.current.delete(e.currentTarget);
      e.currentTarget.removeAttribute('data-held');
      setHeld(false);
    };
    return {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0 || heldPointers.current.has(e.currentTarget)) return;
        heldPointers.current.set(e.currentTarget, e.pointerId);
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.setAttribute('data-held', '');
        setHeld(true);
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
    };
  };
  const point = (e: PointerEvent) => {
    const target = toWorld(e.clientX, e.clientY);
    if (target) input.setAimPoint(target);
  };
  const releaseSkill = (e: PointerEvent<HTMLButtonElement>) => {
    if (skillOrigins.current.get(e.currentTarget)?.id !== e.pointerId) return false;
    skillOrigins.current.delete(e.currentTarget);
    return true;
  };
  const pressImmediately = (action: 'dodge' | 'parry') => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button === 0) input.press(action);
    },
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (e.detail === 0) input.press(action);
    },
  });

  return (
    <>
      <div className="touch-controls">
        <div className="touch-left">
          <div
            className="touch-stick"
            aria-label="Движение"
            onPointerDown={(e) => {
              if (e.button !== 0 || movementPointer.current !== null) return;
              movementPointer.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
              updateMove(e);
            }}
            onPointerMove={updateMove}
            onPointerUp={releaseMove}
            onPointerCancel={releaseMove}
            onLostPointerCapture={releaseMove}
          >
            <span style={{ transform: `translate(${move.x}px, ${move.y}px)` }} />
          </div>
          <button
            className="touch-button touch-sprint"
            aria-label="Бег"
            title="Бег"
            {...hold((held) => input.setSprint(held))}
          >
            <TouchIcon name="sprint" />
          </button>
          <button
            className="touch-button touch-target"
            aria-label="Точка"
            aria-pressed={placement}
            title="Прицел на земле"
            onClick={() => setPlacement((active) => !active)}
          >
            <TouchIcon name="target" />
          </button>
        </div>
        <div className="touch-actions">
          <button
            className="touch-button touch-basic"
            aria-label="Атака"
            title={build.basicSkill.title}
            onPointerDown={(e) => {
              if (e.button !== 0 || attackOrigin.current) return;
              attackOrigin.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
              e.currentTarget.setPointerCapture(e.pointerId);
              e.currentTarget.setAttribute('data-held', '');
              input.press('basic');
              input.setBasicHeld(true);
            }}
            onPointerMove={(e) => {
              const origin = attackOrigin.current;
              if (origin?.id !== e.pointerId) return;
              const dx = e.clientX - origin.x;
              const dy = e.clientY - origin.y;
              const distance = Math.hypot(dx, dy);
              if (distance < 8) return;
              input.setAim(dx / distance, -dy / distance);
              setPlacement(false);
            }}
            onPointerUp={releaseAttack}
            onPointerCancel={releaseAttack}
            onLostPointerCapture={releaseAttack}
            onClick={(e) => {
              if (e.detail === 0) input.press('basic');
            }}
          >
            <SkillArt id={player.form ? `druid.basic_${player.form}` : build.basicSkillId} />
          </button>
          {build.canGuard && (
            <button
              className="touch-button touch-guard"
              aria-label="Блок"
              title="Блок"
              {...hold((held) => input.setGuard(held))}
            >
              <TouchIcon name="guard" />
            </button>
          )}
          {build.canParry && (
            <button
              className="touch-button touch-parry"
              aria-label="Парировать"
              title="Парировать"
              {...pressImmediately('parry')}
            >
              <TouchIcon name="parry" />
            </button>
          )}
          <button
            className="touch-button touch-dodge"
            aria-label="Перекат"
            title="Перекат"
            {...pressImmediately('dodge')}
          >
            <TouchIcon name="dodge" />
          </button>
          {skillButtons.map((slot, i) => {
            const skill = build.skills[i];
            if (!skill) return null;
            const state = skillReadiness(skill, player);
            // Even a blocked initial point must allow dragging to a valid one.
            // The simulation checks the final touch point before charging.
            const unavailable = state.cooldown > 0 || !state.affordable;
            const name = combatSkillName(skill.id, skill.title);
            const cast = () => {
              if (unavailable) return;
              input.press(slot);
              setPlacement(false);
            };
            return (
              <button
                className={`touch-button touch-skill touch-${slot}`}
                key={skill.id}
                aria-label={state.reason ? `${name} · ${state.reason}` : name}
                aria-disabled={unavailable}
                title={name}
                onPointerDown={(e) => {
                  if (e.button !== 0 || unavailable || skillOrigins.current.has(e.currentTarget))
                    return;
                  skillOrigins.current.set(e.currentTarget, {
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                  });
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const origin = skillOrigins.current.get(e.currentTarget);
                  if (
                    origin?.id === e.pointerId &&
                    Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10
                  )
                    point(e);
                }}
                onPointerUp={(e) => {
                  if (releaseSkill(e)) cast();
                }}
                onPointerCancel={releaseSkill}
                onLostPointerCapture={releaseSkill}
                onClick={(e) => {
                  if (e.detail === 0) cast();
                }}
              >
                <SkillArt id={skill.id} />
                <b className="tutorial-slot" aria-hidden>
                  {i + 1}
                </b>
                {state.countdown && <span className="touch-cooldown">{state.countdown}</span>}
              </button>
            );
          })}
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
          <span>Коснитесь земли, затем нажмите навык</span>
        </div>
      )}
    </>
  );
}
