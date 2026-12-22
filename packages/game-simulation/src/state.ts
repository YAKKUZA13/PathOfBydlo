import type { HitAttempt } from './combat';
import {
  ATTEMPTS_PER_RUN,
  BASIC_RESOURCE_GAIN,
  BOSS_RADIUS,
  BOSS_STAGGER_DEFAULTS,
  DODGE_RULES,
  HEAL_CHARGES,
  MAX_ALIVE_MOBS,
  MAX_ALIVE_PROJECTILES,
  MAX_ALIVE_ZONES,
  NavGrid,
  PLAYER_RADIUS,
  Rng,
  seedFromParts,
  WALK_SPEED,
  type ActionInstance,
  type ActiveDefenseRules,
  type AimTarget,
  type BossAbilityEntryV1,
  type CombatEvent,
  type CompiledDungeon,
  type ContentCatalog,
  type CooldownEntry,
  type DamageComponent,
  type DamageType,
  type DefeatSource,
  type EntityId,
  type EntityKind,
  type Faction,
  type LocomotionState,
  type Obstacle,
  type ResolvedBuild,
  type SkillDefinitionV1,
  type StatusInstance,
  type Tick,
  type Vec2,
  type TelemetryCounters,
  type RunOutcome,
} from '@arpg/game-domain';
import { buildRuntimeObstacles } from './world';

export interface SimulationSetup {
  readonly runId: string;
  readonly seed: number;
  readonly catalog: ContentCatalog;
  readonly dungeon: CompiledDungeon;
  readonly build: ResolvedBuild;
  readonly rulesetVersion: string;
  /** Trusted host limit for recorded long-running sessions. */
  readonly commandTickLimit?: Tick;
  /** Offline timing comparisons only. Never read from a player command. */
  readonly skillBufferTicks?: 6 | 9 | 12;
  /** Offline timing trials only. Never accepted from input commands. */
  readonly volleyGapTicks?: number;
  /** Offline comparison of wisp target selection. */
  readonly wispTargeting?: 'nearest' | 'marked';
  /** Local training scenario. Never populated by the run server. */
  readonly finishAfterEncounters?: boolean;
}

export interface ActiveActionState {
  readonly shardExit?: Vec2;
  readonly counter?: boolean;
  instanceId: string;
  skill: SkillDefinitionV1;
  skillId: string;
  startTick: Tick;
  activeStartTick: Tick;
  activeEndTick: Tick;
  endTick: Tick;
  aimPoint: Vec2;
  direction: Vec2;
  committedMana: number;
  committedSecondary: number;
  cooldownTicksOverride: number | null;
  costPolicy: 'onStart' | 'atActive' | 'perTick';
  activated: boolean;
  effectsApplied: boolean;
  grantsApplied: Set<string>;
  hitSequence: number;
  comboTargets: Set<string>;
  telegraphEmitted: boolean;
  telegraphEnded: boolean;
  cancelled: boolean;
}

export interface DodgeState {
  startTick: Tick;
  direction: Vec2;
  startX: number;
  startZ: number;
  avoidStartTick: Tick;
  avoidEndTick: Tick;
  endTick: Tick;
  blocked: boolean;
  distanceTravelled: number;
}

export interface KnockbackState {
  dir: Vec2;
  remainingTicks: Tick;
  perTick: number;
}

export type AiIntent =
  | { kind: 'idle' }
  | { kind: 'move'; dir: Vec2; targetX: number; targetZ: number }
  | { kind: 'attack'; abilityId: string; skillId: string }
  | { kind: 'dodge'; dir: Vec2 };

export interface MobAiState {
  post?: { home: Vec2; center: Vec2; radius: number; retreatSince?: Tick; waitingSince?: Tick };
  profileId: string;
  decisionIntervalTicks: Tick;
  nextDecisionTick: Tick;
  intent: AiIntent;
  attackTargetId: EntityId | null;
  lastAttackTick: Tick;
  flankUntilTick: Tick;
  strafeSign: 1 | -1;
  lastDamageTick: Tick;
  lastDamageSource?: string;
  reactionUntil: Tick;
}

export interface BossState {
  abilityCooldowns: Map<string, Tick>;
  sequence: string[];
  shown: Set<string>;
  finishing: boolean;
  shardSide?: 1 | -1;
  widowSide?: 1 | -1;
  lastAbilityId: string | null;
  nextDecisionTick: Tick;
  phase: 1 | 2 | 3;
  phaseChangedAtTick: Tick;
  staggerCurrent: number;
  staggerThreshold: number;
  shieldBreakTick?: Tick;
  staggerUntilTick: Tick;
  staggerImmunityUntilTick: Tick;
  staggerCount: number;
  hitReactionUntil: Tick;
}

