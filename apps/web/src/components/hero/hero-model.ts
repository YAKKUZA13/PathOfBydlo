import {
  resolveBuild,
  type ModifierOp,
  type PlayerBuildV1,
  type ResolvedBuild,
} from '@arpg/game-domain';
import { CATALOG } from '../../content';

export const classes: Record<string, string> = {
  witch: 'Ведьма',
  druid: 'Друид',
  ranger: 'Следопыт',
  knight: 'Рыцарь',
};
export const slots = ['weapon', 'armor', 'charm'] as const;
export type GearSlot = (typeof slots)[number];
export const slotNames: Record<GearSlot, string> = {
  weapon: 'Оружие',
  armor: 'Броня',
  charm: 'Талисман',
};
export const items = CATALOG.items ?? {};
export const activeSkills = Object.values(CATALOG.skills).filter(
  (skill) =>
    skill.slot === 'active' &&
    (skill.playerAvailable ||
      Object.values(CATALOG.classes).some((cls) => cls.defaultSkillIds.includes(skill.id))),
);
export const names: Record<string, string> = {
  'knight.basic_cut': 'Удар двуручником',
  'knight.cleave': 'Рассечение',
  'knight.verdict': 'Приговор',
  'knight.whirl': 'Золотой вихрь',
  'weapon.ash-wand': 'Пепельный жезл',
  'weapon.hunting-bow': 'Охотничий лук',
  'weapon.crossbow': 'Склепный арбалет',
  'weapon.spear': 'Могильное копьё',
  'armor.hide': 'Потёртый нагрудник',
  'armor.ward': 'Тканая мантия',
  'charm.life': 'Кровавый камень',
  'charm.focus': 'Призматический фокус',
  'witch.basic_void_bolt': 'Снаряд Пустоты',
  'witch.blood_sigil': 'Кровавая печать',
  'witch.abyss_detonation': 'Взрыв Бездны',
  'witch.summon_wisp': 'Призыв огонька',
  'druid.basic_primal_swipe': 'Первобытный взмах',
  'druid.entangling_roots': 'Опутывающие корни',
  'druid.form_bear': 'Облик медведя',
  'druid.form_wolf': 'Облик волка',
  'ranger.basic_piercing_shot': 'Пробивной выстрел',
  'ranger.basic_crossbow': 'Арбалетный болт',
  'ranger.basic_spear': 'Укол копьём',
  'ranger.shrapnel_volley': 'Залп осколков',
  'ranger.pinning_arrow': 'Пригвождающая стрела',
  'ranger.spear_sweep': 'Взмах копьём',
  'w.start': 'Посвящение',
  'w.abyss1': 'Канал Пустоты',
  'w.abyss2': 'Пожиратель света',
  'w.mana1': 'Глубокий колодец',
  'w.mana2': 'Бездонный источник',
  'w.armor1': 'Костяная броня',
  'w.armor2': 'Могильный оплот',
  'w.hp1': 'Кровавый обряд',
  'w.hp2': 'Багровый завет',
  'w.essence1': 'Запас эссенции',
  'w.crit1': 'Точный удар',
  'w.critdmg1': 'Суровый приговор',
  'w.shield1': 'Защита души',
  'w.move1': 'Лёгкий шаг',
  'w.cross1': 'Зверь внутри',
  'mod.skill.split_bolt': 'Двойной снаряд',
  'mod.skill.focused_cast': 'Сосредоточение',
  'mod.skill.swift_ritual': 'Быстрый ритуал',
  'mod.resource.confluence': 'Слияние',
};
export const nameOf = (id: string, fallback?: string) => names[id] ?? fallback ?? id;

export function getStats(build: PlayerBuildV1) {
  try {
    return resolveBuild(CATALOG, build);
  } catch {
    return null;
  }
}

