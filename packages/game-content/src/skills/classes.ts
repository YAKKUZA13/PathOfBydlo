import type { SkillDefinitionV1 } from '@arpg/game-domain';

/**
 * Off-class basics prove the "no hard class lock" rule: classes define identity,
 * starting resources and passives, never availability of a skill.
 */
export const CLASS_SKILLS: Record<string, SkillDefinitionV1> = {
  'druid.basic_primal_swipe': {
    schemaVersion: 1,
    id: 'druid.basic_primal_swipe',
    title: 'Primal Swipe',
    tags: ['attack', 'area', 'nature'],
    slot: 'basic',
    targeting: 'direction',
    phases: { windupTicks: 11, activeTicks: 2, recoveryTicks: 10 },
    movement: { speedMultiplier: 0.7, allowRetarget: true, dodgeCancels: true },
    cooldownTicks: 0,
    costPolicy: 'onStart',
    cost: {},
    hit: {
      hitShape: { kind: 'arcSector', radius: 2.2, angleDeg: 120 },
      damage: [{ type: 'nature', baseAmount: 12, tags: ['attack', 'nature'] }],
      avoidance: 'dodgeableStrike',
      blockable: true,
      parryable: false,
      staggerPower: 5,
      knockbackDistance: 0.25,
      maxHitsPerTargetPerAction: 1,
      maxTargets: 4,
      targetFilter: 'enemiesOnly',
    },
    effects: [
      { kind: 'grantResource', resource: 'mana', amount: 2, oncePerAction: true },
      { kind: 'grantResource', resource: 'secondary', amount: 4, oncePerAction: true },
    ],
    visual: { animationIntentId: 'attack', vfxPresetId: 'vfx-primal-swipe' },
  },

  'ranger.basic_piercing_shot': {
    schemaVersion: 1,
    id: 'ranger.basic_piercing_shot',
    title: 'Piercing Shot',
    tags: ['attack', 'projectile'],
    slot: 'basic',
    targeting: 'direction',
    phases: { windupTicks: 10, activeTicks: 1, recoveryTicks: 9 },
    movement: { speedMultiplier: 0.65, allowRetarget: true, dodgeCancels: true },
    cooldownTicks: 0,
    costPolicy: 'onStart',
    cost: {},
    hit: {
      hitShape: {
        kind: 'projectileSphere',
        radius: 0.26,
        speed: 22,
        lifetimeTicks: 45,
        pierce: true,
        stopOnWall: true,
      },
      damage: [{ type: 'physical', baseAmount: 12, tags: ['attack', 'projectile'] }],
      avoidance: 'dodgeableProjectile',
      blockable: true,
      parryable: false,
      staggerPower: 4,
      knockbackDistance: 0.1,
      maxHitsPerTargetPerAction: 1,
      maxTargets: 3,
      targetFilter: 'enemiesOnly',
    },
    effects: [
      { kind: 'grantResource', resource: 'mana', amount: 2, oncePerAction: true },
      { kind: 'grantResource', resource: 'secondary', amount: 4, oncePerAction: true },
    ],
    visual: { animationIntentId: 'attack', vfxPresetId: 'vfx-piercing-shot' },
  },

  'druid.entangling_roots': {
    schemaVersion: 1,
    id: 'druid.entangling_roots',
    title: 'Entangling Roots',
    tags: ['spell', 'area', 'nature', 'curse'],
    slot: 'active',
    targeting: 'worldPoint',
    phases: { windupTicks: 20, activeTicks: 1, recoveryTicks: 18 },
    movement: { speedMultiplier: 0.4, allowRetarget: true, dodgeCancels: true },
    cooldownTicks: 420,
    costPolicy: 'onStart',
    cost: { mana: 22, secondary: 20 },
    hit: {
      hitShape: {
        kind: 'groundZone',
        radius: 2.8,
        durationTicks: 150,
        intervalTicks: 30,
        maxTargets: 8,
      },
      damage: [{ type: 'nature', baseAmount: 7, tags: ['spell', 'area', 'nature'] }],
      avoidance: 'persistentArea',
      blockable: false,
      parryable: false,
      staggerPower: 3,
      knockbackDistance: 0,
      maxHitsPerTargetPerAction: 5,
      targetFilter: 'enemiesOnly',
    },
    effects: [{ kind: 'applyStatus', statusId: 'entangled', stacks: 1, durationTicks: 90 }],
    telegraph: {
      kind: 'circle',
      radius: 2.8,
      followCaster: false,
      warningTicks: 20,
      colorKey: 'nature',
    },
    visual: {
      animationIntentId: 'cast',
      vfxPresetId: 'vfx-entangling-roots',
      telegraphPresetId: 'telegraph-nature-circle',
    },
  },

  'ranger.shrapnel_volley': {
    schemaVersion: 1,
    id: 'ranger.shrapnel_volley',
    title: 'Shrapnel Volley',
    tags: ['attack', 'projectile'],
    slot: 'active',
    targeting: 'direction',
    phases: { windupTicks: 16, activeTicks: 1, recoveryTicks: 20 },
    movement: { speedMultiplier: 0.5, allowRetarget: true, dodgeCancels: true },
    cooldownTicks: 300,
    costPolicy: 'onStart',
    cost: { mana: 24, secondary: 20 },
    hit: {
      hitShape: {
        kind: 'projectileSphere',
        radius: 0.26,
        speed: 20,
        lifetimeTicks: 40,
        pierce: false,
        stopOnWall: true,
      },
      damage: [{ type: 'physical', baseAmount: 11, tags: ['attack', 'projectile'] }],
      avoidance: 'dodgeableProjectile',
      blockable: true,
      parryable: false,
      staggerPower: 3,
      knockbackDistance: 0.1,
      maxHitsPerTargetPerAction: 1,
      volley: { count: 4, spreadDeg: 22, pattern: 'arc' },
      targetFilter: 'enemiesOnly',
    },
    effects: [
      { kind: 'applyStatus', statusId: 'wounded', stacks: 1, durationTicks: 60, chance: 0.6 },
    ],
    telegraph: {
      kind: 'line',
      radius: 10,
      angleDeg: 22,
      followCaster: true,
      warningTicks: 16,
      colorKey: 'physical',
    },
    visual: {
      animationIntentId: 'attack',
      vfxPresetId: 'vfx-shrapnel-volley',
      telegraphPresetId: 'telegraph-physical-fan',
    },
  },
};

