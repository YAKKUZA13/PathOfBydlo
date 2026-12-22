import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import {
  defaultBuildFor,
  validateBuild,
  levelFromXp,
  detourXpFor,
  type ProgressionGrant,
  type ContentCatalog,
  type HeroProgression,
  type PlayerBuildV1,
} from '@arpg/game-domain';
import { badRequest, conflict, forbidden, unauthorized } from './errors';
import type { JsonStore, UserRecord } from './store';
const derive = promisify(scrypt);
export const sessionKey = (token: string): string =>
  createHash('sha256').update(token).digest('hex');
export const publicUser = (u: UserRecord) => ({
  id: u.id,
  displayName: u.displayName,
  createdAt: u.createdAt,
  role: u.role ?? 'player',
});
export function ensureHero(
  store: JsonStore,
  user: UserRecord,
  catalog: ContentCatalog,
): HeroProgression {
  const existing = store.data().heroes[user.id];
  if (existing) {
    const missing = Object.keys(catalog.classes).filter((id) => !existing.builds[id]);
    if (missing.length) {
      store.transaction(() => {
        for (const id of missing) {
          existing.builds[id] = { ...defaultBuildFor(catalog, id), level: existing.level };
        }
      });
    }
    return existing;
  }
  const hero: HeroProgression = {
    xp: 0,
    level: 1,
    builds: Object.fromEntries(
      Object.keys(catalog.classes).map((id) => [id, { ...defaultBuildFor(catalog, id), level: 1 }]),
    ),
    inventory: [
      'weapon.ash-wand',
      'weapon.hunting-bow',
      'weapon.spear',
      'armor.hide',
      'charm.life',
    ],
    keys: [],
    completedDungeons: [],
    rewardedRuns: [],
  };
  store.transaction((db) => {
    db.heroes[user.id] = hero;
  });
  return hero;
}
export function saveHeroBuild(
  store: JsonStore,
  user: UserRecord,
  catalog: ContentCatalog,
  input: PlayerBuildV1,
): PlayerBuildV1 {
  const diagnostics = validateBuild(catalog, input);
  if (diagnostics.some((d) => d.severity === 'error'))
    throw badRequest('BUILD_INVALID', 'Fix the build before saving.', diagnostics);
  const hero = ensureHero(store, user, catalog);
  if (input.level !== hero.level) throw forbidden('Build level must match the saved hero.');
  if (
    (input.equipmentIds ?? []).some((id) => !hero.inventory.includes(id)) ||
    input.artifactIds.some((id) => !hero.keys.includes(id))
  )
    throw forbidden('This hero does not own the selected items.');
  store.transaction((db) => {
    db.heroes[user.id]!.builds[input.classId] = structuredClone(input);
  });
  return input;
}
export function grantProgression(
  store: JsonStore,
  userId: string,
  runId: string,
  dungeonId: string,
  recentWins: number,
  sideEnemies: number,
  catalog: ContentCatalog,
): ProgressionGrant | undefined {
  const hero = store.data().heroes[userId];
  if (!hero || hero.rewardedRuns.includes(runId)) return;
  hero.rewardedRuns.push(runId);
  const firstClear = !hero.completedDungeons.includes(dungeonId);
  const baseXp = firstClear ? 150 : recentWins < 10 ? 10 : 0;
  const detourXp = hero.rewardedDetours?.includes(dungeonId) ? 0 : detourXpFor(sideEnemies);
  if (detourXp) (hero.rewardedDetours ??= []).push(dungeonId);
  hero.xp += baseXp + detourXp;
  hero.level = levelFromXp(hero.xp);
  for (const [id, build] of Object.entries(hero.builds))
    hero.builds[id] = { ...build, level: hero.level };
  if (firstClear) hero.completedDungeons.push(dungeonId);
  const key = `author-key:${dungeonId}`;
  const newKey = !hero.keys.includes(key);
  if (newKey) hero.keys.push(key);
  for (const item of Object.values(catalog.items ?? {})) {
    if (item.requiredLevel <= hero.level && !hero.inventory.includes(item.id))
      hero.inventory.push(item.id);
  }
  return { baseXp, detourXp, firstClear, ...(newKey ? { key } : {}) };
}
export class Accounts {
  constructor(
    private store: JsonStore,
    private catalog: ContentCatalog,
    private now: () => string,
    private demo: boolean,
    private userIdFactory: () => string = () => `user_${randomUUID().replaceAll('-', '')}`,
  ) {}
  private issue(user: UserRecord) {
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.parse(this.now()) + 7 * 86400000).toISOString();
    this.store.transaction((db) => {
      db.sessions[sessionKey(token)] = { userId: user.id, createdAt: this.now(), expiresAt };
    });
    ensureHero(this.store, user, this.catalog);
    return { token, user: publicUser(user), expiresAt };
  }
  async register(body: Record<string, unknown>) {
    const username = typeof body.username === 'string' ? body.username.toLowerCase().trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : username;
    if (
      ['__proto__', 'prototype', 'constructor'].includes(username) ||
      !/^[a-z0-9_-]{3,32}$/.test(username) ||
      password.length < 10 ||
      password.length > 128 ||
      displayName.length < 2 ||
      displayName.length > 40
    )
      throw badRequest(
        'ACCOUNT_INVALID',
        'Use a 3–32 character login, a 10–128 character password and a 2–40 character name.',
      );
    if (
      Object.hasOwn(this.store.data().credentials, username)
        ? this.store.data().credentials[username]
        : undefined
    )
      throw conflict('LOGIN_TAKEN', 'This login is already registered.');
    const salt = randomBytes(16).toString('hex');
    const hash = ((await derive(password, salt, 64)) as Buffer).toString('hex');
    // Recheck after asynchronous password derivation.
    if (
      Object.hasOwn(this.store.data().credentials, username)
        ? this.store.data().credentials[username]
        : undefined
    )
      throw conflict('LOGIN_TAKEN', 'This login is already registered.');
    const user: UserRecord = {
      id: this.userIdFactory(),
      displayName,
      createdAt: this.now(),
      role: Object.keys(this.store.data().credentials).length === 0 ? 'moderator' : 'player',
    };
    this.store.transaction((db) => {
      db.users[user.id] = user;
      db.credentials[username] = { userId: user.id, salt, hash };
    });
    return this.issue(user);
  }
  async login(body: Record<string, unknown>) {
    if (this.demo && typeof body.userId === 'string' && /^user_00[1-3]$/.test(body.userId)) {
      const user = this.store.data().users[body.userId];
      if (user) return this.issue(user);
    }
    const username = typeof body.username === 'string' ? body.username.toLowerCase().trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length > 128 || username.length > 32) throw unauthorized();
    const credential = Object.hasOwn(this.store.data().credentials, username)
      ? this.store.data().credentials[username]
      : undefined;
    const salt = credential?.salt ?? '00000000000000000000000000000000';
    const actual = (await derive(password, salt, 64)) as Buffer;
    const expected = credential ? Buffer.from(credential.hash, 'hex') : Buffer.alloc(64);
    if (!credential || expected.length !== actual.length || !timingSafeEqual(actual, expected))
      throw unauthorized();
    return this.issue(this.store.data().users[credential.userId]!);
  }
  user(token: string | null): UserRecord | null {
    if (!token) return null;
    const session = this.store.data().sessions[sessionKey(token)];
    if (!session || !session.expiresAt || Date.parse(session.expiresAt) <= Date.parse(this.now()))
      return null;
    return this.store.data().users[session.userId] ?? null;
  }
  logout(token: string | null) {
    if (token)
      this.store.transaction((db) => {
        delete db.sessions[sessionKey(token)];
      });
  }
}
