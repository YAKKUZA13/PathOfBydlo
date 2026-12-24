import { SIM_HZ, type EntitySnapshot, type SkillDefinitionV1 } from '@arpg/game-domain';

const skillNames: Record<string, string> = {
  'knight.basic_cut': 'Удар двуручником',
  'knight.cleave': 'Рассечение',
  'knight.verdict': 'Приговор',
  'knight.whirl': 'Золотой вихрь',
  'witch.basic_void_bolt': 'Снаряд Бездны',
  'witch.blood_sigil': 'Кровавая печать',
  'witch.abyss_detonation': 'Взрыв Бездны',
  'witch.summon_wisp': 'Призыв огонька',
  'druid.basic_primal_swipe': 'Удар Друида',
  'druid.entangling_roots': 'Оплетающие корни',
  'druid.form_bear': 'Облик медведя',
  'druid.form_wolf': 'Облик волка',
  'druid.basic_bear': 'Удар медведя',
  'druid.basic_wolf': 'Укус волка',
  'ranger.basic_piercing_shot': 'Пробивающий выстрел',
  'ranger.basic_crossbow': 'Арбалетный болт',
  'ranger.basic_spear': 'Укол копьём',
  'ranger.shrapnel_volley': 'Осколочный залп',
  'ranger.pinning_arrow': 'Сковывающая стрела',
  'ranger.spear_sweep': 'Взмах копьём',
};

export function combatSkillName(id: string, title?: string): string {
  return skillNames[id] ?? title ?? id;
}

const shortSkillNames: Record<string, string> = {
  'knight.basic_cut': 'Удар',
  'knight.cleave': 'Разрез',
  'knight.verdict': 'Приговор',
  'knight.whirl': 'Вихрь',
  'witch.basic_void_bolt': 'Снаряд',
  'witch.blood_sigil': 'Печать',
  'witch.abyss_detonation': 'Взрыв',
  'witch.summon_wisp': 'Огонёк',
  'druid.basic_primal_swipe': 'Удар',
  'druid.entangling_roots': 'Корни',
  'druid.form_bear': 'Медведь',
  'druid.form_wolf': 'Волк',
  'druid.basic_bear': 'Лапа',
  'druid.basic_wolf': 'Укус',
  'ranger.basic_piercing_shot': 'Выстрел',
  'ranger.basic_crossbow': 'Болт',
  'ranger.basic_spear': 'Укол',
  'ranger.shrapnel_volley': 'Залп',
  'ranger.pinning_arrow': 'Сковывание',
  'ranger.spear_sweep': 'Взмах',
};

export function shortSkillName(id: string, title: string): string {
  return shortSkillNames[id] ?? title;
}

export function skillReadiness(skill: SkillDefinitionV1, player: EntitySnapshot) {
  const cooldown = player.cooldowns?.[skill.id] ?? 0;
  const mana = skill.cost.mana ?? 0;
  const secondary = skill.cost.secondary ?? 0;
  const affordable = player.mana >= mana && player.secondary >= secondary;
  const countdown =
    cooldown > 0 ? `${(Math.ceil((cooldown / SIM_HZ) * 10) / 10).toLocaleString('ru-RU')} с` : '';
  const failure = skill.targeting === 'worldPoint' ? player.groundAim?.reason : undefined;
  const reason = countdown
    ? `Перезарядка · ${countdown}`
    : player.mana < mana
      ? 'Мало маны'
      : player.secondary < secondary
        ? 'Мало классового ресурса'
        : failure === 'out-of-range'
          ? 'Слишком далеко'
          : failure
            ? 'Точка закрыта'
            : '';
  return {
    cooldown,
    countdown,
    affordable,
    reason,
    available: !countdown && affordable && !failure,
  };
}

export function keycap(code: string): string {
  const common: Record<string, string> = {
    Mouse0: 'ЛКМ',
    Mouse1: 'СКМ',
    Mouse2: 'ПКМ',
    Space: 'Пробел',
    Escape: 'Esc',
    ShiftLeft: 'Shift',
    ShiftRight: 'Shift',
    ControlLeft: 'Ctrl',
    ControlRight: 'Ctrl',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };
  return common[code] ?? code.replace(/^(Key|Digit|Numpad)/, '');
}

export const heroNames: Record<string, string> = {
  witch: 'Ведьма',
  druid: 'Друид',
  ranger: 'Следопыт',
  knight: 'Рыцарь',
};
export const resourceNames: Record<string, string> = {
  essence: 'Эссенция',
  primalCharge: 'Заряд',
  focus: 'Фокус',
  resolve: 'Решимость',
};

export const enemyNames: Record<string, string> = {
  'ash-stalker': 'Пепельный охотник',
  'crypt-channeler': 'Заклинатель крипты',
  'chaos-construct': 'Конструкт Хаоса',
  'grief-king': 'Король скорби',
  'eclipse-lord': 'Владыка затмения',
  'bone-tyrant': 'Костяной тиран',
  'frost-warden': 'Ледяной страж',
  'ember-widow': 'Пепельная вдова',
};
