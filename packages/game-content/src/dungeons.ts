import type { DungeonDefinitionV1 } from '@arpg/game-domain';
import { CAMPAIGN_DUNGEONS } from './campaign-dungeons';
import { ASH_COURTYARD_PLACEMENTS, ASH_COURTYARD_TEMPLATE } from './ash-courtyard';

const PLACEMENTS = [
  { id: 'p-pillar-nw', prefabId: 'crypt-pillar-01', position: [-14, 0, -6], rotationY: 0 },
  { id: 'p-pillar-sw', prefabId: 'crypt-pillar-01', position: [-14, 0, 6], rotationY: 0 },
  { id: 'p-pillar-c1', prefabId: 'crypt-pillar-01', position: [-1, 0, -6.5], rotationY: 0 },
  { id: 'p-pillar-c2', prefabId: 'crypt-pillar-01', position: [-1, 0, 6.5], rotationY: 0 },
  { id: 'p-pillar-e1', prefabId: 'crypt-pillar-01', position: [5, 0, -7], rotationY: 0 },
  { id: 'p-pillar-e2', prefabId: 'crypt-pillar-01', position: [5, 0, 7], rotationY: 0 },
  { id: 'p-barricade', prefabId: 'stone-barricade', position: [1.5, 0, 3.5], rotationY: 90 },
  { id: 'p-cracked', prefabId: 'crypt-pillar-cracked', position: [3, 0, -3.5], rotationY: 0 },
  { id: 'p-brazier-1', prefabId: 'crypt-brazier', position: [-5, 0, 4], rotationY: 0 },
  { id: 'p-brazier-2', prefabId: 'crypt-brazier', position: [-5, 0, -4], rotationY: 0 },
  { id: 'p-brazier-3', prefabId: 'crypt-brazier', position: [11, 0, 4], rotationY: 0 },
  { id: 'p-brazier-4', prefabId: 'crypt-brazier', position: [11, 0, -4], rotationY: 0 },
  { id: 'p-rubble-1', prefabId: 'crypt-rubble', position: [-9, 0, 8], rotationY: 0 },
  { id: 'p-rubble-2', prefabId: 'crypt-rubble', position: [7, 0, 8], rotationY: 0 },
  { id: 'p-brazier-spawn-1', prefabId: 'crypt-brazier', position: [-18, 0, 4], rotationY: 0 },
  { id: 'p-brazier-spawn-2', prefabId: 'crypt-brazier', position: [-16.5, 0, -4.5], rotationY: 0 },
  { id: 'p-rubble-spawn', prefabId: 'crypt-rubble', position: [-16.5, 0, 6], rotationY: 0 },
] as const;

/** Template dungeon shipped as the editor's "copy the test level" source. */
export const CRYPT_OF_ASHES: DungeonDefinitionV1 = {
  schemaVersion: 1,
  id: 'crypt-of-ashes',
  revision: 1,
  title: 'Crypt of Ashes',
  authorId: 'user_001',
  templateId: 'crypt-small-v1',
  environment: { seed: 42, themeId: 'crypt' },
  placements: PLACEMENTS.map((p) => ({
    id: p.id,
    prefabId: p.prefabId,
    position: [p.position[0], p.position[1], p.position[2]] as [number, number, number],
    rotationY: p.rotationY as 0 | 90 | 180 | 270,
  })),
  spawn: { position: [-18, 0, 0] },
  exit: { position: [20, 0, 0] },
  encounters: [
    { id: 'wave-1', mobId: 'ash-stalker', count: 3, spawnZoneId: 'zone-1' },
    { id: 'wave-2', mobId: 'crypt-channeler', count: 2, spawnZoneId: 'zone-2' },
    { id: 'wave-3', mobId: 'ash-stalker', count: 2, spawnZoneId: 'zone-2' },
  ],
  boss: {
    archetypeId: 'chaos-construct',
    arenaId: 'arena-1',
    selectedAbilityIds: [
      'chaos-construct.arc_slam',
      'chaos-construct.void_burst',
      'chaos-construct.radial_shards',
    ],
    damageOverrides: {
      'chaos-construct.arc_slam': 'physical',
      'chaos-construct.void_burst': 'abyss',
      'chaos-construct.radial_shards': 'chaos',
    },
  },
  rewardTier: 'standard',
  combat: {
    schemaVersion: 1,
    combatRulesetVersion: 'combat-0.1',
    boss: {
      archetypeId: 'chaos-construct',
      arenaId: 'arena-1',
      selectedAbilityIds: [
        'chaos-construct.arc_slam',
        'chaos-construct.void_burst',
        'chaos-construct.radial_shards',
      ],
      damageOverrides: {
        'chaos-construct.arc_slam': 'physical',
        'chaos-construct.void_burst': 'abyss',
        'chaos-construct.radial_shards': 'chaos',
      },
    },
    enemyOverrides: {
      'ash-stalker': { healthMultiplier: 1, damageMultiplier: 1, speedMultiplier: 1 },
      'crypt-channeler': { healthMultiplier: 1, damageMultiplier: 1, speedMultiplier: 1 },
    },
    mapRules: [
      {
        ruleId: 'hazard_periodic_pulse',
        version: 1,
        parameters: {
          periodTicks: 420,
          durationTicks: 60,
          radius: 2.5,
          damage: 5,
          centerX: 2,
          centerZ: 0,
        },
      },
      {
        ruleId: 'on_kill_zone',
        version: 1,
        parameters: {
          radius: 1.6,
          damage: 4,
          durationTicks: 45,
          maxSpawnsPerEncounter: 3,
          minIntervalTicks: 60,
        },
      },
      { ruleId: 'breakable_cover', version: 1, parameters: {} },
    ],
    rewardProposalId: 'reward.standard.ashen-wisp',
  },
};