export const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const signed = (value: number) => `${value > 0 ? '+' : ''}${number.format(value)}`;
const statNames = {
  maxHp: 'Здоровье',
  maxMana: 'Мана',
  maxSecondary: 'Классовый ресурс',
  armor: 'Броня',
  energyShieldMax: 'Энергетический щит',
  critChance: 'Шанс крит. удара',
  critMultiplier: 'Множитель крит. удара',
  moveSpeed: 'Скорость движения',
  damagePct: 'Урон',
  guardReduction: 'Эффективность блока',
  healCharges: 'Заряды лечения',
  penetration: 'Пробитие сопротивлений',
  armorPenetration: 'Пробитие брони',
};
const percentStats = new Set([
  'critChance',
  'damagePct',
  'guardReduction',
  'penetration',
  'armorPenetration',
]);
export function describeOp(op: ModifierOp): string {
  switch (op.op) {
    case 'addStat':
      return `${statNames[op.stat]} ${percentStats.has(op.stat) ? signed(op.value * 100) + '%' : signed(op.value)}`;
    case 'multiplyStat':
      return `${statNames[op.stat]} ×${number.format(op.value)}`;
    case 'changeProjectileCount':
      return `Снаряды ${signed(op.value)}`;
    case 'changeCooldown':
      return `Перезарядка ${signed(op.value / 60)} с`;
    case 'changePhaseTicks':
      return `${{ windupTicks: 'Подготовка', activeTicks: 'Действие', recoveryTicks: 'Восстановление' }[op.phase]} ${signed(op.value / 60)} с`;
    case 'changeCost':
      return `Расход ${op.resource === 'mana' ? 'маны' : 'ресурса'} ${signed(op.value)}`;
    case 'addTag':
      return op.tag;
  }
}

export function spentPoints(build: PlayerBuildV1) {
  return (
    build.passiveIds.reduce((sum, id) => sum + (CATALOG.passives[id]?.cost ?? 0), 0) +
    build.modifierIds.reduce((sum, id) => sum + (CATALOG.modifiers[id]?.budgetCost ?? 0), 0)
  );
}

export function equip(build: PlayerBuildV1, slot: GearSlot, id?: string) {
  return [
    ...(build.equipmentIds ?? []).filter((itemId) => items[itemId]?.slot !== slot),
    ...(id ? [id] : []),
  ];
}

const compareStats = [
  ['maxHp', (s: ResolvedBuild) => s.stats.maxHp],
  ['maxMana', (s: ResolvedBuild) => s.stats.maxMana],
  ['armor', (s: ResolvedBuild) => s.stats.armor],
  ['energyShieldMax', (s: ResolvedBuild) => s.stats.energyShieldMax],
  ['penetration', (s: ResolvedBuild) => (s.penetration ?? 0) * 100],
  ['armorPenetration', (s: ResolvedBuild) => (s.armorPenetration ?? 0) * 100],
] as const;

export function itemChanges(current: ResolvedBuild | null, next: ResolvedBuild | null) {
  if (!current || !next) return [];
  return compareStats.flatMap(([stat, value]) => {
    const before = value(current);
    const after = value(next);
    const delta = after - before;
    const unit = percentStats.has(stat) ? '%' : '';
    return Math.abs(delta) < 0.001
      ? []
      : [
          {
            label: statNames[stat],
            value: `${signed(delta)}${unit}`,
            comparison: `${number.format(before)}${unit} → ${number.format(after)}${unit}`,
            positive: delta > 0,
          },
        ];
  });
}

export const weaponDetails: Record<string, string> = {
  'ranger.basic_piercing_shot': 'Стрела пробивает до трёх целей на одной линии.',
  'ranger.basic_crossbow': 'Болт останавливается на первой цели. Арбалет игнорирует 10% брони.',
  'ranger.basic_spear':
    'Укол достаёт на 3,4 единицы. С копьём «Взмах» бьёт по кругу и отбрасывает до четырёх врагов.',
};

// Both paths spend the one point left after the standard starting node.
// They are shortcuts into the shared tree, never class restrictions.
export const earlyChoices: Record<string, readonly (readonly [string, string])[]> = {
  witch: [
    ['w.mana1', 'Запас маны для Печати и Взрыва'],
    ['w.abyss1', 'Усилить прямой урон заклинаний'],
  ],
  knight: [
    ['w.armor1', 'Смягчить физические удары вблизи'],
    ['w.move1', 'Быстрее догонять стрелков'],
  ],
  druid: [
    ['w.hp1', 'Дольше держаться в гуще врагов'],
    ['w.mana1', 'Оставить ману на Корни после смены формы'],
  ],
  ranger: [
    ['w.crit1', 'Чаще наносить критические удары'],
    ['w.move1', 'Держать дистанцию между выстрелами'],
  ],
};