const swipe = CLASS_SKILLS['druid.basic_primal_swipe']!;
const arrow = CLASS_SKILLS['ranger.basic_piercing_shot']!;
const roots = CLASS_SKILLS['druid.entangling_roots']!;
for (const [form, title] of [
  ['bear', 'Bear Form'],
  ['wolf', 'Wolf Form'],
] as const) {
  const id = `druid.form_${form}`;
  CLASS_SKILLS[id] = {
    ...roots,
    id,
    title,
    playerAvailable: true,
    targeting: 'self',
    hit: undefined,
    telegraph: undefined,
    phases: { windupTicks: 16, activeTicks: 1, recoveryTicks: 12 },
    cost: { mana: 15, secondary: 10 },
    cooldownTicks: 360,
    effects: [{ kind: 'transform', form, durationTicks: 600 }],
    tags: ['spell', 'shapeshift', 'nature'],
  };
}
CLASS_SKILLS['druid.basic_bear'] = {
  ...swipe,
  id: 'druid.basic_bear',
  title: 'Bear Maul',
  phases: { windupTicks: 14, activeTicks: 2, recoveryTicks: 14 },
  hit: {
    ...swipe.hit!,
    hitShape: { kind: 'arcSector', radius: 2.5, angleDeg: 150 },
    damage: [{ type: 'physical', baseAmount: 24, tags: ['attack'] }],
    knockbackDistance: 0.8,
    staggerPower: 15,
  },
};
CLASS_SKILLS['druid.basic_wolf'] = {
  ...swipe,
  id: 'druid.basic_wolf',
  title: 'Wolf Claw',
  phases: { windupTicks: 6, activeTicks: 1, recoveryTicks: 8 },
  hit: {
    ...swipe.hit!,
    damage: [{ type: 'nature', baseAmount: 14, tags: ['attack', 'nature'] }],
    knockbackDistance: 0.1,
  },
};
CLASS_SKILLS['ranger.basic_crossbow'] = {
  ...arrow,
  id: 'ranger.basic_crossbow',
  title: 'Crossbow Bolt',
  phases: { windupTicks: 18, activeTicks: 1, recoveryTicks: 15 },
  hit: {
    ...arrow.hit!,
    damage: [{ type: 'physical', baseAmount: 28, tags: ['attack', 'projectile'] }],
  },
};
CLASS_SKILLS['ranger.basic_spear'] = {
  ...swipe,
  id: 'ranger.basic_spear',
  title: 'Spear Thrust',
  hit: {
    ...swipe.hit!,
    hitShape: { kind: 'arcSector', radius: 3.4, angleDeg: 38 },
    damage: [{ type: 'physical', baseAmount: 18, tags: ['attack'] }],
    knockbackDistance: 0.6,
  },
};
CLASS_SKILLS['ranger.pinning_arrow'] = {
  ...arrow,
  id: 'ranger.pinning_arrow',
  title: 'Pinning Arrow',
  slot: 'active',
  playerAvailable: true,
  cost: { mana: 18, secondary: 12 },
  cooldownTicks: 210,
  effects: [{ kind: 'applyStatus', statusId: 'entangled', stacks: 1, durationTicks: 90 }],
  hit: {
    ...arrow.hit!,
    damage: [{ type: 'physical', baseAmount: 36, tags: ['attack', 'projectile'] }],
  },
};
CLASS_SKILLS['ranger.spear_sweep'] = {
  ...swipe,
  id: 'ranger.spear_sweep',
  title: 'Spear Sweep',
  slot: 'active',
  playerAvailable: true,
  cost: { mana: 20, secondary: 15 },
  cooldownTicks: 240,
  hit: {
    ...swipe.hit!,
    hitShape: { kind: 'arcSector', radius: 3.8, angleDeg: 200 },
    damage: [{ type: 'physical', baseAmount: 38, tags: ['attack', 'area'] }],
    knockbackDistance: 1,
  },
  effects: [{ kind: 'applyStatus', statusId: 'bleeding', stacks: 2, durationTicks: 150 }],
};
// The greatsword earns resolve once per successful swing, even against a pack.
const cut: SkillDefinitionV1 = {
  ...swipe,
  id: 'knight.basic_cut',
  title: 'Greatsword Cut',
  tags: ['attack', 'area'],
  phases: { windupTicks: 14, activeTicks: 2, recoveryTicks: 13 },
  movement: { speedMultiplier: 0.56, allowRetarget: true, dodgeCancels: true },
  hit: {
    ...swipe.hit!,
    hitShape: { kind: 'arcSector', radius: 2.65, angleDeg: 108 },
    damage: [{ type: 'physical', baseAmount: 18, tags: ['attack', 'area'] }],
    staggerPower: 8,
  },
  effects: [
    { kind: 'grantResource', resource: 'mana', amount: 3, oncePerAction: true },
    { kind: 'grantResource', resource: 'secondary', amount: 6, oncePerAction: true },
  ],
  visual: { animationIntentId: 'attack', vfxPresetId: 'vfx-knight-cut' },
};
CLASS_SKILLS[cut.id] = cut;
const cleave: SkillDefinitionV1 = {
  ...cut,
  id: 'knight.cleave',
  title: 'Rending Arc',
  slot: 'active',
  playerAvailable: true,
  cost: { mana: 14 },
  cooldownTicks: 150,
  phases: { windupTicks: 16, activeTicks: 2, recoveryTicks: 15 },
  hit: {
    ...cut.hit!,
    hitShape: { kind: 'arcSector', radius: 3.1, angleDeg: 175 },
    damage: [{ type: 'physical', baseAmount: 31, tags: ['attack', 'area'] }],
    maxTargets: 8,
  },
  effects: [{ kind: 'applyStatus', statusId: 'bleeding', stacks: 2, durationTicks: 150 }],
  visual: { animationIntentId: 'attack', vfxPresetId: 'vfx-knight-cleave' },
};
CLASS_SKILLS[cleave.id] = cleave;
CLASS_SKILLS['knight.verdict'] = {
  ...cleave,
  id: 'knight.verdict',
  title: 'Verdict',
  cost: { mana: 20 },
  cooldownTicks: 240,
  phases: { windupTicks: 26, activeTicks: 2, recoveryTicks: 20 },
  hit: {
    ...cut.hit!,
    hitShape: { kind: 'arcSector', radius: 3.45, angleDeg: 55 },
    damage: [{ type: 'physical', baseAmount: 55, tags: ['attack', 'area'] }],
    staggerPower: 32,
    knockbackDistance: 1.1,
  },
  effects: [],
  visual: { animationIntentId: 'attack-heavy', vfxPresetId: 'vfx-knight-verdict' },
};
CLASS_SKILLS['knight.whirl'] = {
  ...cleave,
  id: 'knight.whirl',
  title: 'Golden Whirl',
  cost: { mana: 12, secondary: 18 },
  cooldownTicks: 300,
  phases: { windupTicks: 18, activeTicks: 3, recoveryTicks: 19 },
  hit: {
    ...cut.hit!,
    hitShape: { kind: 'arcSector', radius: 3.2, angleDeg: 360 },
    damage: [{ type: 'physical', baseAmount: 43, tags: ['attack', 'area'] }],
    maxTargets: 12,
    knockbackDistance: 0.85,
  },
  effects: [],
  visual: { animationIntentId: 'attack-heavy', vfxPresetId: 'vfx-knight-whirl' },
};
for (const skill of Object.values(CLASS_SKILLS))
  if ((skill.cost.secondary ?? 0) > 0)
    Object.assign(skill, {
      secondaryResource: skill.id.startsWith('druid.')
        ? 'primalCharge'
        : skill.id.startsWith('knight.')
          ? 'resolve'
          : 'focus',
    });