/** Second published map, demonstrating a different 3-of-9 boss loadout. */
export const HOLLOW_VESTIBULE: DungeonDefinitionV1 = {
  schemaVersion: 1,
  id: 'hollow-vestibule',
  revision: 1,
  title: 'Hollow Vestibule',
  authorId: 'user_002',
  templateId: 'crypt-small-v1',
  environment: { seed: 1337, themeId: 'crypt' },
  placements: PLACEMENTS.slice(0, 10).map((p) => ({
    id: p.id,
    prefabId: p.prefabId,
    position: [p.position[0], p.position[1], p.position[2]] as [number, number, number],
    rotationY: p.rotationY as 0 | 90 | 180 | 270,
  })),
  spawn: { position: [-18, 0, 0] },
  exit: { position: [20, 0, 0] },
  encounters: [
    { id: 'wave-1', mobId: 'ash-stalker', count: 4, spawnZoneId: 'zone-1' },
    { id: 'wave-2', mobId: 'crypt-channeler', count: 3, spawnZoneId: 'zone-2' },
  ],
  boss: {
    archetypeId: 'bone-tyrant',
    arenaId: 'arena-1',
    selectedAbilityIds: ['bone-tyrant.arc_slam', 'bone-tyrant.miasma', 'bone-tyrant.rupture'],
    damageOverrides: {
      'bone-tyrant.arc_slam': 'physical',
      'bone-tyrant.miasma': 'nature',
      'bone-tyrant.rupture': 'blood',
    },
  },
  rewardTier: 'greater',
  combat: {
    schemaVersion: 1,
    combatRulesetVersion: 'combat-0.1',
    boss: {
      archetypeId: 'bone-tyrant',
      arenaId: 'arena-1',
      selectedAbilityIds: ['bone-tyrant.arc_slam', 'bone-tyrant.miasma', 'bone-tyrant.rupture'],
      damageOverrides: {
        'bone-tyrant.arc_slam': 'physical',
        'bone-tyrant.miasma': 'nature',
        'bone-tyrant.rupture': 'blood',
      },
    },
    enemyOverrides: {
      'ash-stalker': { healthMultiplier: 1.25, damageMultiplier: 1.1, speedMultiplier: 1.05 },
    },
    mapRules: [{ ruleId: 'boss_phase_modifier', version: 1, parameters: { hastePct: 10 } }],
    rewardProposalId: 'reward.greater.voidsigil',
  },
};

/** Draft used by tests to prove hazard-coverage rejection. */
export const EMBER_VAULT_DRAFT: DungeonDefinitionV1 = {
  schemaVersion: 1,
  id: 'ember-vault-draft',
  revision: 1,
  title: 'Ember Vault (unpublished)',
  authorId: 'user_001',
  templateId: 'crypt-small-v1',
  environment: { seed: 9, themeId: 'crypt' },
  placements: [],
  spawn: { position: [-18, 0, 0] },
  exit: { position: [20, 0, 0] },
  encounters: [{ id: 'wave-1', mobId: 'ash-stalker', count: 2, spawnZoneId: 'zone-1' }],
  boss: {
    archetypeId: 'ember-widow',
    arenaId: 'arena-1',
    selectedAbilityIds: ['ember-widow.nova', 'ember-widow.crush', 'ember-widow.miasma'],
    damageOverrides: {
      'ember-widow.nova': 'fire',
      'ember-widow.crush': 'physical',
      'ember-widow.miasma': 'nature',
    },
  },
  rewardTier: 'standard',
};

