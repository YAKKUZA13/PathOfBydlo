import { SIM_HZ, type CombatEvent } from '@arpg/game-domain';

export type Feedback = {
  tick: number;
  cue:
    | 'pin'
    | 'form'
    | 'combo'
    | 'block'
    | 'parry'
    | 'miss'
    | 'avoid'
    | 'heal'
    | 'break'
    | 'armor'
    | 'body'
    | 'stagger';
  text: string;
  incoming?: { start: number; hits: number; hp: number; shield: number };
};

const amount = (value: number) => (Math.round(value * 10) / 10).toString().replace('.', ',');

function damageText(label: string, hp: number, shield: number) {
  return [label, shield > 0 && `щит −${amount(shield)}`, hp > 0 && `HP −${amount(hp)}`]
    .filter(Boolean)
    .join(' · ');
}

export function feedbackFor(event: CombatEvent): Feedback | undefined {
  const { tick } = event;
  switch (event.kind) {
    case 'StatusApplied':
      if (event.skillId === 'ranger.pinning_arrow' && event.statusId === 'entangled')
        return { tick, cue: 'pin', text: 'Скорость −65% · 1,5 с' };
      return;
    case 'FormChanged':
      if (event.actorId !== 'player') return;
      return {
        tick,
        cue: 'form',
        text:
          event.form === 'wolf'
            ? 'Облик волка'
            : event.form === 'bear'
              ? 'Облик медведя'
              : 'Облик завершён',
      };
    case 'ComboTriggered':
      return {
        tick,
        cue: 'combo',
        text: event.consumedStacks
          ? 'Взрыв · меток ' + event.consumedStacks + ' / 3'
          : 'Взрыв меток',
      };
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
            text: damageText(label, r.damageToHp, r.damageToShield),
            incoming:
              event.targetId === 'player'
                ? { start: tick, hits: 1, hp: r.damageToHp, shield: r.damageToShield }
                : undefined,
          };
        }
      }
    }
  }
}

const order: Feedback['cue'][] = [
  'break',
  'combo',
  'parry',
  'heal',
  'pin',
  'form',
  'block',
  'avoid',
  'stagger',
  'armor',
  'body',
  'miss',
];
export const feedbackKey = (item: Feedback) => (item.incoming ? 'incoming' : item.cue);

export function collectFeedback(
  previous: readonly Feedback[],
  events: readonly CombatEvent[],
  tick: number,
) {
  // A combo and a lost attempt can arrive in the same six-tick batch.
  if (events.some((e) => e.kind === 'AttemptConsumed' || e.kind === 'PlayerDied')) {
    previous = previous.filter((item) => item.cue === 'combo');
    events = events.filter((e) => e.kind === 'ComboTriggered');
  }
  const byCue = new Map(previous.map((item) => [feedbackKey(item), item]));
  for (const e of events) {
    const item = feedbackFor(e);
    if (!item) continue;
    const previousHit = byCue.get('incoming')?.incoming;
    // Group nearby direct hits from the first contact, without extending
    // the window indefinitely or adding the player's outgoing damage.
    if (item.incoming && previousHit && item.tick - previousHit.start < SIM_HZ / 5) {
      const burst = {
        start: previousHit.start,
        hits: previousHit.hits + 1,
        hp: previousHit.hp + item.incoming.hp,
        shield: previousHit.shield + item.incoming.shield,
      };
      item.incoming = burst;
      item.text = damageText(`Получено ×${burst.hits}`, burst.hp, burst.shield);
      if (burst.shield > 0) item.cue = 'armor';
    }
    byCue.set(feedbackKey(item), item);
  }
  return [...byCue.values()]
    .filter((item) => tick - item.tick < SIM_HZ * 0.8)
    .sort(
      (a, b) =>
        order.indexOf(a.cue) - order.indexOf(b.cue) || Number(!!b.incoming) - Number(!!a.incoming),
    )
    .slice(0, 2);
}