export interface ProjectileState {
  ownerId: EntityId;
  actionInstanceId: string;
  skillId: string;
  direction: Vec2;
  speed: number;
  radius: number;
  remainingTicks: Tick;
  damage: DamageComponent[];
  avoidance:
    | 'dodgeableStrike'
    | 'dodgeableProjectile'
    | 'groundHazard'
    | 'persistentArea'
    | 'undodgeable';
  blockable: boolean;
  parryable: boolean;
  staggerPower: number;
  knockbackDistance: number;
  hitSequence: number;
  hits: Set<EntityId>;
  maxTargets: number;
  pierce: boolean;
  stopOnWall: boolean;
}

export interface ZoneState {
  ownerId: EntityId;
  actionInstanceId: string;
  skillId: string;
  radius: number;
  remainingTicks: Tick;
  intervalTicks: Tick;
  nextPulseTick: Tick;
  damage: DamageComponent[];
  avoidance: 'groundHazard' | 'persistentArea' | 'undodgeable';
  maxTargets: number;
  maxHitsPerTarget: number;
  hitsPerTarget: Map<EntityId, number>;
  pulseIndex: number;
  danger: boolean;
  hitSequenceBase: number;
}

export interface SummonState {
  ownerId: EntityId;
  summonId: string;
  remainingTicks: Tick;
  attackReadyAtTick: Tick;
  targetId: EntityId | null;
  skillId: string;
}

export interface DestructibleState {
  maxHp: number;
  hp: number;
  broken: boolean;
  debrisPresetId: string;
  navOccupancyPolicy: 'solid' | 'passableWhenBroken';
  obstacleId: string;
  placementId: string;
}

export interface EntityState {
  form?: { kind: 'bear' | 'wolf'; untilTick: Tick };
  id: EntityId;
  kind: EntityKind;
  faction: Faction;
  archetypeId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  facing: Vec2;
  radius: number;
  maxHp: number;
  hp: number;
  maxMana: number;
  mana: number;
  maxSecondary: number;
  secondary: number;
  armor: number;
  energyShield: number;
  energyShieldMax: number;
  critChance: number;
  critMultiplier: number;
  resistances: Record<DamageType, number>;
  locomotion: LocomotionState;
  moveIntent: Vec2;
  sprint: boolean;
  guard: boolean;
  aim: AimTarget;
  action: ActiveActionState | null;
  actionSeq: number;
  cooldowns: Map<string, Tick>;
  statuses: StatusInstance[];
  statusImmunities?: Map<string, Tick>;
  lastDamageTick: Tick;
  lastDamageSource?: string;
  dodge: DodgeState | null;
  knockback: KnockbackState | null;
  hitReactionUntil: Tick;
  dead: boolean;
  removed: boolean;
  spawnTick: Tick;
  encounterId: string | null;
  classId: string | null;
  skillIds: readonly string[];
  basicSkillId: string | null;
  healCharges: number;
  canGuard: boolean;
  canParry: boolean;
  parryActiveUntilTick: Tick;
  parryRecoveryUntilTick: Tick;
  parryReadyAtTick: Tick;
  parryCounterUntilTick: Tick;
  immuneUntilTick: Tick;
  ai: MobAiState | null;
  boss: BossState | null;
  projectile: ProjectileState | null;
  zone: ZoneState | null;
  summon: SummonState | null;
  destructible: DestructibleState | null;
}

export interface ActionRecord {
  awaitingContact?: true;
  projectileContacts?: { limit: number; counts: Map<string, number> };
  instanceId: string;
  sourceId: EntityId;
  skillId: string;
  damageMultiplier: number;
  grantsApplied: Set<string>;
  comboTargets: Set<string>;
  sourceSnapshot?: EntityState;
  increasedPct?: number;
}

export interface EncounterRuntime {
  encounterId: string;
  mobId: string;
  status: 'pending' | 'active' | 'cleared';
  zoneId: string;
  zoneX: number;
  zoneZ: number;
  zoneRadius: number;
  total: number;
  alive: number;
  toSpawn: number;
  batchStartTick?: Tick;
  killed: number;
  clearedAtTick: Tick | null;
}

export interface RuleRuntime {
  hazardZoneId: EntityId | null;
  hazardNextTick: Tick;
  onKillSpawns: Record<string, number>;
  onKillLastTick: Tick;
  bossHastePct: number;
  healingCap: number | null;
  fireResistDelta: number;
  coldResistDelta: number;
}

export interface QueuedCommand {
  readonly command: import('@arpg/game-domain').CombatCommand;
  readonly sequence: number;
}

