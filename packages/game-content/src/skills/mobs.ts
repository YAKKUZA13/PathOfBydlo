import type { SkillDefinitionV1 } from '@arpg/game-domain';

export const MOB_SKILLS: Record<string, SkillDefinitionV1> = {
  'mob.ash_stalker_claw': {
    schemaVersion: 1,
    id: 'mob.ash_stalker_claw',
    title: 'Ash Claw',
    tags: ['attack', 'area', 'blood'],
    slot: 'active',
    targeting: 'direction',
    phases: { windupTicks: 16, activeTicks: 2, recoveryTicks: 20 },
    movement: { speedMultiplier: 0.2, allowRetarget: true, dodgeCancels: false },
    cooldownTicks: 90,
    costPolicy: 'onStart',
    cost: {},
    hit: {
      hitShape: { kind: 'arcSector', radius: 2.1, angleDeg: 100 },
      damage: [
        { type: 'physical', baseAmount: 12, tags: ['attack'] },
        { type: 'blood', baseAmount: 6, tags: ['attack', 'blood'] },
      ],
      avoidance: 'dodgeableStrike',
      blockable: true,
      parryable: true,
      staggerPower: 6,
      knockbackDistance: 0.5,
      maxHitsPerTargetPerAction: 1,
      targetFilter: 'enemiesOnly',
    },
    effects: [
      { kind: 'applyStatus', statusId: 'bleeding', stacks: 1, durationTicks: 120, chance: 0.4 },
    ],
    telegraph: {
      kind: 'sector',
      radius: 2.1,
      angleDeg: 100,
      followCaster: true,
      warningTicks: 16,
      colorKey: 'blood',
    },
    visual: {
      animationIntentId: 'attack',
      vfxPresetId: 'vfx-claw',
      telegraphPresetId: 'telegraph-claw-sector',
    },
  },

  'mob.crypt_channeler_bolt': {
    schemaVersion: 1,
    id: 'mob.crypt_channeler_bolt',
    title: 'Crypt Bolt',
    tags: ['attack', 'projectile'],
    slot: 'active',
    targeting: 'direction',
    phases: { windupTicks: 30, activeTicks: 1, recoveryTicks: 24 },
    movement: { speedMultiplier: 0.35, allowRetarget: true, dodgeCancels: false },
    cooldownTicks: 120,
    costPolicy: 'onStart',
    cost: {},
    hit: {
      hitShape: {
        kind: 'projectileSphere',
        radius: 0.34,
        speed: 9,
        lifetimeTicks: 120,
        pierce: false,
        stopOnWall: true,
      },
      damage: [
        { type: 'chaos', baseAmount: 8, tags: ['attack'] },
        { type: 'abyss', baseAmount: 8, tags: ['attack', 'abyss'] },
      ],
      avoidance: 'dodgeableProjectile',
      blockable: true,
      parryable: false,
      staggerPower: 4,
      knockbackDistance: 0.3,
      maxHitsPerTargetPerAction: 1,
      targetFilter: 'enemiesOnly',
    },
    effects: [
      { kind: 'applyStatus', statusId: 'corrupted', stacks: 1, durationTicks: 120, chance: 0.5 },
    ],
    telegraph: {
      kind: 'line',
      radius: 9,
      followCaster: true,
      warningTicks: 30,
      colorKey: 'chaos',
    },
    visual: {
      animationIntentId: 'cast',
      vfxPresetId: 'vfx-crypt-bolt',
      telegraphPresetId: 'telegraph-chaos-line',
    },
  },

  'summon.wisp_bolt': {
    schemaVersion: 1,
    id: 'summon.wisp_bolt',
    title: 'Wisp Bolt',
    tags: ['spell', 'projectile', 'abyss'],
    slot: 'active',
    targeting: 'direction',
    phases: { windupTicks: 10, activeTicks: 1, recoveryTicks: 14 },
    movement: { speedMultiplier: 0.6, allowRetarget: true, dodgeCancels: false },
    cooldownTicks: 45,
    costPolicy: 'onStart',
    cost: {},
    hit: {
      hitShape: {
        kind: 'projectileSphere',
        radius: 0.28,
        speed: 12,
        lifetimeTicks: 90,
        pierce: false,
        stopOnWall: true,
      },
      damage: [{ type: 'abyss', baseAmount: 6, tags: ['spell', 'abyss'] }],
      avoidance: 'dodgeableProjectile',
      blockable: true,
      parryable: false,
      staggerPower: 2,
      knockbackDistance: 0,
      maxHitsPerTargetPerAction: 1,
      targetFilter: 'enemiesOnly',
    },
    effects: [],
    visual: { animationIntentId: 'cast', vfxPresetId: 'vfx-wisp-bolt' },
  },
};

const claw = MOB_SKILLS['mob.ash_stalker_claw']!;
const bolt = MOB_SKILLS['mob.crypt_channeler_bolt']!;

MOB_SKILLS['mob.rime_shard'] = {
  ...bolt,
  id: 'mob.rime_shard',
  title: 'Ледяные осколки',
  hit: {
    ...bolt.hit!,
    volley: { count: 3, spreadDeg: 28, pattern: 'arc' },
    damage: [{ type: 'cold', baseAmount: 12, tags: ['projectile'] }],
  },
  effects: [],
  telegraph: { ...bolt.telegraph!, colorKey: 'cold' },
};

MOB_SKILLS['mob.ember_bite'] = {
  ...claw,
  id: 'mob.ember_bite',
  title: 'Огненный укус',
  tags: ['attack', 'area'],
  phases: { windupTicks: 12, activeTicks: 2, recoveryTicks: 16 },
  cooldownTicks: 67,
  hit: {
    ...claw.hit!,
    hitShape: { kind: 'arcSector', radius: 1.85, angleDeg: 70 },
    damage: [{ type: 'fire', baseAmount: 17, tags: ['attack'] }],
  },
  effects: [],
  telegraph: { ...claw.telegraph!, radius: 1.85, angleDeg: 70, warningTicks: 12, colorKey: 'fire' },
};

MOB_SKILLS['mob.root_slam'] = {
  ...claw,
  id: 'mob.root_slam',
  title: 'Каменный удар',
  tags: ['attack', 'area', 'nature'],
  phases: { windupTicks: 28, activeTicks: 2, recoveryTicks: 30 },
  cooldownTicks: 110,
  hit: {
    ...claw.hit!,
    hitShape: { kind: 'disk', radius: 2.8 },
    damage: [{ type: 'nature', baseAmount: 24, tags: ['attack', 'nature'] }],
    staggerPower: 10,
    knockbackDistance: 1.1,
  },
  effects: [],
  telegraph: {
    kind: 'circle',
    radius: 2.8,
    warningTicks: 28,
    followCaster: true,
    colorKey: 'nature',
  },
  visual: { ...claw.visual, animationIntentId: 'heavy' },
};
