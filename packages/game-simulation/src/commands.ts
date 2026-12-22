import {
  SKILL_BUFFER_TICKS,
  clampMoveIntent,
  isFiniteNumber,
  type AimTarget,
  type CombatCommand,
  type Vec2,
} from '@arpg/game-domain';
import { getPlayer, isAlive, type EntityState, type SimWorld } from './state';
import {
  setGuard,
  setSprint,
  startAction,
  tryStartDodge,
  tryStartParry,
  tryUseHeal,
} from './actions';

const MAX_COMMANDS_PER_TICK = 12;
const MAX_ACTION_STARTS_PER_TICK = 4;
const ACTION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;

function sanitizeAim(world: SimWorld, aim: AimTarget): AimTarget | null {
  if (!aim || typeof aim !== 'object') return null;
  if (aim.kind === 'direction') {
    if (!aim.value || !isFiniteNumber(aim.value.x) || !isFiniteNumber(aim.value.z)) return null;
    const dir = clampMoveIntent(aim.value);
    if (Math.hypot(dir.x, dir.z) < 1e-6) return null;
    return {
      kind: 'direction',
      value: dir,
      distance:
        typeof aim.distance === 'number' && Number.isFinite(aim.distance)
          ? Math.max(1, Math.min(12, aim.distance))
          : undefined,
    };
  }
  if (aim.kind === 'worldPoint') {
    if (!aim.value || !isFiniteNumber(aim.value.x) || !isFiniteNumber(aim.value.z)) return null;
    return {
      kind: 'worldPoint',
      value: {
        x: Math.min(Math.max(aim.value.x, world.bounds.minX + 0.15), world.bounds.maxX - 0.15),
        z: Math.min(Math.max(aim.value.z, world.bounds.minZ + 0.15), world.bounds.maxZ - 0.15),
      },
    };
  }
  return null;
}

function sanitizeDirection(value: Vec2 | undefined): Vec2 {
  if (!value || !isFiniteNumber(value.x) || !isFiniteNumber(value.z)) return { x: 0, z: 0 };
  return clampMoveIntent(value);
}

function applyCommand(
  world: SimWorld,
  command: CombatCommand,
  actionBudget: { left: number },
  diagnostic?: { reason?: string },
): string | undefined {
  const player = getPlayer(world);
  if (!isAlive(player)) return 'dead';
  if (command.actorId !== player.id) return 'actor';

  switch (command.kind) {
    case 'move': {
      player.moveIntent = sanitizeDirection(command.dir);
      break;
    }
    case 'aim': {
      const aim = sanitizeAim(world, command.target);
      if (aim) player.aim = aim;
      break;
    }
    case 'action-start': {
      if (actionBudget.left <= 0) return 'action-budget';
      if (typeof command.actionId !== 'string' || !ACTION_ID_PATTERN.test(command.actionId))
        return 'invalid-id';
      actionBudget.left -= 1;
      return startAction(world, player, command.actionId, diagnostic)
        ? undefined
        : (diagnostic?.reason ?? 'action-denied');
    }
    case 'clear-input':
      break;
    case 'action-release': {
      // Reserved for hold-to-channel skills; S1 has no channeled skills.
      break;
    }
    case 'dodge': {
      return tryStartDodge(world, player, sanitizeDirection(command.dir))
        ? undefined
        : 'dodge-denied';
    }
    case 'sprint': {
      return setSprint(world, player, Boolean(command.enabled)) ? undefined : 'sprint-denied';
    }
    case 'guard': {
      return setGuard(world, player, Boolean(command.enabled)) ? undefined : 'guard-denied';
    }
    case 'parry': {
      return tryStartParry(world, player) ? undefined : 'parry-denied';
    }
    case 'use-heal': {
      return tryUseHeal(world, player, diagnostic)
        ? undefined
        : (diagnostic?.reason ?? 'heal-denied');
    }
    default:
      break;
  }
}

/**
 * Applies all commands due for this tick in (tick, arrival sequence) order.
 * Late commands are applied at the current tick; future commands stay queued.
 */
export function processCommands(
  world: SimWorld,
  tick: number,
  observe?: (command: CombatCommand, tick: number, reason?: string, instanceId?: string) => void,
): void {
  const due: typeof world.commands = [];
  const future: typeof world.commands = [];
  for (const queued of world.commands) {
    if (queued.command.tick <= tick) due.push(queued);
    else future.push(queued);
  }
  world.commands = future;
  due.sort((a, b) => {
    const tickDelta = a.command.tick - b.command.tick;
    return tickDelta !== 0 ? tickDelta : a.sequence - b.sequence;
  });
  world.resolvedCommandsThroughTick = tick;
  if (!due.length && !world.pendingSkill) return;
  const budget = { left: MAX_ACTION_STARTS_PER_TICK };
  const player = getPlayer(world);
  const admitted = due.slice(0, MAX_COMMANDS_PER_TICK);
  const dodge = admitted.some(({ command: c }) => c.actorId === player.id && c.kind === 'dodge');
  const clear = (reason: string) => {
    if (!world.pendingSkill) return;
    observe?.(world.pendingSkill, tick, reason);
    delete world.pendingSkill;
  };
  // Keep legacy commands and recorded bot runs immediate. Only resolved HUD slots opt in.
  const hasTap = admitted.some(
    ({ command: c }) => c.kind === 'action-start' && c.buffered && c.actorId === player.id,
  );
  const prioritize = hasTap || !!world.pendingSkill;
  if (!isAlive(player)) clear('death');
  else if (dodge) clear('dodge-priority');
  for (const { command } of admitted) {
    if (command.actorId === player.id) {
      if (command.kind === 'clear-input') {
        clear('reset');
        continue;
      }
      if (command.kind === 'action-start' && command.buffered) {
        if (!world.setup.build.skills.some((skill) => skill.id === command.actionId)) {
          observe?.(command, tick, 'unknown-skill');
        } else if (dodge) {
          observe?.(command, tick, 'dodge-priority');
        } else {
          clear('replaced');
          world.pendingSkill = command;
        }
        continue;
      }
      if (prioritize && command.kind === 'action-start' && command.actionId === 'basic') {
        observe?.(command, tick, 'skill-priority');
        continue;
      }
    }
    const reason = applyCommand(world, command, budget, observe ? {} : undefined);
    if (observe) {
      const started = !reason && (command.kind === 'action-start' || command.kind === 'use-heal');
      observe(command, tick, reason, started ? player.action?.instanceId : undefined);
    }
  }
  if (observe)
    for (const queued of due.slice(MAX_COMMANDS_PER_TICK))
      observe(queued.command, tick, 'command-budget');
  const pending = world.pendingSkill;
  if (pending) {
    const age = tick - pending.tick;
    const limit = world.setup.skillBufferTicks ?? SKILL_BUFFER_TICKS;
    const reason = applyCommand(world, pending, budget, {});
    if (reason === 'action-locked') {
      if (age >= limit) clear('input-expired');
      else if (age === 0) observe?.(pending, tick, 'buffered');
    } else {
      delete world.pendingSkill;
      observe?.(pending, tick, reason, reason ? undefined : player.action?.instanceId);
    }
  }
}

export function describePlayer(world: SimWorld): EntityState {
  return getPlayer(world);
}