export interface Telemetry {
  secondaryOverflow: number;
  timeToKillMobTicks: number[];
  timeToKillBossTicks: number | null;
  bossPhaseDurationTicks: Record<string, number>;
  damageTakenBySource: Record<string, number>;
  deathReason: string | null;

  durationTicks: number;
  hitAttempts: number;
  hits: number;
  misses: number;
  dodgeAvoids: number;
  dodgeFailed: number;
  parrySuccess: number;
  guardBlockedDamage: number;
  basicUsage: number;
  skillUsage: Record<string, number>;
  skillCancelledByDodge: number;
  manaStarvationTicks: number;
  comboTriggerRate: number;
  comboDamageContribution: number;
  bossStaggerCount: number;
  damageTakenByType: Record<DamageType, number>;
  attemptsUsed: number;
  projectilesAlivePeak: number;
  hitChecks: number;
  kills: number;
}

export interface SimWorld {
  // Presentation metadata only. Never used for combat decisions or checksums.
  playerDotOrigins?: Map<string, DefeatSource>;
  defeatSource?: DefeatSource;
  profile: { aiDecisionMs: number; navUpdateMs: number };
  setup: SimulationSetup;
  catalog: ContentCatalog;
  dungeon: CompiledDungeon;
  tick: Tick;
  rng: Rng;
  playerId: EntityId;
  hazardSourceId: EntityId;
  entities: Map<EntityId, EntityState>;
  order: EntityId[];
  obstacles: Obstacle[];
  nav: NavGrid;
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  events: CombatEvent[];
  eventSeq: number;
  encounterRuntimes: Map<string, EncounterRuntime>;
  activeEncounterId: string | null;
  lastVolleyTick?: Tick;
  bossSpawned: boolean;
  bossEntityId: EntityId | null;
  bossEncounterActive: boolean;
  gateObstacle: Obstacle | null;
  attemptsRemaining: number;
  outcome: RunOutcome | null;
  checkpointX: number;
  checkpointZ: number;
  ruleRuntime: RuleRuntime;
  telemetry: Telemetry;
  actionCounter: number;
  entityCounter: number;
  hitLog: Set<string>;
  comboCooldowns: Map<string, Tick>;
  actionRecords: Map<string, ActionRecord>;
  commands: QueuedCommand[];
  pendingSkill?: Extract<QueuedCommand['command'], { kind: 'action-start' }>;
  commandSequence: number;
  resolvedCommandsThroughTick: Tick;
  pendingDeaths: Set<EntityId>;
  pendingHits: HitAttempt[];
  collectingHits: boolean;
  runBonuses: string[];
  disposed: boolean;
  telegraphsActive: Map<string, { sourceId: EntityId; endTick: Tick }>;
  arena: { x: number; z: number; radius: number };
  gateSpec: { x: number; z: number; width: number; depth: number; height: number } | null;
}

export function emptyTelemetry(): Telemetry {
  const damageTakenByType: Record<DamageType, number> = {
    physical: 0,
    fire: 0,
    cold: 0,
    lightning: 0,
    chaos: 0,
    blood: 0,
    abyss: 0,
    nature: 0,
  };
  return {
    secondaryOverflow: 0,
    timeToKillMobTicks: [],
    timeToKillBossTicks: null,
    bossPhaseDurationTicks: {},
    damageTakenBySource: {},
    deathReason: null,
    durationTicks: 0,
    hitAttempts: 0,
    hits: 0,
    misses: 0,
    dodgeAvoids: 0,
    dodgeFailed: 0,
    parrySuccess: 0,
    guardBlockedDamage: 0,
    basicUsage: 0,
    skillUsage: {},
    skillCancelledByDodge: 0,
    manaStarvationTicks: 0,
    comboTriggerRate: 0,
    comboDamageContribution: 0,
    bossStaggerCount: 0,
    damageTakenByType,
    attemptsUsed: 0,
    projectilesAlivePeak: 0,
    hitChecks: 0,
    kills: 0,
  };
}

export function activeDefenseOf(): ActiveDefenseRules {
  return {
    guardAngleDeg: 130,
    guardReduction: 0.65,
    guardMoveMultiplier: 0.5,
    parryActiveTicks: 7,
    parryRecoveryTicks: 12,
    parryLockoutTicks: 18,
  };
}