/** Third published map: a cold reliquary that rewards fire/cold counter-building. */
export const FROST_RELIQUARY: DungeonDefinitionV1 = {
  schemaVersion: 1,
  id: 'frost-reliquary',
  revision: 1,
  title: 'Frost Reliquary',
  authorId: 'user_003',
  templateId: 'crypt-small-v1',
  environment: { seed: 808, themeId: 'crypt' },
  placements: [
    { id: 'p-pillar-nw', prefabId: 'crypt-pillar-01', position: [-14, 0, -6], rotationY: 0 },
    { id: 'p-pillar-sw', prefabId: 'crypt-pillar-01', position: [-14, 0, 6], rotationY: 0 },
    { id: 'p-pillar-c1', prefabId: 'crypt-pillar-01', position: [0, 0, -7], rotationY: 0 },
    { id: 'p-pillar-c2', prefabId: 'crypt-pillar-01', position: [0, 0, 7], rotationY: 0 },
    { id: 'p-barricade', prefabId: 'stone-barricade', position: [3, 0, -4], rotationY: 0 },
    { id: 'p-brazier-1', prefabId: 'crypt-brazier', position: [-5, 0, 5], rotationY: 0 },
    { id: 'p-brazier-2', prefabId: 'crypt-brazier', position: [11, 0, -5], rotationY: 0 },
    { id: 'p-rubble-1', prefabId: 'crypt-rubble', position: [7, 0, 7], rotationY: 0 },
  ],
  spawn: { position: [-18, 0, 0] },
  exit: { position: [20, 0, 0] },
  encounters: [
    { id: 'wave-1', mobId: 'ash-stalker', count: 3, spawnZoneId: 'zone-1' },
    {
      id: 'wave-2',
      mobId: 'crypt-channeler',
      count: 3,
      spawnZoneId: 'zone-2',
      healthMultiplier: 1.1,
    },
  ],
  boss: {
    archetypeId: 'frost-warden',
    arenaId: 'arena-1',
    selectedAbilityIds: [
      'frost-warden.arc_slam',
      'frost-warden.beam_sweep',
      'frost-warden.aimed_volley',
    ],
    damageOverrides: {
      'frost-warden.arc_slam': 'cold',
      'frost-warden.beam_sweep': 'lightning',
      'frost-warden.aimed_volley': 'cold',
    },
    healthMultiplier: 1.1,
  },
  rewardTier: 'standard',
  combat: {
    schemaVersion: 1,
    combatRulesetVersion: 'combat-0.1',
    boss: {
      archetypeId: 'frost-warden',
      arenaId: 'arena-1',
      selectedAbilityIds: [
        'frost-warden.arc_slam',
        'frost-warden.beam_sweep',
        'frost-warden.aimed_volley',
      ],
      damageOverrides: {
        'frost-warden.arc_slam': 'cold',
        'frost-warden.beam_sweep': 'lightning',
        'frost-warden.aimed_volley': 'cold',
      },
      healthMultiplier: 1.1,
    },
    enemyOverrides: {
      'ash-stalker': { healthMultiplier: 1.1, speedMultiplier: 1.05 },
      'crypt-channeler': { damageMultiplier: 1.1 },
    },
    mapRules: [
      {
        ruleId: 'mob_elemental_affinity',
        version: 1,
        parameters: { fireDelta: -10, coldDelta: 20 },
      },
      { ruleId: 'boss_phase_modifier', version: 1, parameters: { hastePct: 15 } },
    ],
    rewardProposalId: 'reward.standard.crypt-banner',
  },
};

