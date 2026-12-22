import { SIM_HZ, type CombatEvent } from '@arpg/game-domain';

export type Feedback = {
  tick: number;
  cue: 'block' | 'parry' | 'miss' | 'avoid' | 'heal' | 'break' | 'armor' | 'body' | 'stagger';
  text: string;
};

const amount = (value: number) => (Math.round(value * 10) / 10).toString().replace('.', ',');

export function feedbackFor(event: CombatEvent): Feedback | undefined {
  const { tick } = event;
  switch (event.kind) {
    case 'HealingUsed':
      return {
        tick,
        cue: 'heal',
        text: `Лечение +${amount(event.amount)} · Зарядов ${event.charges}`,
      };
    case 'AttackMissed':
      return { tick, cue: 'miss', text: 'Промах' };
    case 'BossStaggered':
      return { tick, cue: 'stagger', text: 'Стойка сломлена' };
    case 'DamageDealt':
      if (event.shieldBroken)
        return {
          tick,
          cue: 'break',
          text: event.targetId === 'player' ? 'Ваш щит пробит' : 'Щит врага пробит',
        };
      return;
    case 'HitResolved': {
      if (event.targetId !== 'player' && event.sourceId !== 'player') return;
      const r = event.resolution;
      switch (r.result) {
        case 'parried':
          return { tick, cue: 'parry', text: 'Парирование' };
        case 'blocked':
          return { tick, cue: 'block', text: 'Блок' };
        case 'avoided':
          return { tick, cue: 'avoid', text: 'Уклонение' };
        case 'miss':
          return { tick, cue: 'miss', text: 'Промах' };
        case 'hit': {
          const shield = r.damageToShield > 0;
          const label =
            event.targetId === 'player' ? 'Получено' : event.critical ? 'Крит' : 'Попадание';
          return {
            tick,
            cue: shield ? 'armor' : 'body',
            text: [
              label,
              shield && `щит −${amount(r.damageToShield)}`,
              r.damageToHp > 0 && `HP −${amount(r.damageToHp)}`,
            ]
              .filter(Boolean)
              .join(' · '),
          };
        }
      }
    }
  }
}

const order: Feedback['cue'][] = [
  'break',
  'parry',
  'heal',
  'block',
  'avoid',
  'stagger',
  'armor',
  'body',
  'miss',
];
export function collectFeedback(
  previous: readonly Feedback[],
  events: readonly CombatEvent[],
  tick: number,
) {
  if (events.some((e) => e.kind === 'AttemptConsumed' || e.kind === 'PlayerDied')) return [];
  const byCue = new Map(previous.map((item) => [item.cue, item]));
  for (const e of events) {
    const item = feedbackFor(e);
    if (item) byCue.set(item.cue, item);
  }
  return [...byCue.values()]
    .filter((item) => tick - item.tick < SIM_HZ * 0.8)
    .sort((a, b) => order.indexOf(a.cue) - order.indexOf(b.cue))
    .slice(0, 2);
}
