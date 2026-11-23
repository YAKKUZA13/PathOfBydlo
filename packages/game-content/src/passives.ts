import type { ModifierDefinitionV1, ModifierOp, PassiveNodeV1 } from '@arpg/game-domain';

interface NodeSpec {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: 'small' | 'notable' | 'crossClass';
  readonly x: number;
  readonly y: number;
  readonly connections: readonly string[];
  readonly ops: readonly ModifierOp[];
  readonly cost: number;
  readonly classAffinity?: string;
}

const SPECS: readonly NodeSpec[] = [
  {
    id: 'w.start',
    title: 'Abyssal Initiate',
    description: 'Starting witch node: +5% damage, +10 maximum life.',
    kind: 'notable',
    x: 0,
    y: 0,
    connections: [
      'w.abyss1',
      'w.mana1',
      'w.armor1',
      'w.hp1',
      'w.crit1',
      'w.move1',
      'w.essence1',
      'w.shield1',
    ],
    ops: [
      { op: 'addStat', stat: 'damagePct', value: 0.05 },
      { op: 'addStat', stat: 'maxHp', value: 10 },
    ],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.abyss1',
    title: 'Void Channel',
    description: '+10% damage.',
    kind: 'small',
    x: 0,
    y: -1,
    connections: ['w.start', 'w.abyss2'],
    ops: [{ op: 'addStat', stat: 'damagePct', value: 0.1 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.abyss2',
    title: 'Devourer of Light',
    description: 'Notable: +18% damage.',
    kind: 'notable',
    x: 0,
    y: -2,
    connections: ['w.abyss1'],
    ops: [{ op: 'addStat', stat: 'damagePct', value: 0.18 }],
    cost: 2,
    classAffinity: 'witch',
  },
  {
    id: 'w.mana1',
    title: 'Deep Well',
    description: '+20 maximum mana.',
    kind: 'small',
    x: 1,
    y: -1,
    connections: ['w.start', 'w.mana2'],
    ops: [{ op: 'addStat', stat: 'maxMana', value: 20 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.mana2',
    title: 'Bottomless Well',
    description: 'Notable: +30 mana, +10 essence.',
    kind: 'notable',
    x: 2,
    y: -2,
    connections: ['w.mana1'],
    ops: [
      { op: 'addStat', stat: 'maxMana', value: 30 },
      { op: 'addStat', stat: 'maxSecondary', value: 10 },
    ],
    cost: 2,
    classAffinity: 'witch',
  },
  {
    id: 'w.armor1',
    title: 'Bone Plating',
    description: '+25 armor.',
    kind: 'small',
    x: 1,
    y: 0,
    connections: ['w.start', 'w.armor2'],
    ops: [{ op: 'addStat', stat: 'armor', value: 25 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.armor2',
    title: 'Grave Bulwark',
    description: 'Notable: +50 armor and 5% guard reduction.',
    kind: 'notable',
    x: 2,
    y: 0,
    connections: ['w.armor1'],
    ops: [
      { op: 'addStat', stat: 'armor', value: 50 },
      { op: 'addStat', stat: 'guardReduction', value: 0.05 },
    ],
    cost: 2,
    classAffinity: 'witch',
  },
  {
    id: 'w.hp1',
    title: 'Blood Sacrament',
    description: '+25 maximum life.',
    kind: 'small',
    x: -1,
    y: 0,
    connections: ['w.start', 'w.hp2'],
    ops: [{ op: 'addStat', stat: 'maxHp', value: 25 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.hp2',
    title: 'Crimson Covenant',
    description: 'Notable: +50 life, +1 healing charge.',
    kind: 'notable',
    x: -2,
    y: 0,
    connections: ['w.hp1'],
    ops: [
      { op: 'addStat', stat: 'maxHp', value: 50 },
      { op: 'addStat', stat: 'healCharges', value: 1 },
    ],
    cost: 2,
    classAffinity: 'witch',
  },
  {
    id: 'w.essence1',
    title: 'Essence Tap',
    description: '+15 maximum essence.',
    kind: 'small',
    x: -1,
    y: -1,
    connections: ['w.start'],
    ops: [{ op: 'addStat', stat: 'maxSecondary', value: 15 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.crit1',
    title: 'Cruel Precision',
    description: '+5% critical chance.',
    kind: 'small',
    x: 0,
    y: 1,
    connections: ['w.start', 'w.critdmg1'],
    ops: [{ op: 'addStat', stat: 'critChance', value: 0.05 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.critdmg1',
    title: 'Merciless Verdict',
    description: 'Notable: +0.15 critical multiplier.',
    kind: 'notable',
    x: 0,
    y: 2,
    connections: ['w.crit1'],
    ops: [{ op: 'addStat', stat: 'critMultiplier', value: 0.15 }],
    cost: 2,
    classAffinity: 'witch',
  },
  {
    id: 'w.shield1',
    title: 'Soul Ward',
    description: '+20 energy shield.',
    kind: 'small',
    x: 1,
    y: 1,
    connections: ['w.start'],
    ops: [{ op: 'addStat', stat: 'energyShieldMax', value: 20 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.move1',
    title: 'Restless Step',
    description: '+0.35 movement speed.',
    kind: 'small',
    x: -1,
    y: 1,
    connections: ['w.start', 'w.cross1'],
    ops: [{ op: 'addStat', stat: 'moveSpeed', value: 0.35 }],
    cost: 1,
    classAffinity: 'witch',
  },
  {
    id: 'w.cross1',
    title: 'Beast Within',
    description: 'Cross-class notable: +8% damage, +10 life. No class lock.',
    kind: 'crossClass',
    x: -2,
    y: 1,
    connections: ['w.move1'],
    ops: [
      { op: 'addStat', stat: 'damagePct', value: 0.08 },
      { op: 'addStat', stat: 'maxHp', value: 10 },
    ],
    cost: 2,
  },
];

function makeModifier(node: NodeSpec): ModifierDefinitionV1 {
  return {
    schemaVersion: 1,
    id: `mod.passive.${node.id}`,
    title: node.title,
    kind: 'passive',
    ops: node.ops,
    budgetCost: node.cost,
    maxStacks: 1,
  };
}

export const PASSIVES: Record<string, PassiveNodeV1> = Object.fromEntries(
  SPECS.map((spec) => [
    spec.id,
    {
      schemaVersion: 1 as const,
      id: spec.id,
      title: spec.title,
      description: spec.description,
      kind: spec.kind,
      position: { x: spec.x, y: spec.y },
      connections: spec.connections,
      modifierId: `mod.passive.${spec.id}`,
      cost: spec.cost,
      classAffinity: spec.classAffinity,
    },
  ]),
);

export const PASSIVE_MODIFIERS: Record<string, ModifierDefinitionV1> = Object.fromEntries(
  SPECS.map((spec) => [`mod.passive.${spec.id}`, makeModifier(spec)]),
);

/** Example skill modifiers (support-gem analogue) usable by builds. */
export const SKILL_MODIFIERS: Record<string, ModifierDefinitionV1> = {
  'mod.skill.split_bolt': {
    schemaVersion: 1,
    id: 'mod.skill.split_bolt',
    title: 'Split Bolt',
    kind: 'skill',
    ops: [
      { op: 'changeProjectileCount', value: 1 },
      { op: 'addStat', stat: 'damagePct', value: -0.15 },
    ],
    budgetCost: 2,
    maxStacks: 1,
  },
  'mod.skill.focused_cast': {
    schemaVersion: 1,
    id: 'mod.skill.focused_cast',
    title: 'Focused Cast',
    kind: 'skill',
    ops: [
      { op: 'addStat', stat: 'damagePct', value: 0.2 },
      { op: 'changeCost', resource: 'mana', value: 4 },
    ],
    budgetCost: 2,
    maxStacks: 1,
  },
  'mod.skill.swift_ritual': {
    schemaVersion: 1,
    id: 'mod.skill.swift_ritual',
    title: 'Swift Ritual',
    kind: 'skill',
    ops: [
      { op: 'changePhaseTicks', phase: 'windupTicks', value: -3 },
      { op: 'changeCooldown', value: -20 },
    ],
    budgetCost: 2,
    maxStacks: 1,
  },
  'mod.run.ashen_focus': {
    schemaVersion: 1,
    id: 'mod.run.ashen_focus',
    title: 'Ashen Focus (run-local)',
    kind: 'run',
    ops: [
      { op: 'addStat', stat: 'damagePct', value: 0.1 },
      { op: 'addStat', stat: 'moveSpeed', value: 0.2 },
    ],
    budgetCost: 1,
    maxStacks: 1,
  },
};

SKILL_MODIFIERS['mod.resource.confluence'] = {
  schemaVersion: 1,
  id: 'mod.resource.confluence',
  title: 'Confluence',
  kind: 'skill',
  ops: [],
  budgetCost: 1,
  maxStacks: 1,
};
