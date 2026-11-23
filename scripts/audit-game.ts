/** Read-only audit probes; isolated in-memory simulation and temporary HTTP store. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CONTENT_CATALOG as catalog } from '@arpg/game-content';
import { compileDungeon } from '@arpg/game-dungeon';
import { CRYPT_OF_ASHES } from '@arpg/game-content';
import {
  defaultBuildFor,
  resolveBuild,
  validateBuild,
  hashData,
  type PlayerBuildV1,
} from '@arpg/game-domain';
import { makeSim, stepFor } from '../packages/game-simulation/test/helpers';
import { startAction } from '../packages/game-simulation/src/actions';
import { applyStatusEffect } from '../packages/game-simulation/src/status';
import {
  spawnMobEntity,
  type EntityState,
  type SimWorld,
} from '../packages/game-simulation/src/state';
import {
  resolveHitAttempt,
  updateProjectiles,
  type HitAttempt,
} from '../packages/game-simulation/src/combat';
import { createApp } from '../apps/server/src/app';
import { TouchInput } from '../packages/game-client/src/input/touch';
import { CompositeInput } from '../packages/game-client/src/input/index';
import { stateHashOf } from '../packages/game-simulation/src/snapshot';

const output = resolve('artifacts/spec-audit');
mkdirSync(output, { recursive: true });
const checks: { id: string; pass: boolean; expected: string; actual: unknown }[] = [];
function record(id: string, pass: boolean, expected: string, actual: unknown) {
  checks.push({ id, pass, expected, actual });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id}: ${JSON.stringify(actual)}`);
}
function isolated() {
  const sim = makeSim();
  const world = sim.debug.world();
  world.obstacles = [];
  const player = sim.debug.player();
  player.x = 0;
  player.z = 0;
  player.immuneUntilTick = 0;
  player.critChance = 0;
  return { sim, world, player };
}
function dummy(world: SimWorld, x: number, z: number) {
  const mob = spawnMobEntity(world, 'ash-stalker', 'audit', x, z);
  mob.ai = null;
  mob.maxHp = 1000;
  mob.hp = 1000;
  mob.armor = 0;
  mob.energyShield = 0;
  for (const key of Object.keys(mob.resistances))
    mob.resistances[key as keyof typeof mob.resistances] = 0;
  return mob;
}
function hit(
  source: EntityState,
  target: EntityState,
  extra: Partial<HitAttempt> = {},
): HitAttempt {
  return {
    sourceId: source.id,
    targetId: target.id,
    actionInstanceId: 'audit-hit',
    skillId: 'witch.abyss_detonation',
    hitSequence: 0,
    damage: [{ type: 'abyss', baseAmount: 1, tags: [] }],
    avoidance: 'undodgeable',
    blockable: false,
    parryable: false,
    staggerPower: 0,
    knockbackDistance: 0,
    hitPoint: { x: target.x, z: target.z },
    damageMultiplier: 1,
    critChance: 0,
    critMultiplier: 1.5,
    ...extra,
  };
}

{
  const { sim, world, player } = isolated();
  applyStatusEffect(world, null, player, { statusId: 'frozen', stacks: 1, durationTicks: 3 });
  stepFor(sim, 10);
  record(
    'status-expiration',
    player.statuses.length === 0,
    '3-tick frozen must expire before tick 10',
    { tick: sim.currentTick, statuses: player.statuses },
  );
  sim.dispose();
}
{
  const { sim, world, player } = isolated();
  const mob = dummy(world, 0, 2);
  resolveHitAttempt(world, hit(player, mob, { knockbackDistance: 1 }));
  const direction = mob.knockback?.dir;
  record(
    'knockback-away',
    (direction?.z ?? 0) > 0,
    'target north of attacker must be pushed north (+z)',
    direction,
  );
  sim.dispose();
}
{
  const { sim, world, player } = isolated();
  player.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  startAction(world, player, 'basic');
  player.aim = { kind: 'direction', value: { x: 0, z: 1 } };
  stepFor(sim, 10);
  const shot = [...world.entities.values()].find((e) => e.projectile)?.projectile;
  record(
    'retarget-during-windup',
    (shot?.direction.z ?? 0) > 0.9,
    'allowRetarget basic must follow aim changed before activation',
    shot?.direction,
  );
  sim.dispose();
}
{
  const { sim, world, player } = isolated();
  const marked = dummy(world, 6, 0);
  const nearby = dummy(world, 6.5, 0);
  applyStatusEffect(world, player, marked, {
    statusId: 'bloodMark',
    stacks: 3,
    durationTicks: 100,
  });
  world.actionRecords.set('audit-hit', {
    instanceId: 'audit-hit',
    sourceId: player.id,
    skillId: 'witch.abyss_detonation',
    damageMultiplier: 1,
    grantsApplied: new Set(),
    comboTargets: new Set(),
  });
  const before = nearby.hp;
  resolveHitAttempt(world, hit(player, marked));
  record(
    'combo-at-marked-enemy',
    nearby.hp < before,
    'blood/abyss burst must hit a neighbor of marked enemy 6 units from caster',
    {
      neighborHpBefore: before,
      neighborHpAfter: nearby.hp,
      comboEvents: world.events.filter((e) => e.kind === 'ComboTriggered').length,
    },
  );
  sim.dispose();
}
{
  const { sim, world, player } = isolated();
  player.aim = { kind: 'direction', value: { x: 1, z: 0 } };
  startAction(world, player, 'basic');
  stepFor(sim, 10);
  const shot = [...world.entities.values()].find((e) => e.projectile)!;
  const mob = dummy(world, shot.x + 0.2, shot.z);
  const action = world.actionRecords.get(shot.projectile!.actionInstanceId)!;
  Object.assign(action, { damageMultiplier: 3 });
  const before = mob.hp;
  updateProjectiles(world);
  const baseDamage = shot.projectile!.damage.reduce((n, c) => n + c.baseAmount, 0);
  const expected = baseDamage * 3 * (1 + world.setup.build.damagePct);
  const actual = before - mob.hp;
  record(
    'projectile-action-multiplier',
    Math.abs(actual - expected) < 0.01,
    'projectiles must preserve their action damage multiplier',
    { multiplier: 3, expected, actual },
  );
  sim.dispose();
}
{
  const touch = new TouchInput();
  const keyboardIdle = {
    sample: (tick: number, actorId: string) => [
      { kind: 'move' as const, tick, actorId, dir: { x: 0, z: 0 } },
    ],
  };
  const merged = new CompositeInput([keyboardIdle, touch]);
  touch.setMove(1, 0);
  const first = merged.sample(0, 'player');
  const second = merged.sample(1, 'player');
  record(
    'touch-continuous-movement',
    second.some((c) => c.kind === 'move' && c.dir.x === 1),
    'held touch stick must keep moving when keyboard is idle',
    { first, second },
  );
  touch.setSprint(true);
  touch.sample(2, 'player');
  touch.setSprint(false);
  record(
    'touch-sprint-release',
    touch.sample(3, 'player').some((c) => c.kind === 'sprint' && !c.enabled),
    'touch sprint release must send enabled:false',
    { released: touch.sample(4, 'player') },
  );
}
{
  const original = catalog;
  const before = compileDungeon(CRYPT_OF_ASHES, original).dungeonRevisionHash;
  const component = catalog.skills['witch.basic_void_bolt']!.hit!.damage[0]!;
  const oldDamage = component.baseAmount;
  Object.assign(component, { baseAmount: oldDamage + 100 });
  try {
    // Re-evaluate the actual catalog module, keeping imported content objects shared.
    const fresh = (await import(
      new URL('../packages/game-content/src/catalog.ts?audit-changed', import.meta.url).href
    )) as { CONTENT_CATALOG: typeof catalog };
    const changed = fresh.CONTENT_CATALOG;
    const after = compileDungeon(CRYPT_OF_ASHES, changed).dungeonRevisionHash;
    record(
      'catalog-hash-pins-skill-data',
      original.catalogHash !== changed.catalogHash && before !== after,
      'changing skill damage must change catalog and dungeon revision hashes',
      {
        oldDamage,
        changedDamage: component.baseAmount,
        catalogHashBefore: original.catalogHash,
        catalogHashAfter: changed.catalogHash,
        dungeonHashBefore: before,
        dungeonHashAfter: after,
      },
    );
  } finally {
    Object.assign(component, { baseAmount: oldDamage });
  }
}
{
  const { sim, world, player } = isolated();
  startAction(world, player, 'witch.blood_sigil');
  sim.enqueue({ kind: 'dodge', tick: 0, actorId: player.id, dir: { x: 1, z: 0 } });
  const result = sim.step();
  record(
    'cancel-removes-telegraph',
    world.telegraphsActive.size === 0 && result.events.some((e) => e.kind === 'TelegraphEnded'),
    'dodge cancel must close active telegraph immediately',
    { activeTelegraphs: world.telegraphsActive.size, eventKinds: result.events.map((e) => e.kind) },
  );
  sim.dispose();
}
{
  const { sim, world, player } = isolated();
  const before = stateHashOf(world);
  player.moveIntent = { x: 1, z: 0 };
  const after = stateHashOf(world);
  record(
    'checksum-includes-future-driving-state',
    before !== after,
    'states with different movement intent must not have identical checksum',
    { before, after },
  );
  sim.dispose();
}
{
  const build = { ...defaultBuildFor(catalog, 'witch'), modifierIds: ['mod.skill.split_bolt'] };
  const resolved = resolveBuild(catalog, build);
  const count = resolved.basicSkill.hit?.volley?.count ?? 1;
  record(
    'split-bolt-adds-projectile',
    count === 2,
    'Split Bolt must add a projectile to the basic bolt',
    {
      actualProjectileCount: count,
      damageMultiplier: resolved.skillDamageMultipliers[resolved.basicSkillId],
    },
  );
}
{
  const base = defaultBuildFor(catalog, 'witch');
  const dup: PlayerBuildV1 = { ...base, passiveIds: Array(200).fill('w.start') };
  const errors = validateBuild(catalog, dup).filter((d) => d.severity === 'error');
  record(
    'duplicate-passives',
    errors.length > 0,
    'duplicate passives must be rejected before ranked simulation',
    {
      errors,
      warnings: validateBuild(catalog, dup),
      normalHp: resolveBuild(catalog, base).stats.maxHp,
      duplicateHp: resolveBuild(catalog, dup).stats.maxHp,
    },
  );
  const bossSkill: PlayerBuildV1 = {
    ...base,
    skillIds: ['boss.mech.sector_slam', 'boss.mech.void_burst', 'boss.mech.radial_shards'],
  };
  record(
    'enemy-skills-in-build',
    validateBuild(catalog, bossSkill).some((d) => d.severity === 'error'),
    'player loadout must reject enemy-only skills',
    validateBuild(catalog, bossSkill),
  );
}

// Temporary database is retained for inspection; no existing game data is changed.
const temp = mkdtempSync(join(tmpdir(), 'arpg-spec-audit-'));
const app = createApp({ storePath: join(temp, 'db.json') });
const port = await app.listen(0);
const baseUrl = `http://127.0.0.1:${port}`;
async function api(path: string, body?: unknown, token?: string) {
  const res = await fetch(baseUrl + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
try {
  const login = await api('/api/auth/login', { userId: 'user_001' });
  record(
    'real-authentication',
    login.status !== 200,
    'public user ID alone must not authenticate an account outside demo mode',
    { status: login.status, userId: login.body.user?.id },
  );
  const token = login.body.token as string;
  const created = await api(
    '/api/drafts',
    { sourceDungeonId: 'crypt-of-ashes', title: 'Audit unplayed' },
    token,
  );
  const hash = hashData(created.body.definition);
  const playtest = await api(`/api/drafts/${created.body.id}/playtest`, { draftHash: hash }, token);
  const published = await api(
    `/api/drafts/${created.body.id}/publish`,
    { playtestHash: hash },
    token,
  );
  record(
    'publish-unplayed-map',
    published.status !== 200,
    'publish gate must require actual playtest evidence, not just registration',
    {
      playtestStatus: playtest.status,
      publishStatus: published.status,
      runCount: Object.keys(app.context.store.data().runs).length,
    },
  );
  const build = {
    ...defaultBuildFor(catalog, 'witch'),
    passiveIds: Array(200).fill('w.start'),
    skillIds: ['boss.mech.sector_slam', 'boss.mech.void_burst', 'boss.mech.radial_shards'],
  };
  const run = await api('/api/runs', { dungeonId: 'crypt-of-ashes', build }, token);
  const player = run.body.snapshot?.entities.find((e: any) => e.kind === 'player');
  record(
    'ranked-build-server-validation',
    run.status !== 200,
    'ranked API must reject repeated passives and enemy skills',
    { status: run.status, hp: player?.hp, maxHp: player?.maxHp },
  );
  if (run.status === 200) await api(`/api/runs/${run.body.runId}/abandon`, {}, token);
  const finished = await api('/api/runs', { dungeonId: 'crypt-of-ashes' }, token);
  // Lifecycle test only: trigger outcome inside server, never through public HTTP.
  app.context.runs.getSimulation(finished.body.runId)!.debug.forceOutcome('victory');
  await api(
    `/api/runs/${finished.body.runId}/step`,
    { expectedTick: 0, steps: 1, commands: [] },
    token,
  );
  record(
    'finished-session-disposed',
    !app.context.runs.getSimulation(finished.body.runId),
    'finished runs must release live simulation (persist final result separately)',
    { liveSimulationRetained: !!app.context.runs.getSimulation(finished.body.runId) },
  );
} finally {
  await app.close();
}
writeFileSync(
  join(output, 'headless-report.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      catalogHash: catalog.catalogHash,
      tempStore: temp,
      checks,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  `Audit completed: ${checks.filter((c) => !c.pass).length}/${checks.length} checks failed their intended behavior. Evidence: artifacts/spec-audit/headless-report.json`,
);
