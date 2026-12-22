import type {
  DungeonDefinitionV1,
  FixedWallDefinition,
  TemplateDefinitionV1,
} from '@arpg/game-domain';

import { TERRACES } from './terraces';

function wall(
  id: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  height = 2.6,
): FixedWallDefinition {
  return {
    id,
    prefabId: 'crypt-wall-01',
    x,
    z,
    width,
    depth,
    height,
    blocksNav: true,
    blocksLineOfSight: true,
  };
}

function levelTemplate(
  id: string,
  title: string,
  themeId: string,
  spawnZones: TemplateDefinitionV1['spawnZones'],
  interior: readonly FixedWallDefinition[],
): TemplateDefinitionV1 {
  return {
    schemaVersion: 1,
    id,
    title,
    themeId,
    bounds: { minX: -26, minZ: -14, maxX: 26, maxZ: 14 },
    floorY: 0,
    startPoint: { x: -22, z: 0 },
    exitPoint: { x: 24, z: 0 },
    spawnZones,
    arenas: [{ id: 'arena-1', x: 19, z: 0, radius: 5.2 }],
    arenaGates: [{ arenaId: 'arena-1', x: 12.6, z: 0, width: 0.8, depth: 6, height: 3 }],
    fixedWalls: [
      wall('boundary-north', 0, -14.4, 52, 0.8, 1.8),
      wall('boundary-south', 0, 14.4, 52, 0.8, 2.2),
      wall('boundary-west', -26.4, 0, 0.8, 29, 1.8),
      wall('boundary-east', 26.4, 0, 0.8, 29),
      wall('arena-front-north', 12.6, -8.5, 0.8, 11),
      wall('arena-front-south', 12.6, 8.5, 0.8, 11),
      ...interior,
    ],
    allowedPrefabIds: ['crypt-pillar-01', 'crypt-brazier', 'crypt-rubble', 'stone-barricade'],
    maxPlacements: 32,
    maxEncounters: 5,
    maxMobs: 16,
    maxAliveMobs: 12,
    perimeterWalls: true,
  };
}

const causeway = levelTemplate(
  'rime-causeway-v1',
  'Мост инея',
  'glacier',
  [
    { id: 'bridge-watch', x: -12, z: -6, radius: 2.6 },
    { id: 'ambush', x: 3, z: -1, radius: 3.2 },
  ],
  [
    wall('bridge-parapet', -14, 3.4, 13, 1.05, 0.95),
    wall('lower-ice-wall', -6, 7.8, 1.25, 12.4, 3.1),
    wall('upper-ice-wall', 2, -10.2, 1.5, 7.6, 3),
    wall('feature-ice-0', -15, -3.2, 1.8, 1.7),
    wall('feature-ice-1', 4.5, 5.9, 1.6, 1.8, 1.8),
    wall('feature-ice-2', 22, -7, 1.9, 2.1, 1.8),
  ],
);

const foundry = levelTemplate(
  'cinder-foundry-v1',
  'Угольная литейная',
  'furnace',
  [
    { id: 'slag-store', x: -11, z: 4.3, radius: 3.1 },
    { id: 'casting-floor', x: 5, z: 0, radius: 3.3 },
  ],
  [
    wall('feature-furnace-0', -14, -3.9, 2.8, 2.4),
    wall('feature-furnace-1', -3.8, 3.6, 2.1, 2.3, 1.8),
    wall('feature-furnace-2', 7.5, -5.8, 2.4, 2.5, 1.8),
    wall('slag-channel', -8.3, -9.1, 9.5, 1.05, 1.15),
    wall('casting-trough', 4, 8.5, 8, 1.4, 1.25),
  ],
);

const cloister = levelTemplate(
  'drowned-cloister-v1',
  'Затопленный клуатр',
  'grove',
  [
    { id: 'broken-aisle', x: -10, z: 5.6, radius: 3.2 },
    { id: 'burial-garden', x: 4.4, z: -5.3, radius: 3.4 },
    { id: 'nave', x: 8.2, z: 3.8, radius: 2.7 },
  ],
  [
    wall('split-nave', -13, -3.6, 11, 1.25, 2.5),
    wall('garden-screen', -0.5, 7.5, 1.35, 7.8, 1.85),
    wall('feature-shrine-0', -15.6, 2.6, 2.4, 2.1),
    wall('feature-shrine-1', 1.4, -7.5, 1.75, 1.75, 1.8),
    wall('feature-shrine-2', 21.8, 6.1, 1.8, 1.8, 1.8),
  ],
);

export const CAMPAIGN_TEMPLATES = [
  causeway,
  foundry,
  cloister,
  ...TERRACES.map((level) => level.template),
] as const;

function campaignDungeon(
  template: TemplateDefinitionV1,
  data: Pick<DungeonDefinitionV1, 'id' | 'boss' | 'encounters' | 'rewardTier'>,
  seed: number,
  placements: DungeonDefinitionV1['placements'],
  mapRules: NonNullable<DungeonDefinitionV1['combat']>['mapRules'],
  rewardProposalId: string,
): DungeonDefinitionV1 {
  return {
    ...data,
    schemaVersion: 1,
    revision: 1,
    title: template.title,
    authorId: 'user_001',
    templateId: template.id,
    environment: { seed, themeId: template.themeId },
    spawn: { position: [template.startPoint.x, template.floorY, template.startPoint.z] },
    exit: { position: [template.exitPoint.x, template.floorY, template.exitPoint.z] },
    placements,
    combat: {
      schemaVersion: 1,
      combatRulesetVersion: 'combat-0.1',
      boss: data.boss,
      enemyOverrides: {},
      mapRules,
      rewardProposalId,
    },
  };
}

