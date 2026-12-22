import type { ActionKey, KeyBindings, PadBindings } from '@arpg/game-client';
import type { CombatEvent, EntitySnapshot, FrameSnapshot, ResolvedBuild } from '@arpg/game-domain';
import { combatSkillName, heroNames, keycap, resourceNames } from './components/combatHud';

const skipKey = 'arpg.tutorial.done';
export const finished = 5;
const pairs: Record<string, [string, string]> = {
  witch: ['witch.blood_sigil', 'witch.abyss_detonation'],
  knight: ['knight.cleave', 'knight.verdict'],
  ranger: ['ranger.pinning_arrow', 'basic'],
  druid: ['druid.form_wolf', 'druid.basic_wolf'],
};

export class CourtyardTutorial {
  step = 0;
  private readonly checkpoint: string;
  private readonly first: string;
  private readonly second: string;
  private primed = false;
  private sectors = new Set<string>();
  private attacks = new Map<string, string>();

  constructor(
    private build: ResolvedBuild,
    private storage: Pick<Storage, 'getItem' | 'setItem'>,
  ) {
    this.checkpoint = 'arpg.tutorial.courtyard.' + build.classId;
    const saved = Number(storage.getItem(this.checkpoint));
    if (Number.isInteger(saved) && saved >= 0 && saved <= finished) this.step = saved;
    if (storage.getItem(skipKey)) this.step = finished;
    const [first, second] = pairs[build.classId] ?? ['', 'basic'];
    const equipped = (id: string) => build.skills.some((s) => s.id === id);
    const available = equipped(first) && (second.includes('basic') || equipped(second));
    this.first = available ? first : (build.skills[0]?.id ?? build.basicSkillId);
    this.second = available && second !== 'basic' ? second : build.basicSkillId;
  }

  next(skip = false) {
    this.step = skip ? finished : Math.min(this.step + 1, finished);
    this.reset();
    try {
      this.storage.setItem(skip ? skipKey : this.checkpoint, skip ? '1' : String(this.step));
    } catch {
      /* Keep the current run playable with storage disabled. */
    }
    return this.step;
  }

  private reset() {
    this.attacks.clear();
    this.sectors.clear();
    this.primed = false;
  }

  observe(snapshot: FrameSnapshot, events: readonly CombatEvent[]) {
    if (this.step === finished) return;
    if (snapshot.entities.some((e) => e.kind === 'boss')) {
      this.step = finished - 1;
      this.next();
      return;
    }
    for (const e of events) {
      if (e.kind === 'AttemptConsumed' || e.kind === 'CheckpointReset') this.reset();
      if (this.step === 0) {
        if (e.kind === 'TelegraphStarted' && e.shape === 'sector' && e.sourceId !== 'player')
          this.sectors.add(e.actionInstanceId);
        if (e.kind === 'ActionCancelled') this.sectors.delete(e.actionInstanceId);
        if (
          e.kind === 'ActionActivated' &&
          this.sectors.delete(e.actionInstanceId) &&
          !events.some(
            (hit) =>
              hit.kind === 'HitResolved' &&
              hit.targetId === 'player' &&
              hit.actionInstanceId === e.actionInstanceId,
          )
        )
          this.next();
        // Ranged characters can clear the first pack before it winds up.
        if (e.kind === 'EncounterCleared') this.next();
      } else if (this.step === 1) {
        if (e.kind === 'ActionStarted' && e.actorId === 'player') {
          if (this.attacks.size >= 16) this.attacks.delete(this.attacks.keys().next().value!);
          this.attacks.set(e.actionInstanceId, e.actionId);
        }
        if (e.kind === 'ActionCancelled') this.attacks.delete(e.actionInstanceId);
        if (e.kind === 'FormChanged' && e.actorId === 'player')
          this.primed = this.first === 'druid.form_' + e.form;
        if (
          e.kind === 'ComboTriggered' &&
          e.sourceId === 'player' &&
          this.second === 'witch.abyss_detonation'
        )
          this.next();
        if (e.kind === 'DamageDealt' && e.sourceId === 'player' && e.amount > 0) {
          const skill = this.attacks.get(e.actionInstanceId);
          if (this.primed && skill === this.second && this.second !== 'witch.abyss_detonation')
            this.next();
          else if (skill === this.first) this.primed = true;
        }
      } else if (this.step === 2 && e.kind === 'HealingUsed' && e.actorId === 'player') this.next();
      else if (this.step === 3 && e.kind === 'DodgeStarted' && e.actorId === 'player') this.next();
    }
  }

