import { z } from 'zod';
import type { CombatCommand } from '@arpg/game-domain';
import { badRequest } from './errors';

const vector = z.strictObject({
  x: z.number().finite().min(-1000).max(1000),
  z: z.number().finite().min(-1000).max(1000),
});
const base = { tick: z.number().int().nonnegative(), actorId: z.literal('player') };
const action = z.string().regex(/^[A-Za-z0-9._:-]{1,64}$/);
const command = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('move'), dir: vector }),
  z.strictObject({ ...base, kind: z.literal('dodge'), dir: vector }),
  z.strictObject({
    ...base,
    kind: z.literal('aim'),
    target: z.strictObject({
      kind: z.enum(['direction', 'worldPoint']),
      value: vector,
      distance: z.number().finite().min(1).max(12).optional(),
    }),
  }),
  z.strictObject({
    ...base,
    kind: z.literal('action-start'),
    actionId: action,
    buffered: z.literal(true).optional(),
  }),
  z.strictObject({ ...base, kind: z.literal('action-release'), actionId: action }),
  z.strictObject({ ...base, kind: z.literal('sprint'), enabled: z.boolean() }),
  z.strictObject({ ...base, kind: z.literal('guard'), enabled: z.boolean() }),
  z.strictObject({ ...base, kind: z.literal('clear-input') }),
  z.strictObject({ ...base, kind: z.literal('parry') }),
  z.strictObject({ ...base, kind: z.literal('use-heal') }),
]);

/** Reject the entire batch before any command is queued. */
export function parseCommands(input: unknown): CombatCommand[] {
  const result = z.array(command).max(72).safeParse(input);
  if (!result.success)
    throw badRequest('COMMAND_INVALID', 'Invalid input batch.', result.error.issues);
  return result.data as CombatCommand[];
}