export function createWorld(setup: SimulationSetup): SimWorld {
  const dungeon = setup.dungeon;
  const template = setup.catalog.templates[dungeon.templateId];
  const arena = dungeon.arenas.find((a) => a.id === dungeon.boss.arenaId) ?? {
    id: 'arena-1',
    x: 0,
    z: 0,
    radius: 6,
  };
  const gateSpec = template?.arenaGates.find((g) => g.arenaId === arena.id) ?? null;
  const obstacles = buildRuntimeObstacles(dungeon, setup.catalog);
  const navStarted = performance.now();
  const nav = NavGrid.build(dungeon.bounds, 0.5, obstacles, PLAYER_RADIUS);
  const seed = seedFromParts(setup.seed, dungeon.dungeonRevisionHash, setup.build.hash);
  const world: SimWorld = {
    profile: { aiDecisionMs: 0, navUpdateMs: performance.now() - navStarted },
    setup,
    catalog: setup.catalog,
    dungeon,
    tick: 0,
    rng: new Rng(seed),
    playerId: 'player',
    hazardSourceId: 'hazard_source',
    entities: new Map(),
    order: [],
    obstacles,
    nav,
    bounds: { ...dungeon.bounds },
    events: [],
    eventSeq: 0,
    encounterRuntimes: new Map(),
    activeEncounterId: null,
    bossSpawned: false,
    bossEntityId: null,
    bossEncounterActive: false,
    gateObstacle: null,
    attemptsRemaining: dungeon.attemptsPerRun,
    outcome: null,
    checkpointX: dungeon.spawn.x,
    checkpointZ: dungeon.spawn.z,
    ruleRuntime: {
      hazardZoneId: null,
      hazardNextTick: 0,
      onKillSpawns: {},
      onKillLastTick: -9999,
      bossHastePct: 0,
      healingCap: null,
      fireResistDelta: 0,
      coldResistDelta: 0,
    },
    telemetry: emptyTelemetry(),
    actionCounter: 0,
    entityCounter: 0,
    hitLog: new Set(),
    comboCooldowns: new Map(),
    actionRecords: new Map(),
    commands: [],
    commandSequence: 0,
    resolvedCommandsThroughTick: -1,
    pendingDeaths: new Set(),
    pendingHits: [],
    collectingHits: false,
    runBonuses: [],
    disposed: false,
    telegraphsActive: new Map(),
    arena: { x: arena.x, z: arena.z, radius: arena.radius },
    gateSpec,
  };

  for (const encounter of dungeon.encounters) {
    world.encounterRuntimes.set(encounter.encounterId, {
      encounterId: encounter.encounterId,
      mobId: encounter.mobId,
      status: 'pending',
      zoneId: encounter.spawnZoneId,
      zoneX: encounter.spawnZone.x,
      zoneZ: encounter.spawnZone.z,
      zoneRadius: encounter.spawnZone.radius,
      total: encounter.count,
      alive: 0,
      toSpawn: encounter.count,
      killed: 0,
      clearedAtTick: null,
    });
  }

  applyStaticRules(world);
  spawnPlayerEntity(world);
  spawnHazardSource(world);
  spawnDestructibles(world);
  return world;
}

function applyStaticRules(world: SimWorld): void {
  for (const rule of world.dungeon.mapRules) {
    if (rule.ruleId === 'limited_healing') {
      world.ruleRuntime.healingCap = rule.parameters.maxCharges ?? null;
    } else if (rule.ruleId === 'mob_elemental_affinity') {
      world.ruleRuntime.fireResistDelta = (rule.parameters.fireDelta ?? 0) / 100;
      world.ruleRuntime.coldResistDelta = (rule.parameters.coldDelta ?? 0) / 100;
    } else if (rule.ruleId === 'boss_phase_modifier') {
      world.ruleRuntime.bossHastePct = (rule.parameters.hastePct ?? 0) / 100;
    } else if (rule.ruleId === 'hazard_periodic_pulse') {
      world.ruleRuntime.hazardNextTick = Math.round(rule.parameters.periodTicks ?? 300);
    }
  }
}

export function nextEntityId(world: SimWorld, prefix: string): EntityId {
  world.entityCounter += 1;
  return `${prefix}_${String(world.entityCounter).padStart(4, '0')}`;
}

function emptyResistances(): Record<DamageType, number> {
  return {
    physical: 0,
    fire: 0,
    cold: 0,
    lightning: 0,
    chaos: 0,
    blood: 0,
    abyss: 0,
    nature: 0,
  };
}