  hint(
    player: EntitySnapshot,
    keys: KeyBindings,
    pad: PadBindings,
    device: 'touch' | 'pad' | 'keys',
    remaining: number,
  ) {
    const touch = device === 'touch';
    const button = (action: ActionKey) =>
      device === 'pad'
        ? ([
            'A',
            'B',
            'X',
            'Y',
            'LB',
            'RB',
            'LT',
            'RT',
            'Back',
            'Start',
            'LS',
            'RS',
            '↑',
            '↓',
            '←',
            '→',
          ][pad[action]] ?? String(pad[action]))
        : keycap(keys[action]);
    const move =
      device === 'keys'
        ? [keys.moveForward, keys.moveLeft, keys.moveBack, keys.moveRight].map(keycap).join(' ')
        : 'Левый стик';
    const basic = touch ? 'кнопка атаки' : button('basic');
    const hero = heroNames[this.build.classId];
    if (this.step === 0)
      return (
        move +
        ' — выйдите за край вражеского сектора до удара. ' +
        (touch
          ? 'Для прицела потяните кнопку атаки.'
          : (device === 'pad' ? 'Правый стик' : 'Мышь') + ' — прицел, ' + basic + ' — атака.')
      );
    if (this.step === 1) {
      const skill = (id: string) => {
        const index = this.build.skills.findIndex((s) => s.id === id);
        if (index < 0) return combatSkillName(id) + ' (' + basic + ')';
        return (
          combatSkillName(id) +
          ' (' +
          (touch ? index + 1 : button((['skill1', 'skill2', 'skill3'] as const)[index]!)) +
          ')'
        );
      };
      const need =
        this.build.skills.find((s) => s.id === this.second)?.cost.secondary ??
        this.build.skills.find((s) => s.id === this.first)?.cost.secondary ??
        0;
      const gather =
        player.secondary < need && (!this.primed || this.second === 'witch.abyss_detonation')
          ? resourceNames[this.build.secondaryResource] +
            ' ' +
            Math.floor(player.secondary) +
            '/' +
            need +
            '. Попадайте базовой атакой (' +
            basic +
            '). '
          : '';
      const combo =
        this.second === 'witch.abyss_detonation'
          ? skill(this.first) + ' на врага → ' + skill(this.second) + ' по метке.'
          : skill(this.first) + ' → ' + skill(this.second) + '.';
      return hero + ' · ' + gather + combo;
    }
    if (this.step === 2)
      return (
        (touch ? 'Флакон справа вверху' : button('heal')) +
        ' — лечение. ' +
        (!player.healCharges
          ? 'Зарядов нет. Идите дальше.'
          : player.hp >= player.maxHp
            ? 'Здоровье полное. Заряд сохранён.'
            : 'Восстановите здоровье. Зарядов осталось ' + player.healCharges + '.')
      );
    if (this.step === 3)
      return (
        (touch ? 'Двойная стрелка' : button('dodge')) +
        ' — перекат сквозь снаряд. Из зоны «Выйти» уйдите пешком до вспышки.'
      );
    return remaining
      ? 'Следуйте за стрелкой к обязательным группам. Осталось ' +
          remaining +
          '. После зачистки откроются ворота.'
      : 'Ворота открыты. По стрелке пройдите на арену босса.';
  }
}