/** Fourth published map: close-quarters ember brawl with a periodic pulse. */
export const EMBER_VAULT: DungeonDefinitionV1 = {
  schemaVersion: 1,
  id: 'ember-vault',
  revision: 1,
  title: 'Ember Vault',
  authorId: 'user_001',
  templateId: 'crypt-small-v1',
  environment: { seed: 222, themeId: 'crypt' },
  placements: [
    { id: 'p-pillar-e1', prefabId: 'crypt-pillar-01', position: [4, 0, -7], rotationY: 0 },
    { id: 'p-pillar-e2', prefabId: 'crypt-pillar-01', position: [4, 0, 7], rotationY: 0 },
    { id: 'p-cracked', prefabId: 'crypt-pillar-cracked', position: [-2, 0, 4], rotationY: 0 },
    { id: 'p-barricade', prefabId: 'stone-barricade', position: [6, 0, 0], rotationY: 0 },
    { id: 'p-brazier-1', prefabId: 'crypt-brazier', position: [11, 0, 4], rotationY: 0 },
    { id: 'p-brazier-2', prefabId: 'crypt-brazier', position: [-5, 0, -4], rotationY: 0 },
    { id: 'p-rubble-1', prefabId: 'crypt-rubble', position: [-9, 0, -7], rotationY: 0 },
  ],
  spawn: { position: [-18, 0, 0] },
  exit: { position: [20, 0, 0] },
  encounters: [
    { id: 'wave-1', mobId: 'crypt-channeler', count: 4, spawnZoneId: 'zone-1' },
    { id: 'wave-2', mobId: 'ash-stalker', count: 4, spawnZoneId: 'zone-2', damageMultiplier: 1.1 },
  ],
  boss: {
    archetypeId: 'ember-widow',
    arenaId: 'arena-1',
    selectedAbilityIds: ['ember-widow.arc_slam', 'ember-widow.aimed_volley', 'ember-widow.crush'],
    damageOverrides: {
      'ember-widow.arc_slam': 'fire',
      'ember-widow.aimed_volley': 'fire',
      'ember-widow.crush': 'physical',
    },
  },
  rewardTier: 'greater',
  combat: {
    schemaVersion: 1,
    combatRulesetVersion: 'combat-0.1',
    boss: {
      archetypeId: 'ember-widow',
      arenaId: 'arena-1',
      selectedAbilityIds: ['ember-widow.arc_slam', 'ember-widow.aimed_volley', 'ember-widow.crush'],
      damageOverrides: {
        'ember-widow.arc_slam': 'fire',
        'ember-widow.aimed_volley': 'fire',
        'ember-widow.crush': 'physical',
      },
    },
    enemyOverrides: {
      'crypt-channeler': { healthMultiplier: 1.2, damageMultiplier: 1.1 },
      'ash-stalker': { damageMultiplier: 1.1, speedMultiplier: 1.05 },
    },
    mapRules: [
      {
        ruleId: 'hazard_periodic_pulse',
        version: 1,
        parameters: {
          periodTicks: 360,
          durationTicks: 50,
          radius: 2,
          damage: 5,
          centerX: 2,
          centerZ: 5,
        },
      },
      {
        ruleId: 'on_kill_zone',
        version: 1,
        parameters: {
          radius: 1.5,
          damage: 4,
          durationTicks: 45,
          maxSpawnsPerEncounter: 2,
          minIntervalTicks: 90,
        },
      },
    ],
    rewardProposalId: 'reward.greater.voidsigil',
  },
};

export const CRYPT_OF_ASHES_COURTYARD: DungeonDefinitionV1 = {
  ...CRYPT_OF_ASHES,
  revision: 2,
  templateId: ASH_COURTYARD_TEMPLATE.id,
  placements: ASH_COURTYARD_PLACEMENTS,
  spawn: { position: [-18, 0, 0] },
  exit: { position: [27, 0, 0] },
  encounters: [
    { id: 'court-watch', mobId: 'ash-stalker', count: 2, spawnZoneId: 'court-watch' },
    { id: 'forecourt', mobId: 'crypt-channeler', count: 2, spawnZoneId: 'forecourt' },
    { id: 'ossuary', mobId: 'ash-stalker', count: 2, spawnZoneId: 'ossuary' },
  ],
  combat: {
    ...CRYPT_OF_ASHES.combat!,
    mapRules: CRYPT_OF_ASHES.combat!.mapRules.filter(
      (rule) => rule.ruleId !== 'hazard_periodic_pulse',
    ),
  },
};

const eclipseBoss: DungeonDefinitionV1['boss'] = {
  archetypeId: 'eclipse-lord',
  arenaId: 'arena-1',
  selectedAbilityIds: [
    'eclipse-lord.arc_slam',
    'eclipse-lord.radial_shards',
    'eclipse-lord.beam_sweep',
  ],
  damageOverrides: {
    'eclipse-lord.arc_slam': 'physical',
    'eclipse-lord.radial_shards': 'abyss',
    'eclipse-lord.beam_sweep': 'lightning',
  },
};