function baseEntity(
  world: SimWorld,
  id: EntityId,
  kind: EntityKind,
  faction: Faction,
): EntityState {
  return {
    id,
    kind,
    faction,
    archetypeId: kind,
    x: 0,
    y: world.dungeon.floorY,
    z: 0,
    vx: 0,
    vz: 0,
    facing: { x: 0, z: 1 },
    radius: 0.4,
    maxHp: 1,
    hp: 1,
    maxMana: 0,
    mana: 0,
    maxSecondary: 0,
    secondary: 0,
    armor: 0,
    energyShield: 0,
    energyShieldMax: 0,
    critChance: 0,
    critMultiplier: 1.5,
    resistances: emptyResistances(),
    locomotion: 'idle',
    moveIntent: { x: 0, z: 0 },
    sprint: false,
    guard: false,
    aim: { kind: 'direction', value: { x: 0, z: 1 } },
    action: null,
    actionSeq: 0,
    cooldowns: new Map(),
    statuses: [],
    lastDamageTick: -9999,
    dodge: null,
    knockback: null,
    hitReactionUntil: -1,
    dead: false,
    removed: false,
    spawnTick: world.tick,
    encounterId: null,
    classId: null,
    skillIds: [],
    basicSkillId: null,
    healCharges: 0,
    canGuard: false,
    canParry: false,
    parryActiveUntilTick: -1,
    parryRecoveryUntilTick: -1,
    parryReadyAtTick: -1,
    parryCounterUntilTick: -1,
    immuneUntilTick: -1,
    ai: null,
    boss: null,
    projectile: null,
    zone: null,
    summon: null,
    destructible: null,
  };
}

export function spawnPlayerEntity(world: SimWorld): EntityState {
  const build = world.setup.build;
  const id = world.playerId;
  const entity = baseEntity(world, id, 'player', 'player');
  entity.x = world.checkpointX;
  entity.z = world.checkpointZ;
  entity.radius = PLAYER_RADIUS;
  entity.maxHp = build.stats.maxHp;
  entity.hp = build.stats.maxHp;
  entity.maxMana = build.stats.maxMana;
  entity.mana = build.stats.maxMana;
  entity.maxSecondary = build.stats.maxSecondary;
  // Opening resource is granted only at run start. Respawns start empty.
  const hasForm =
    build.classId === 'druid' &&
    build.skills.some((s) => s.effects.some((e) => e.kind === 'transform'));
  const hasPin =
    build.classId === 'ranger' && build.skills.some((s) => s.id === 'ranger.pinning_arrow');
  entity.secondary = Math.min(hasForm ? 10 : hasPin ? 12 : 0, entity.maxSecondary);
  entity.armor = build.stats.armor;
  entity.energyShieldMax = build.stats.energyShieldMax;
  entity.energyShield = build.stats.energyShieldMax;
  entity.critChance = build.stats.critChance;
  entity.critMultiplier = build.stats.critMultiplier;
  entity.resistances = { ...build.stats.resistances };
  entity.classId = build.classId;
  entity.archetypeId = world.catalog.classes[build.classId]?.characterId ?? 'witch';
  entity.skillIds = build.skills.map((s) => s.id);
  entity.basicSkillId = build.basicSkillId;
  entity.healCharges =
    world.ruleRuntime.healingCap === null
      ? build.healCharges
      : Math.min(build.healCharges, world.ruleRuntime.healingCap);
  entity.canGuard = build.canGuard;
  entity.canParry = build.canParry;
  world.entities.set(id, entity);
  world.order.push(id);
  return entity;
}

export function mobTuning(world: SimWorld, entity: EntityState) {
  const group = world.dungeon.encounters.find((e) => e.encounterId === entity.encounterId);
  return group?.batches?.find((b) => b.mobId === entity.archetypeId) ?? group;
}

export function spawnMobEntity(
  world: SimWorld,
  mobId: string,
  encounterId: string,
  x: number,
  z: number,
): EntityState {
  const mob = world.catalog.mobs[mobId]!;
  const encounter = world.dungeon.encounters.find((e) => e.encounterId === encounterId);
  const id = nextEntityId(world, 'mob');
  const entity = baseEntity(world, id, 'mob', 'enemy');
  entity.archetypeId = mob.id;
  entity.x = x;
  entity.z = z;
  entity.radius = mob.radius;
  entity.encounterId = encounterId;
  const tuning = mobTuning(world, entity);
  entity.maxHp = mob.stats.maxHp * (tuning?.healthMultiplier ?? 1);
  entity.hp = entity.maxHp;
  entity.armor = mob.stats.armor;
  entity.energyShieldMax = mob.stats.energyShieldMax;
  entity.energyShield = mob.stats.energyShieldMax;
  entity.critChance = mob.stats.critChance;
  entity.critMultiplier = mob.stats.critMultiplier;
  entity.resistances = { ...mob.stats.resistances };
  entity.resistances.fire += world.ruleRuntime.fireResistDelta;
  entity.resistances.cold += world.ruleRuntime.coldResistDelta;
  for (const [type, delta] of Object.entries(tuning?.resistanceDelta ?? {})) {
    if (typeof delta === 'number') {
      entity.resistances[type as DamageType] += delta;
    }
  }
  entity.skillIds = mob.skillIds;
  const zone = encounter?.spawnZone;
  entity.ai = {
    ...(mob.role === 'ranged' && {
      post: {
        home: { x, z },
        center: zone ? { x: zone.x, z: zone.z } : { x, z },
        radius: Math.max(5, (zone?.radius ?? 0) + 2),
      },
    }),
    profileId: mob.ai.id,
    decisionIntervalTicks: mob.ai.decisionIntervalTicks,
    nextDecisionTick: world.tick + (hashId(id) % Math.max(1, mob.ai.decisionIntervalTicks)),
    intent: { kind: 'idle' },
    attackTargetId: null,
    lastAttackTick: -9999,
    flankUntilTick: 0,
    strafeSign: hashId(id) % 2 === 0 ? 1 : -1,
    lastDamageTick: -9999,
    reactionUntil: 0,
  };
  world.entities.set(id, entity);
  world.order.push(id);
  return entity;
}

