import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Accounts, ensureHero, publicUser, saveHeroBuild } from './accounts';
import {
  SIMULATION_VERSION,
  hashData,
  type ContentCatalog,
  type DungeonDefinitionV1,
} from '@arpg/game-domain';
import { CONTENT_CATALOG, REWARD_TIER_DEFAULT } from '@arpg/game-content';
import type {
  AtlasNodeDto,
  AtlasResponse,
  AuthResponse,
  CreatorStatsResponse,
  DungeonSummaryDto,
  LeaderboardResponse,
  ProfileResponse,
  RateDungeonResponse,
  RunStatusResponse,
  StartRunResponse,
} from '@arpg/game-protocol';
import { HttpError, badRequest, forbidden, notFound, unauthorized } from './errors';
import { JsonStore, revisionKey, type PublishedRevisionRecord, type UserRecord } from './store';
import {
  atlasNodePosition,
  createDraft,
  draftToDto,
  loadOwnDraft,
  publishDraft,
  ratingAverage,
  registerPlaytest,
  saveDraftDefinition,
  validateDraft,
} from './publishing';
import { RunManager } from './runs';
import { installPlatform } from './platform';

const MAX_BODY_BYTES = 262_144;
const RATE_WINDOW_MS = 10_000;
const RATE_LIMIT = 400;

export interface AppOptions {
  readonly demoAuth?: boolean;
  readonly userIdFactory?: () => string;
  readonly rateLimit?: number;
  readonly catalog?: ContentCatalog;
  readonly storePath?: string;
  readonly seed?: boolean;
  readonly seedFactory?: () => number;
  readonly runIdFactory?: () => string;
  readonly now?: () => string;
  readonly corsOrigin?: string;
}

export interface AppContext {
  readonly store: JsonStore;
  readonly runs: RunManager;
  readonly catalog: ContentCatalog;
}