export const CAMPAIGN_DUNGEONS = [
  campaignDungeon(
    causeway,
    {
      id: 'rime-causeway',
      rewardTier: 'standard',
      encounters: [
        { id: 'watch', mobId: 'rime-sentry', count: 2, spawnZoneId: 'bridge-watch' },
        { id: 'ambush', mobId: 'ash-stalker', count: 2, spawnZoneId: 'ambush' },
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
        healthMultiplier: 0.9,
      },
    },
    911,
    [
      { id: 'entry-lamp', prefabId: 'crypt-brazier', position: [-22, 0, 2.6], rotationY: 0 },
      { id: 'bridge-cover', prefabId: 'stone-barricade', position: [-16, 0, -6.4], rotationY: 90 },
      { id: 'gate-lamp', prefabId: 'crypt-brazier', position: [10.5, 0, -3.8], rotationY: 0 },
    ],
    [{ ruleId: 'breakable_cover', version: 1, parameters: {} }],
    'reward.standard.crypt-banner',
  ),
  campaignDungeon(
    foundry,
    {
      id: 'cinder-foundry',
      rewardTier: 'standard',
      encounters: [
        { id: 'slag-swarm', mobId: 'cinder-spider', count: 3, spawnZoneId: 'slag-store' },
        { id: 'casters', mobId: 'crypt-channeler', count: 2, spawnZoneId: 'casting-floor' },
      ],
      boss: {
        archetypeId: 'ember-widow',
        arenaId: 'arena-1',
        selectedAbilityIds: [
          'ember-widow.arc_slam',
          'ember-widow.aimed_volley',
          'ember-widow.crush',
        ],
        damageOverrides: {
          'ember-widow.arc_slam': 'fire',
          'ember-widow.aimed_volley': 'fire',
          'ember-widow.crush': 'physical',
        },
      },
    },
    327,
    [
      { id: 'entry-lamp', prefabId: 'crypt-brazier', position: [-21, 0, 2.7], rotationY: 0 },
      { id: 'slumped-stone', prefabId: 'crypt-rubble', position: [-16, 0, -6], rotationY: 0 },
      { id: 'gate-lamp', prefabId: 'crypt-brazier', position: [10.3, 0, 3.9], rotationY: 0 },
    ],
    [
      {
        ruleId: 'hazard_periodic_pulse',
        version: 1,
        parameters: {
          periodTicks: 330,
          durationTicks: 60,
          radius: 2.6,
          damage: 6,
          centerX: 5,
          centerZ: 0,
        },
      },
    ],
    'reward.standard.ashen-wisp',
  ),
  campaignDungeon(
    cloister,
    {
      id: 'drowned-cloister',
      rewardTier: 'greater',
      encounters: [
        { id: 'bell-guards', mobId: 'grove-guardian', count: 2, spawnZoneId: 'broken-aisle' },
        { id: 'garden-guards', mobId: 'grove-guardian', count: 2, spawnZoneId: 'burial-garden' },
        { id: 'nave-casters', mobId: 'crypt-channeler', count: 2, spawnZoneId: 'nave' },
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
    },
    642,
    [
      { id: 'entry-lamp', prefabId: 'crypt-brazier', position: [-22, 0, 2.9], rotationY: 0 },
      { id: 'fallen-arch', prefabId: 'crypt-rubble', position: [-8, 0, -7], rotationY: 0 },
      { id: 'gate-lamp', prefabId: 'crypt-brazier', position: [10.3, 0, -3.7], rotationY: 0 },
    ],
    [
      { ruleId: 'limited_healing', version: 1, parameters: { maxCharges: 1 } },
      {
        ruleId: 'on_kill_zone',
        version: 1,
        parameters: {
          radius: 1.8,
          damage: 5,
          durationTicks: 60,
          maxSpawnsPerEncounter: 2,
          minIntervalTicks: 60,
        },
      },
    ],
    'reward.greater.voidsigil',
  ),
  ...TERRACES.map(({ template, encounters, plan }) =>
    campaignDungeon(
      template,
      {
        id: plan.id,
        rewardTier: 'standard',
        encounters,
        boss: {
          archetypeId: 'bone-tyrant',
          arenaId: 'arena-1',
          selectedAbilityIds: ['bone-tyrant.arc_slam', 'bone-tyrant.miasma', 'bone-tyrant.rupture'],
          damageOverrides: {
            'bone-tyrant.arc_slam': 'physical',
            'bone-tyrant.miasma': 'nature',
            'bone-tyrant.rupture': 'blood',
          },
          healthMultiplier: 0.9,
          damageMultiplier: 0.8,
          speedMultiplier: 0.95,
        },
      },
      plan.seed,
      [],
      [],
      'reward.standard.crypt-banner',
    ),
  ),
] as const;

export const TERRACE_REVISIONS: readonly DungeonDefinitionV1[] = TERRACES.flatMap(({ plan }) => {
  if (!plan.revisedGroups) return [];
  const original = CAMPAIGN_DUNGEONS.find((d) => d.id === plan.id)!;
  return [
    {
      ...original,
      revision: original.revision + 1,
      encounters: original.encounters.map(
        (group) => plan.revisedGroups?.find((g) => g.id === group.id) ?? group,
      ),
    },
  ];
});