export function spawnBossEntity(world: SimWorld): EntityState {
  const archetype = world.catalog.bosses[world.dungeon.boss.archetypeId]!;
  const compiled = world.dungeon.boss;
  const id = 'boss';
  const entity = baseEntity(world, id, 'boss', 'enemy');
  entity.archetypeId = archetype.id;
  entity.x = world.arena.x;
  entity.z = world.arena.z;
  entity.radius = archetype.radius > 0 ? archetype.radius : BOSS_RADIUS;
  entity.maxHp = archetype.stats.maxHp * compiled.healthMultiplier;
  entity.hp = entity.maxHp;
  entity.armor = archetype.stats.armor;
  entity.energyShieldMax = archetype.stats.energyShieldMax;
  entity.energyShield = archetype.stats.energyShieldMax;
  entity.critChance = archetype.stats.critChance;
  entity.critMultiplier = archetype.stats.critMultiplier;
  entity.resistances = { ...archetype.stats.resistances };
  for (const [type, delta] of Object.entries(compiled.resistanceDelta)) {
    if (typeof delta === 'number') entity.resistances[type as DamageType] += delta;
  }
  entity.skillIds = compiled.abilities.map((a) => a.skillId);
  const cooldowns = new Map<string, Tick>();
  for (const ability of compiled.abilities) {
    cooldowns.set(ability.abilityId, 0);
  }
  entity.boss = {
    abilityCooldowns: cooldowns,
    shardSide:
      world.dungeon.id === 'crypt-of-ashes' &&
      [
        'chaos-construct.radial_shards',
        'chaos-construct.void_burst',
        'chaos-construct.arc_slam',
      ].every((id) => compiled.abilities.some((a) => a.abilityId === id))
        ? 1
        : undefined,
    // Only the authored pair of arenas with the original loadout uses this choreography.
    widowSide:
      (world.dungeon.id === 'ember-vault' || world.dungeon.id === 'cinder-foundry') &&
      ['ember-widow.aimed_volley', 'ember-widow.crush', 'ember-widow.arc_slam'].every((id) =>
        compiled.abilities.some((a) => a.abilityId === id),
      )
        ? 1
        : undefined,
    sequence: [],
    shown: new Set(),
    finishing: false,
    lastAbilityId: null,
    nextDecisionTick: world.tick + 60,
    phase: 1,
    phaseChangedAtTick: -1,
    staggerCurrent: 0,
    staggerThreshold: archetype.stagger.threshold || BOSS_STAGGER_DEFAULTS.threshold,
    staggerUntilTick: -1,
    staggerImmunityUntilTick: -1,
    staggerCount: 0,
    hitReactionUntil: -1,
  };
  world.entities.set(id, entity);
  world.order.push(id);
  world.bossSpawned = true;
  world.bossEntityId = id;
  return entity;
}

export function spawnSummonEntity(
  world: SimWorld,
  owner: EntityState,
  summonId: string,
): EntityState {
  const def = world.catalog.summons[summonId]!;
  const id = nextEntityId(world, 'summon');
  const entity = baseEntity(world, id, 'summon', 'player');
  entity.archetypeId = summonId;
  const angle = world.rng.float() * Math.PI * 2;
  entity.x = owner.x + Math.cos(angle) * 1.2;
  entity.z = owner.z + Math.sin(angle) * 1.2;
  entity.radius = def.radius;
  entity.maxHp = def.maxHp;
  entity.hp = def.maxHp;
  entity.armor = 0;
  entity.summon = {
    ownerId: owner.id,
    summonId,
    remainingTicks: 900,
    attackReadyAtTick: world.tick + 20,
    targetId: null,
    skillId: 'summon.wisp_bolt',
  };
  world.entities.set(id, entity);
  world.order.push(id);
  return entity;
}

export function projectileOffset(owner: EntityState): number {
  return owner.radius + 0.15;
}