export const ECLIPSE_COURT: DungeonDefinitionV1 = {
  ...CRYPT_OF_ASHES_COURTYARD,
  id: 'eclipse-court',
  title: 'Двор затмения',
  revision: 1,
  encounters: [
    { id: 'court-watch', mobId: 'grove-guardian', count: 2, spawnZoneId: 'court-watch' },
    { id: 'forecourt', mobId: 'crypt-channeler', count: 2, spawnZoneId: 'forecourt' },
    { id: 'ossuary', mobId: 'ash-stalker', count: 2, spawnZoneId: 'ossuary' },
  ],
  boss: eclipseBoss,
  combat: {
    ...CRYPT_OF_ASHES_COURTYARD.combat!,
    combatRulesetVersion: 'combat-0.2',
    boss: eclipseBoss,
  },
};

const griefBoss: DungeonDefinitionV1['boss'] = {
  archetypeId: 'grief-king',
  arenaId: 'arena-1',
  selectedAbilityIds: ['grief-king.aimed_volley', 'grief-king.crush', 'grief-king.nova'],
  damageOverrides: {
    'grief-king.aimed_volley': 'abyss',
    'grief-king.crush': 'blood',
    'grief-king.nova': 'abyss',
  },
};

export const ROYAL_TOMB: DungeonDefinitionV1 = {
  ...HOLLOW_VESTIBULE,
  id: 'royal-tomb',
  title: 'Усыпальница короля',
  placements: HOLLOW_VESTIBULE.placements.filter(
    (p) => p.id !== 'p-barricade' && p.id !== 'p-cracked',
  ),
  environment: { seed: 7331, themeId: 'crypt' },
  encounters: [
    { id: 'vigil', mobId: 'crypt-channeler', count: 2, spawnZoneId: 'zone-1' },
    { id: 'pallbearers', mobId: 'ash-stalker', count: 3, spawnZoneId: 'zone-2' },
  ],
  boss: griefBoss,
  combat: { ...HOLLOW_VESTIBULE.combat!, combatRulesetVersion: 'combat-0.2', boss: griefBoss },
};

export const SEED_DUNGEONS: readonly DungeonDefinitionV1[] = [
  CRYPT_OF_ASHES,
  HOLLOW_VESTIBULE,
  FROST_RELIQUARY,
  EMBER_VAULT,
  ...CAMPAIGN_DUNGEONS,
  ECLIPSE_COURT,
  ROYAL_TOMB,
];

// Original seed definitions remain available for pinned runs and the historical baseline.
// Only the listed encounters change. Counts here are for the opening batch.
const waveChanges: Record<
  string,
  Record<string, Pick<DungeonDefinitionV1['encounters'][number], 'count' | 'reinforcements'>>
> = {
  'hollow-vestibule': {
    'wave-2': { count: 1, reinforcements: [{ mobId: 'ash-stalker', count: 2, delayTicks: 90 }] },
  },
  'frost-reliquary': {
    'wave-2': { count: 2, reinforcements: [{ mobId: 'grove-guardian', count: 1, delayTicks: 0 }] },
  },
  'ember-vault': {
    'wave-1': {
      count: 2,
      reinforcements: [{ mobId: 'crypt-channeler', count: 2, delayTicks: 45 }],
    },
  },
  'rime-causeway': {
    ambush: { count: 1, reinforcements: [{ mobId: 'rime-sentry', count: 1, delayTicks: 60 }] },
  },
  'cinder-foundry': {
    'slag-swarm': { count: 2 },
    casters: { count: 2, reinforcements: [{ mobId: 'cinder-spider', count: 1, delayTicks: 45 }] },
  },
  'drowned-cloister': {
    'garden-guards': {
      count: 1,
      reinforcements: [{ mobId: 'crypt-channeler', count: 1, delayTicks: 90 }],
    },
  },
};

export const WAVE_REVISIONS: readonly DungeonDefinitionV1[] = SEED_DUNGEONS.flatMap((map) => {
  const changes = waveChanges[map.id];
  if (!changes) return [];
  return [
    {
      ...map,
      revision: map.revision + 1,
      encounters: map.encounters.map((group) => ({ ...group, ...changes[group.id] })),
    },
  ];
});