export interface App {
  readonly context: AppContext;
  readonly server: Server;
  listen(port: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

function dungeonThumbnail(seed: string, tier: string): string {
  const hash = hashData(seed);
  const accent = tier === 'greater' ? '#c79a4a' : tier === 'cosmetic' ? '#7f9bb5' : '#8e4a4a';
  const bars = [0, 1, 2, 3, 4]
    .map((i) => {
      const h = 14 + (Number.parseInt(hash.slice(i * 2, i * 2 + 2), 16) % 34);
      const x = 16 + i * 13;
      return `<rect x="${x}" y="${74 - h}" width="8" height="${h}" fill="#5d5566" opacity="${0.5 + (i % 3) * 0.15}"/>`;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
<rect width="96" height="96" rx="12" fill="#141118"/>
<circle cx="48" cy="44" r="26" fill="none" stroke="${accent}" stroke-width="1.4" opacity=".55"/>
${bars}
<path d="M38 30 L58 30 L54 62 L42 62 Z" fill="${accent}" opacity=".85"/>
<rect x="44" y="18" width="8" height="8" fill="${accent}" opacity=".45"/>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function summaryOf(
  revision: PublishedRevisionRecord,
  authorName: string,
  catalog: ContentCatalog | undefined,
): DungeonSummaryDto {
  const rating = ratingAverage(revision.ratings);
  const { templateId, rewardTier } = revision.definition;
  const reward = catalog?.rewards[REWARD_TIER_DEFAULT[rewardTier] ?? ''];
  return {
    id: revision.dungeonId,
    revision: revision.revision,
    title: revision.definition.title,
    authorId: revision.definition.authorId,
    authorName,
    templateId,
    themeId: catalog?.templates[templateId]?.themeId ?? revision.definition.environment.themeId,
    rewardTier,
    firstClearReward: reward && { id: reward.id, title: reward.title },
    difficultyTier: revision.difficultyTier,
    revisionHash: revision.revisionHash,
    publishedAt: revision.publishedAt,
    plays: revision.playCount,
    uniqueClears: revision.uniqueClearUserIds.length,
    ratingAverage: rating.average,
    ratingCount: rating.count,
    thumbnail: dungeonThumbnail(revision.dungeonId, revision.definition.rewardTier),
  };
}

function atlas(store: JsonStore): AtlasResponse {
  const nodes: AtlasNodeDto[] = [];
  for (const dungeon of Object.values(store.data().dungeons)) {
    if (dungeon.unlisted) continue;
    const revision = store.data().revisions[revisionKey(dungeon.id, dungeon.currentRevision)];
    if (!revision) continue;
    const author = store.data().users[dungeon.authorId];
    const position = atlasNodePosition(dungeon.id);
    nodes.push({
      id: dungeon.id,
      x: position.x,
      y: position.y,
      size: position.size,
      dungeon: summaryOf(
        revision,
        author?.displayName ?? dungeon.authorId,
        store.data().catalogs[revision.catalogHash],
      ),
    });
  }
  nodes.sort((a, b) => (a.dungeon.publishedAt < b.dungeon.publishedAt ? 1 : -1));
  return { nodes, total: nodes.length };
}

function creatorStats(store: JsonStore, userId: string): CreatorStatsResponse {
  const db = store.data();
  const user = db.users[userId];
  if (!user) throw notFound('User not found');
  const dungeons = Object.values(db.dungeons).filter((d) => d.authorId === userId);
  let totalPlays = 0;
  let uniqueClears = 0;
  let ratingSum = 0;
  let ratingCount = 0;
  const rows = dungeons.map((dungeon) => {
    const revisions = dungeon.revisions
      .map((revision) => db.revisions[revisionKey(dungeon.id, revision)])
      .filter((r): r is PublishedRevisionRecord => Boolean(r));
    const plays = revisions.reduce((sum, r) => sum + r.playCount, 0);
    const clears = new Set<string>();
    for (const revision of revisions) for (const id of revision.uniqueClearUserIds) clears.add(id);
    let avg = 0;
    let count = 0;
    let sum = 0;
    for (const revision of revisions) {
      const rating = ratingAverage(revision.ratings);
      sum += rating.average * rating.count;
      count += rating.count;
    }
    avg = count > 0 ? Math.round((sum / count) * 100) / 100 : 0;
    totalPlays += plays;
    uniqueClears += clears.size;
    ratingSum += sum;
    ratingCount += count;
    return {
      dungeonId: dungeon.id,
      title: dungeon.title,
      revision: dungeon.currentRevision,
      plays,
      uniqueClears: clears.size,
      ratingAverage: avg,
    };
  });
  return {
    userId,
    displayName: user.displayName,
    dungeonCount: dungeons.length,
    totalPlays,
    uniqueClears,
    averageRating: ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 100) / 100 : 0,
    ratingCount,
    dungeons: rows,
  };
}

function leaderboards(store: JsonStore): LeaderboardResponse {
  const db = store.data();
  const authors = Object.values(db.users)
    .map((user) => {
      const dungeons = Object.values(db.dungeons).filter((d) => d.authorId === user.id);
      const clears = new Set<string>();
      for (const dungeon of dungeons) {
        for (const revision of dungeon.revisions) {
          const record = db.revisions[revisionKey(dungeon.id, revision)];
          if (record)
            for (const userId of record.uniqueClearUserIds) clears.add(`${dungeon.id}:${userId}`);
        }
      }
      return {
        userId: user.id,
        displayName: user.displayName,
        uniqueClears: clears.size,
        dungeonCount: dungeons.length,
      };
    })
    .sort((a, b) => b.uniqueClears - a.uniqueClears || b.dungeonCount - a.dungeonCount);
  const dungeons = Object.values(db.dungeons)
    .filter((d) => !d.unlisted)
    .map((dungeon) => {
      const revision = db.revisions[revisionKey(dungeon.id, dungeon.currentRevision)];
      const stats = revision ? ratingAverage(revision.ratings) : { average: 0, count: 0 };
      return {
        dungeonId: dungeon.id,
        title: dungeon.title,
        authorName: db.users[dungeon.authorId]?.displayName ?? dungeon.authorId,
        ratingAverage: stats.average,
        uniqueClears: revision?.uniqueClearUserIds.length ?? 0,
        ratingCount: stats.count,
      };
    })
    .sort((a, b) => b.ratingAverage - a.ratingAverage || b.uniqueClears - a.uniqueClears)
    .map(({ ratingCount: _ratingCount, ...rest }) => rest);
  const players = Object.entries(db.heroes)
    .map(([userId, h]) => ({
      userId,
      displayName: db.users[userId]?.displayName ?? userId,
      uniqueClears: h.completedDungeons.length,
      level: h.level,
    }))
    .sort((a, b) => b.uniqueClears - a.uniqueClears || b.level - a.level);
  return {
    authors: authors.slice(0, 20),
    dungeons: dungeons.slice(0, 20),
    players: players.slice(0, 20),
  };
}

function profile(store: JsonStore, user: UserRecord): ProfileResponse {
  const db = store.data();
  const rewards = Object.values(db.rewards)
    .filter((reward) => reward.userId === user.id)
    .map((reward) => {
      const def = CONTENT_CATALOG.rewards[reward.rewardId];
      return {
        rewardId: reward.rewardId,
        title: def?.title ?? reward.rewardId,
        cosmeticId: reward.cosmeticId,
        grantedAt: reward.grantedAt,
        firstClear: reward.firstClear,
      };
    });
  const dungeons = Object.values(db.dungeons)
    .filter((d) => d.authorId === user.id)
    .map((d) => {
      const revision = db.revisions[revisionKey(d.id, d.currentRevision)];
      if (!revision) return null;
      return summaryOf(revision, user.displayName, db.catalogs[revision.catalogHash]);
    })
    .filter((d): d is DungeonSummaryDto => Boolean(d));
  return { user: publicUser(user), rewards, dungeons };
}

interface RequestContext {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly url: URL;
  readonly body: unknown;
  readonly user: UserRecord | null;
  readonly token: string | null;
}

type Handler = (context: RequestContext, params: readonly string[]) => unknown | Promise<unknown>;

interface Route {
  readonly method: string;
  readonly pattern: RegExp;
  readonly handler: Handler;
  readonly auth: boolean;
}

function jsonBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('BODY_INVALID', 'Expected a JSON object body.');
  }
  return body as Record<string, unknown>;
}

export function createApp(options: AppOptions = {}): App {
  const catalog = options.catalog ?? CONTENT_CATALOG;
  const storePath = options.storePath ?? `${process.cwd()}/data/db.json`;
  const store = new JsonStore(storePath, catalog, options.seed ?? true);
  const now = options.now ?? (() => new Date().toISOString());
  const runs = new RunManager(store, catalog, {
    seedFactory: options.seedFactory,
    runIdFactory: options.runIdFactory,
    now,
  });
  const rateBuckets = new Map<string, number[]>();
  const loginBuckets = new Map<string, number[]>();
  const routes: Route[] = [];

  const route = (method: string, pattern: RegExp, handler: Handler, auth = false): void => {
    routes.push({ method, pattern, handler, auth });
  };

  const accounts = new Accounts(
    store,
    catalog,
    now,
    options.demoAuth ?? false,
    options.userIdFactory,
  );
  const authUser = (token: string | null): UserRecord | null => accounts.user(token);

  // ---- public ----
  route('GET', /^\/api\/health$/, () => ({
    ok: true,
    demoAuth: options.demoAuth ?? false,
    catalogHash: catalog.catalogHash,
    version: catalog.version,
    combatRulesetVersion: catalog.combatRulesetVersion,
    simulationVersion: SIMULATION_VERSION,
  }));
  route('GET', /^\/api\/users$/, () =>
    Object.values(store.data().users).map(({ id, displayName }) => ({ id, displayName })),
  );
  route('POST', /^\/api\/auth\/login$/, (c) => accounts.login(jsonBody(c.body)));
  route('POST', /^\/api\/auth\/register$/, (c) => accounts.register(jsonBody(c.body)));
  route(
    'POST',
    /^\/api\/auth\/logout$/,
    (c) => {
      accounts.logout(c.token);
      return { ok: true };
    },
    true,
  );
  route('GET', /^\/api\/catalogs\/([a-f0-9]+)$/, (_c, p) => {
    const content = store.data().catalogs[p[0]!];
    if (!content)
      throw notFound(
        'Каталог ревизии отсутствует. Выберите новую ревизию или восстановите исходный каталог из резервной копии.',
      );
    return content;
  });
  route('GET', /^\/api\/hero$/, (c) => ensureHero(store, c.user!, catalog), true);
  route(
    'PUT',
    /^\/api\/hero\/build$/,
    (c) => saveHeroBuild(store, c.user!, catalog, jsonBody(c.body).build as never),
    true,
  );
  route('GET', /^\/api\/atlas$/, () => atlas(store));
  route('GET', /^\/api\/dungeons\/([a-z0-9._-]+)$/, (context, params) => {
    const id = params[0]!;
    const dungeon = store.data().dungeons[id];
    if (!dungeon || dungeon.unlisted) throw notFound('Dungeon not found');
    const requested = context.url.searchParams.get('revision');
    if (
      requested !== null &&
      (!/^[1-9]\d*$/.test(requested) || !Number.isSafeInteger(Number(requested)))
    )
      throw badRequest('REVISION_INVALID', 'revision must be a positive integer');
    const revision =
      store.data().revisions[
        revisionKey(id, requested === null ? dungeon.currentRevision : Number(requested))
      ];
    if (!revision) throw notFound('Dungeon not found');
    const author = store.data().users[revision.definition.authorId];
    return {
      summary: summaryOf(
        revision,
        author?.displayName ?? revision.definition.authorId,
        store.data().catalogs[revision.catalogHash],
      ),
      definition: revision.definition,
      catalogHash: revision.catalogHash,
      simulationVersion: revision.simulationVersion,
      diagnostics: [],
      publishedRevisions: [...dungeon.revisions].sort((a, b) => b - a),
    };
  });
  route('GET', /^\/api\/dungeons\/([a-z0-9._-]+)\/revisions\/(\d+)$/, (_context, params) => {
    const record = store.data().revisions[revisionKey(params[0]!, Number(params[1]))];
    if (!record || store.data().dungeons[params[0]!]?.unlisted)
      throw notFound('Revision not found');
    return {
      dungeonId: record.dungeonId,
      revision: record.revision,
      revisionHash: record.revisionHash,
      catalogHash: record.catalogHash,
      simulationVersion: record.simulationVersion,
      publishedAt: record.publishedAt,
      definition: record.definition,
    };
  });
  route('GET', /^\/api\/creators\/([A-Za-z0-9_]+)\/stats$/, (_context, params) =>
    creatorStats(store, params[0]!),
  );
  route('GET', /^\/api\/leaderboards$/, () => leaderboards(store));

  // ---- authenticated ----
  route('GET', /^\/api\/me$/, (context) => ({ user: publicUser(context.user!) }), true);
  route('GET', /^\/api\/profile$/, (context) => profile(store, context.user!), true);
  route(
    'GET',
    /^\/api\/drafts$/,
    (context) =>
      Object.values(store.data().drafts)
        .filter((draft) => draft.authorId === context.user!.id)
        .map(draftToDto),
    true,
  );
  route(
    'POST',
    /^\/api\/drafts$/,
    (context) => {
      const body = jsonBody(context.body);
      const draft = createDraft(
        store,
        catalog,
        context.user!,
        {
          sourceDungeonId:
            typeof body.sourceDungeonId === 'string' ? body.sourceDungeonId : undefined,
          title: typeof body.title === 'string' ? body.title : undefined,
        },
        now,
      );
      return draftToDto(draft);
    },
    true,
  );
  route(
    'GET',
    /^\/api\/drafts\/([a-z0-9._-]+)$/,
    (context, params) => {
      const draft = loadOwnDraft(store, context.user!.id, params[0]!);
      return draftToDto(draft);
    },
    true,
  );
  route(
    'PUT',
    /^\/api\/drafts\/([a-z0-9._-]+)$/,
    (context, params) => {
      const body = jsonBody(context.body);
      const saved = saveDraftDefinition(
        store,
        catalog,
        context.user!,
        params[0]!,
        body.definition,
        now,
      );
      return {
        draft: draftToDto(saved.draft),
        valid: saved.validation.valid,
        diagnostics: saved.validation.diagnostics,
      };
    },
    true,
  );
  route(
    'POST',
    /^\/api\/drafts\/([a-z0-9._-]+)\/validate$/,
    (context, params) => validateDraft(store, catalog, context.user!, params[0]!),
    true,
  );
  route(
    'POST',
    /^\/api\/drafts\/([a-z0-9._-]+)\/playtest$/,
    (context, params) => {
      const body = jsonBody(context.body);
      if (typeof body.draftHash !== 'string') {
        throw badRequest('DRAFT_HASH_REQUIRED', 'draftHash is required');
      }
      const registered = registerPlaytest(
        store,
        catalog,
        context.user!,
        params[0]!,
        body.draftHash,
        now,
      );
      return {
        ...registered,
        run: runs.startPlaytest(context.user!, params[0]!, body.draftHash, body.build as never),
      };
    },
    true,
  );
  route(
    'POST',
    /^\/api\/drafts\/([a-z0-9._-]+)\/publish$/,
    (context, params) => {
      const body = jsonBody(context.body);
      if (typeof body.playtestHash !== 'string') {
        throw badRequest('PLAYTEST_HASH_REQUIRED', 'playtestHash is required');
      }
      return publishDraft(store, catalog, context.user!, params[0]!, body.playtestHash, now);
    },
    true,
  );
  route(
    'POST',
    /^\/api\/dungeons\/([a-z0-9._-]+)\/ratings$/,
    (context, params) => {
      const body = jsonBody(context.body);
      const stars = body.stars;
      if (!Number.isInteger(stars) || (stars as number) < 1 || (stars as number) > 5) {
        throw badRequest('RATING_RANGE', 'stars must be an integer 1..5');
      }
      const dungeon = store.data().dungeons[params[0]!];
      if (!dungeon) throw notFound('Dungeon not found');
      if (dungeon.authorId === context.user!.id) {
        throw forbidden('Authors cannot rate their own dungeon.');
      }
      if (!store.data().heroes[context.user!.id]?.completedDungeons.includes(dungeon.id))
        throw forbidden('Complete the map before rating it.');
      const key = revisionKey(dungeon.id, dungeon.currentRevision);
      const revision = store.data().revisions[key];
      if (!revision) throw notFound('Revision not found');
      store.transaction((db) => {
        db.revisions[key]!.ratings[context.user!.id] = {
          userId: context.user!.id,
          stars: stars as number,
          at: now(),
        };
      });
      const updated = ratingAverage(store.data().revisions[key]!.ratings);
      const response: RateDungeonResponse = {
        dungeonId: dungeon.id,
        ratingAverage: updated.average,
        ratingCount: updated.count,
      };
      return response;
    },
    true,
  );
  route(
    'POST',
    /^\/api\/runs$/,
    (context) => {
      const body = jsonBody(context.body);
      if (typeof body.dungeonId !== 'string')
        throw badRequest('DUNGEON_ID_REQUIRED', 'dungeonId is required');
      const revision = body.revision === undefined ? undefined : Number(body.revision);
      if (revision !== undefined && !Number.isInteger(revision)) {
        throw badRequest('REVISION_INVALID', 'revision must be an integer');
      }
      const response: StartRunResponse = runs.start(
        context.user!,
        body.dungeonId,
        revision,
        body.build as never,
        typeof body.chainId === 'string' ? body.chainId : undefined,
      );
      return response;
    },
    true,
  );
  route(
    'POST',
    /^\/api\/runs\/([A-Za-z0-9_]+)\/step$/,
    (context, params) => {
      const body = jsonBody(context.body);
      return runs.step(context.user!, params[0]!, {
        expectedTick: body.expectedTick as number,
        steps: body.steps as number,
        commands: Array.isArray(body.commands) ? (body.commands as never[]) : [],
      });
    },
    true,
  );
  route(
    'GET',
    /^\/api\/runs\/([A-Za-z0-9_]+)$/,
    (context, params) => {
      const response: RunStatusResponse = runs.status(context.user!, params[0]!);
      return response;
    },
    true,
  );
  route(
    'POST',
    /^\/api\/runs\/([A-Za-z0-9_]+)\/abandon$/,
    (context, params) => {
      runs.abandon(context.user!, params[0]!);
      return { ok: true };
    },
    true,
  );

  installPlatform(route, store, catalog, now);
  const server = createServer(async (request, response) => {
    const started = Date.now();
    const origin = options.corsOrigin ?? '*';
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }
    try {
      const tokenHeader = request.headers.authorization ?? '';
      const token = tokenHeader.startsWith('Bearer ') ? tokenHeader.slice(7) : null;
      const bucketKey = token ?? request.socket.remoteAddress ?? 'anon';
      const bucket = rateBuckets.get(bucketKey) ?? [];
      const cutoff = started - RATE_WINDOW_MS;
      while (bucket.length > 0 && bucket[0]! < cutoff) bucket.shift();
      bucket.push(started);
      rateBuckets.set(bucketKey, bucket);
      if (bucket.length > (options.rateLimit ?? RATE_LIMIT)) {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many requests; slow down.');
      }

      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname.startsWith('/api/auth/') && url.pathname !== '/api/auth/logout') {
        const ip = request.socket.remoteAddress ?? 'unknown';
        const attempts = (loginBuckets.get(ip) ?? []).filter((t) => started - t < 60_000);
        if (attempts.length >= 12)
          throw new HttpError(429, 'LOGIN_RATE_LIMIT', 'Wait a minute before trying again.');
        attempts.push(started);
        loginBuckets.set(ip, attempts);
      }
      if (rateBuckets.size > 5000)
        for (const [key, values] of rateBuckets)
          if (!values.length || values.at(-1)! < cutoff) rateBuckets.delete(key);

      const match = routes.find(
        (candidate) => candidate.method === request.method && candidate.pattern.test(url.pathname),
      );
      if (!match) throw notFound(`No route for ${request.method} ${url.pathname}`);
      const params = url.pathname.match(match.pattern)?.slice(1) ?? [];
      const user = authUser(token);
      if (match.auth && !user) throw unauthorized();

      let body: unknown;
      if (request.method === 'POST' || request.method === 'PUT') {
        body = await readJsonBody(request);
      }
      const result = await match.handler({ request, response, url, body, user, token }, params);
      writeJson(response, 200, result ?? { ok: true });
    } catch (error) {
      if (error instanceof HttpError) {
        writeJson(response, error.status, {
          error: { code: error.code, message: error.message, details: error.details },
        });
      } else if (error instanceof SyntaxError) {
        writeJson(response, 400, {
          error: { code: 'JSON_INVALID', message: 'Request body is not valid JSON.' },
        });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        // eslint-disable-next-line no-console
        console.error('[api] unhandled error', error);
        writeJson(response, 500, {
          error: { code: 'INTERNAL', message: 'Internal server error', details: message },
        });
      }
    }
  });

  return {
    context: { store, runs, catalog },
    server,
    listen(port: number, host = '127.0.0.1') {
      return new Promise<number>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const address = server.address();
          if (typeof address === 'object' && address) resolve(address.port);
          else reject(new Error('Failed to bind server port'));
        });
      });
    },
    close() {
      runs.dispose();
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  if (response.writableEnded) return;
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(payload);
}

function readJsonBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 256 KiB.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(badRequest('JSON_INVALID', 'Invalid JSON body.'));
      }
    });
    request.on('error', reject);
  });
}

export { revisionKey };
export type { DungeonDefinitionV1, PublishedRevisionRecord };