export function spawnProjectileEntity(
  world: SimWorld,
  owner: EntityState,
  params: {
    actionInstanceId: string;
    skillId: string;
    direction: Vec2;
    speed: number;
    radius: number;
    lifetimeTicks: Tick;
    damage: DamageComponent[];
    avoidance: ProjectileState['avoidance'];
    blockable: boolean;
    parryable: boolean;
    staggerPower: number;
    knockbackDistance: number;
    hitSequence: number;
    pierce: boolean;
    stopOnWall: boolean;
    maxTargets: number;
    startOffset?: number;
  },
): EntityState {
  const existing = [...world.entities.values()].filter((e) => e.projectile);
  if (existing.length >= MAX_ALIVE_PROJECTILES) {
    const oldest = existing[0]!;
    world.entities.delete(oldest.id);
  }
  const id = nextEntityId(world, 'proj');
  const entity = baseEntity(
    world,
    id,
    'projectile',
    owner.faction === 'player' ? 'player' : 'enemy',
  );
  entity.archetypeId = params.skillId;
  entity.x = owner.x + params.direction.x * (projectileOffset(owner) + (params.startOffset ?? 0));
  entity.z = owner.z + params.direction.z * (projectileOffset(owner) + (params.startOffset ?? 0));
  entity.y = world.dungeon.floorY + 0.9;
  entity.radius = params.radius;
  entity.facing = params.direction;
  entity.projectile = {
    ownerId: owner.id,
    actionInstanceId: params.actionInstanceId,
    skillId: params.skillId,
    direction: params.direction,
    speed: params.speed,
    radius: params.radius,
    remainingTicks: params.lifetimeTicks,
    damage: params.damage,
    avoidance: params.avoidance,
    blockable: params.blockable,
    parryable: params.parryable,
    staggerPower: params.staggerPower,
    knockbackDistance: params.knockbackDistance,
    hitSequence: params.hitSequence,
    hits: new Set(),
    maxTargets: params.maxTargets,
    pierce: params.pierce,
    stopOnWall: params.stopOnWall,
  };
  world.entities.set(id, entity);
  world.order.push(id);
  return entity;
}

export function spawnZoneEntity(
  world: SimWorld,
  owner: EntityState,
  params: {
    actionInstanceId: string;
    skillId: string;
    x: number;
    z: number;
    radius: number;
    durationTicks: Tick;
    intervalTicks: Tick;
    damage: DamageComponent[];
    avoidance: ZoneState['avoidance'];
    maxTargets: number;
    maxHitsPerTarget: number;
    firstPulseOffsetTicks: Tick;
    danger: boolean;
    hitSequenceBase: number;
  },
): EntityState {
  const existing = [...world.entities.values()].filter((e) => e.zone);
  if (existing.length >= MAX_ALIVE_ZONES) {
    const oldest = existing[0]!;
    world.entities.delete(oldest.id);
  }
  const id = nextEntityId(world, 'zone');
  const entity = baseEntity(world, id, 'effect', owner.faction);
  entity.archetypeId = params.skillId;
  entity.x = params.x;
  entity.z = params.z;
  entity.y = world.dungeon.floorY;
  entity.radius = params.radius;
  entity.zone = {
    ownerId: owner.id,
    actionInstanceId: params.actionInstanceId,
    skillId: params.skillId,
    radius: params.radius,
    remainingTicks: params.durationTicks,
    intervalTicks: params.intervalTicks,
    nextPulseTick: world.tick + params.firstPulseOffsetTicks,
    damage: params.damage,
    avoidance: params.avoidance,
    maxTargets: params.maxTargets,
    maxHitsPerTarget: params.maxHitsPerTarget,
    hitsPerTarget: new Map(),
    pulseIndex: 0,
    danger: params.danger,
    hitSequenceBase: params.hitSequenceBase,
  };
  world.entities.set(id, entity);
  world.order.push(id);
  return entity;
}

function spawnHazardSource(world: SimWorld): void {
  const source = baseEntity(world, world.hazardSourceId, 'effect', 'enemy');
  source.x = world.arena.x;
  source.z = world.arena.z;
  source.maxHp = 1_000_000;
  source.hp = 1_000_000;
  source.immuneUntilTick = 1_000_000_000;
  world.entities.set(source.id, source);
  world.order.push(source.id);
}

