import { randomUUID } from 'node:crypto';
import { validateCombat } from './dynamic-validation';
import {
  SIMULATION_VERSION,
  hashData,
  type ContentCatalog,
  type AuthorChain,
} from '@arpg/game-domain';
import { validateDungeon } from '@arpg/game-dungeon';
import { ensureHero } from './accounts';
import { badRequest, forbidden, notFound, conflict } from './errors';
import type { JsonStore, UserRecord } from './store';
type Context = { body: unknown; user: UserRecord | null; url: URL };
type Route = (
  method: string,
  pattern: RegExp,
  handler: (c: Context, p: readonly string[]) => unknown,
  auth?: boolean,
) => void;
const object = (v: unknown) => {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw badRequest('BODY_INVALID', 'Expected an object.');
  return v as Record<string, unknown>;
};
export function installPlatform(
  route: Route,
  store: JsonStore,
  catalog: ContentCatalog,
  now: () => string,
) {
  route('GET', /^\/api\/chains$/, () =>
    Object.values(store.data().chains).filter((c) =>
      c.dungeonIds.every((id) => store.data().dungeons[id] && !store.data().dungeons[id]!.unlisted),
    ),
  );
  route(
    'POST',
    /^\/api\/chains$/,
    (c) => {
      const body = object(c.body),
        ids = body.dungeonIds,
        title = typeof body.title === 'string' ? body.title.trim() : '';
      if (
        !Array.isArray(ids) ||
        ids.length < 2 ||
        ids.length > 12 ||
        new Set(ids).size !== ids.length ||
        ids.some(
          (id) => typeof id !== 'string' || store.data().dungeons[id]?.authorId !== c.user!.id,
        ) ||
        title.length < 2 ||
        title.length > 80
      )
        throw badRequest(
          'CHAIN_INVALID',
          'Choose 2–12 different published maps you own and a title.',
        );
      if (
        Object.values(store.data().chains).filter((chain) => chain.authorId === c.user!.id)
          .length >= 20
      )
        throw conflict('CHAIN_LIMIT', 'Maximum 20 chains per author.');
      const chain: AuthorChain = {
        id: `chain_${randomUUID().replaceAll('-', '')}`,
        authorId: c.user!.id,
        title,
        dungeonIds: ids as string[],
        publishedAt: now(),
      };
      store.transaction((db) => {
        db.chains[chain.id] = chain;
      });
      return chain;
    },
    true,
  );
  route(
    'POST',
    /^\/api\/dungeons\/([a-z0-9._-]+)\/reports$/,
    (c, p) => {
      const dungeon = store.data().dungeons[p[0]!];
      if (!dungeon) throw notFound();
      const reason = object(c.body).reason;
      if (typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 1000)
        throw badRequest('REPORT_REASON', 'Describe the issue in 10–1000 characters.');
      if (
        Object.values(store.data().reports).filter(
          (r) => r.userId === c.user!.id && r.status === 'open',
        ).length >= 5
      )
        throw conflict('REPORT_LIMIT', 'Maximum five open reports.');
      const id = `report_${randomUUID().replaceAll('-', '')}`;
      store.transaction((db) => {
        db.reports[id] = {
          id,
          dungeonId: dungeon.id,
          userId: c.user!.id,
          reason: reason.trim(),
          status: 'open',
          at: now(),
        };
      });
      return { id };
    },
    true,
  );
  route(
    'GET',
    /^\/api\/moderation$/,
    (c) => {
      if (c.user!.role !== 'moderator') throw forbidden();
      return Object.values(store.data().reports);
    },
    true,
  );
  route(
    'POST',
    /^\/api\/moderation\/(report_[a-z0-9]+)$/,
    (c, p) => {
      if (c.user!.role !== 'moderator') throw forbidden();
      const report = store.data().reports[p[0]!];
      if (!report) throw notFound();
      const action = object(c.body).action;
      if (!['unlist', 'restore', 'dismiss'].includes(String(action)))
        throw badRequest('DECISION_INVALID', 'Choose unlist, restore or dismiss.');
      store.transaction((db) => {
        const dungeon = db.dungeons[report.dungeonId];
        if (dungeon && action !== 'dismiss') dungeon.unlisted = action === 'unlist';
        report.status = 'resolved';
        report.decision = String(action);
      });
      return { ok: true };
    },
    true,
  );
  route(
    'PUT',
    /^\/api\/hero\/cosmetic$/,
    (c) => {
      const id = object(c.body).cosmeticId;
      if (
        id !== null &&
        (typeof id !== 'string' ||
          !Object.values(store.data().rewards).some(
            (r) => r.userId === c.user!.id && r.cosmeticId === id,
          ))
      )
        throw forbidden('This cosmetic is not owned.');
      ensureHero(store, c.user!, catalog);
      store.transaction((db) => {
        db.heroes[c.user!.id]!.equippedCosmetic = id === null ? undefined : (id as string);
      });
      return { ok: true };
    },
    true,
  );
  const validating = new Set<string>();
  route(
    'POST',
    /^\/api\/drafts\/([a-z0-9._-]+)\/combat-validation$/,
    async (c, p) => {
      const draft = store.data().drafts[p[0]!];
      if (!draft || draft.authorId !== c.user!.id) throw forbidden();
      const staticResult = validateDungeon(draft.definition, catalog);
      if (!staticResult.valid)
        throw badRequest('DRAFT_INVALID', 'Fix static errors first.', staticResult.diagnostics);
      const hash = hashData(draft.definition),
        key = `${hash}:${catalog.catalogHash}:${SIMULATION_VERSION}`;
      if (store.data().assessments[key]) return store.data().assessments[key];
      if (validating.has(c.user!.id))
        throw conflict('VALIDATION_BUSY', 'A combat check is already running.');
      validating.add(c.user!.id);
      try {
        const trials = await validateCombat(structuredClone(draft.definition), catalog);
        const assessment = {
          draftHash: hash,
          catalogHash: catalog.catalogHash,
          trials,
          valid: trials.every(
            (t) => t.peakActors <= 26 && t.peakProjectiles <= 220 && t.peakZones <= 24,
          ),
          confidence: 'simulated',
          at: now(),
        };
        store.transaction((db) => {
          db.assessments[key] = assessment;
        });
        return assessment;
      } finally {
        validating.delete(c.user!.id);
      }
    },
    true,
  );
}