export function spawnDestructibles(world: SimWorld): void {
  for (const obstacle of world.dungeon.obstacles) {
    if (!obstacle.destructible) continue;
    const id = `destructible_${obstacle.placementId}`;
    const entity = baseEntity(world, id, 'destructible', 'neutral');
    entity.archetypeId = obstacle.prefabId;
    entity.x = obstacle.x;
    entity.z = obstacle.z;
    entity.y = world.dungeon.floorY;
    entity.radius = Math.max(obstacle.width, obstacle.depth, obstacle.radius * 2) / 2;
    entity.maxHp = obstacle.destructible.maxHealth;
    entity.hp = obstacle.destructible.maxHealth;
    entity.destructible = {
      maxHp: obstacle.destructible.maxHealth,
      hp: obstacle.destructible.maxHealth,
      broken: false,
      debrisPresetId: obstacle.destructible.debrisPresetId,
      navOccupancyPolicy: obstacle.destructible.navOccupancyPolicy,
      obstacleId: obstacle.id,
      placementId: obstacle.placementId,
    };
    world.entities.set(id, entity);
    world.order.push(id);
  }
}

export function emit(world: SimWorld, event: CombatEvent): void {
  world.eventSeq += 1;
  world.events.push(event);
}

export function getPlayer(world: SimWorld): EntityState {
  return world.entities.get(world.playerId)!;
}

export function getBoss(world: SimWorld): EntityState | undefined {
  return world.bossEntityId ? world.entities.get(world.bossEntityId) : undefined;
}

export function isAlive(entity: EntityState | undefined): entity is EntityState {
  return Boolean(entity && !entity.dead && !entity.removed && entity.hp > 0);
}

export function sortedEntities(world: SimWorld): EntityState[] {
  return [...world.entities.values()]
    .filter((e) => !e.removed)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function actionInstance(
  world: SimWorld,
  entity: EntityState,
  actionId: string,
): ActionInstance {
  const action = entity.action!;
  return {
    instanceId: action.instanceId,
    actorId: entity.id,
    actionId,
    startTick: action.startTick,
    activeStartTick: action.activeStartTick,
    activeEndTick: action.activeEndTick,
    endTick: action.endTick,
    snapshotHash: `skill:${action.skillId}`,
    committedMana: action.committedMana,
    committedSecondary: action.committedSecondary,
    aimPoint: action.aimPoint,
    direction: action.direction,
    ...(action.shardExit ? { shardExit: action.shardExit } : {}),
  };
}

export function cooldownRemaining(entity: EntityState, skillId: string, tick: Tick): Tick {
  const ready = entity.cooldowns.get(skillId) ?? 0;
  return Math.max(0, ready - tick);
}

export function setCooldown(entity: EntityState, skillId: string, readyAtTick: Tick): void {
  entity.cooldowns.set(skillId, readyAtTick);
}

export function respawnEntity(world: SimWorld, entity: EntityState, x: number, z: number): void {
  entity.x = x;
  entity.z = z;
  entity.vx = 0;
  entity.vz = 0;
  entity.hp = entity.maxHp;
  entity.mana = entity.maxMana;
  entity.secondary = 0;
  entity.energyShield = entity.energyShieldMax;
  entity.dead = false;
  entity.action = null;
  entity.dodge = null;
  entity.knockback = null;
  entity.statuses = [];
  entity.form = undefined;
  entity.statusImmunities?.clear();
  entity.cooldowns.clear();
  entity.guard = false;
  entity.sprint = false;
  entity.locomotion = 'idle';
  entity.parryActiveUntilTick = -1;
  entity.parryRecoveryUntilTick = -1;
  entity.parryReadyAtTick = -1;
  entity.parryCounterUntilTick = -1;
  entity.immuneUntilTick = world.tick + 90;
  entity.moveIntent = { x: 0, z: 0 };
  entity.healCharges =
    world.ruleRuntime.healingCap === null
      ? world.setup.build.healCharges
      : Math.min(world.setup.build.healCharges, world.ruleRuntime.healingCap);
}

export function defaultAttempts(): number {
  return ATTEMPTS_PER_RUN;
}

export function baseBaselinePlayerStats(): {
  walkSpeed: number;
  basicMana: number;
  basicSecondary: number;
  dodgeDistance: number;
  dodgeTicks: number;
  healCharges: number;
  maxAliveMobs: number;
} {
  return {
    walkSpeed: WALK_SPEED,
    basicMana: BASIC_RESOURCE_GAIN.mana,
    basicSecondary: BASIC_RESOURCE_GAIN.secondary,
    dodgeDistance: DODGE_RULES.distance,
    dodgeTicks: DODGE_RULES.durationTicks,
    healCharges: HEAL_CHARGES,
    maxAliveMobs: MAX_ALIVE_MOBS,
  };
}

export function threatZoneRadiusOfSkill(skill: SkillDefinitionV1): number {
  if (!skill.hit) return 0;
  const shape = skill.hit.hitShape;
  if (shape.kind === 'groundZone' || shape.kind === 'disk') return shape.radius;
  if (shape.kind === 'arcSector') return shape.radius;
  return 0;
}
