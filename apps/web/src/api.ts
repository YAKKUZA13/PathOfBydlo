import type {
  AtlasResponse,
  AuthResponse,
  CreateDraftRequest,
  CreatorStatsResponse,
  DraftDto,
  DungeonDetailResponse,
  DungeonSummaryDto,
  LeaderboardResponse,
  PlaytestResponse,
  ProfileResponse,
  PublishResponse,
  RateDungeonResponse,
  RunResultDto,
  RunStatusResponse,
  RunStepRequest,
  RunStepResponse,
  SaveDraftResponse,
  StartRunRequest,
  StartRunResponse,
  UserDto,
  ValidateDraftResponse,
} from '@arpg/game-protocol';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
const TOKEN_KEY = 'arpg.token';
type ContentCatalog = import('@arpg/game-domain').ContentCatalog;
const catalogCache = new Map<string, { value: ContentCatalog; bytes: number }>();
const pendingCatalogs = new Map<string, Promise<ContentCatalog>>();
const catalogBudget = 8 * 1024 * 1024;
let catalogBytes = 0;
let catalogGeneration = 0;

let token: string | null = (() => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
})();

export function setToken(value: string | null): void {
  if (value !== token) {
    catalogGeneration++;
    catalogCache.clear();
    pendingCatalogs.clear();
    catalogBytes = 0;
  }
  token = value;
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage may be unavailable; the in-memory token still works.
  }
}

export function getToken(): string | null {
  return token;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    throw new ApiError(
      0,
      'NETWORK',
      `API unreachable. Is the server running on :8787? (${String(error)})`,
    );
  }
  const text = await response.text();
  const parsed = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const payload = parsed as {
      error?: { code?: string; message?: string; details?: unknown };
    } | null;
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'HTTP_ERROR',
      payload?.error?.message ?? `HTTP ${response.status}`,
      payload?.error?.details,
    );
  }
  return parsed as T;
}

function catalog(hash: string): Promise<ContentCatalog> {
  const cached = catalogCache.get(hash);
  if (cached) {
    catalogCache.delete(hash);
    catalogCache.set(hash, cached);
    return Promise.resolve(cached.value);
  }
  const pending = pendingCatalogs.get(hash);
  if (pending) return pending;
  const generation = catalogGeneration;
  const result = request<ContentCatalog>('GET', `/api/catalogs/${encodeURIComponent(hash)}`).then(value => {
    if (value.catalogHash !== hash) throw new ApiError(502, 'CATALOG_HASH', 'Unexpected content catalog revision');
    if (generation !== catalogGeneration) return value;
    const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength;
    if (bytes > catalogBudget) return value;
    while (catalogCache.size >= 4 || catalogBytes + bytes > catalogBudget) {
      const oldest = catalogCache.keys().next().value!;
      catalogBytes -= catalogCache.get(oldest)!.bytes;
      catalogCache.delete(oldest);
    }
    catalogCache.set(hash, { value, bytes });
    catalogBytes += bytes;
    return value;
  }).finally(() => {
    if (pendingCatalogs.get(hash) === result) pendingCatalogs.delete(hash);
  });
  pendingCatalogs.set(hash, result);
  return result;
}

export const api = {
  health: () =>
    request<{ ok: boolean; demoAuth: boolean; catalogHash: string; combatRulesetVersion: string }>(
      'GET',
      '/api/health',
    ),
  register: (username: string, password: string, displayName: string) =>
    request<AuthResponse>('POST', '/api/auth/register', { username, password, displayName }),
  passwordLogin: (username: string, password: string) =>
    request<AuthResponse>('POST', '/api/auth/login', { username, password }),
  logout: () => request('POST', '/api/auth/logout', {}),
  hero: () => request<import('@arpg/game-domain').HeroProgression>('GET', '/api/hero'),
  equipCosmetic: (cosmeticId: string | null) =>
    request('PUT', '/api/hero/cosmetic', { cosmeticId }),
  saveBuild: (build: import('@arpg/game-domain').PlayerBuildV1) =>
    request<import('@arpg/game-domain').PlayerBuildV1>('PUT', '/api/hero/build', { build }),
  catalog,
  chains: () => request<import('@arpg/game-domain').AuthorChain[]>('GET', '/api/chains'),
  createChain: (title: string, dungeonIds: string[]) =>
    request('POST', '/api/chains', { title, dungeonIds }),
  report: (id: string, reason: string) =>
    request('POST', `/api/dungeons/${id}/reports`, { reason }),
  moderation: () =>
    request<{ id: string; dungeonId: string; reason: string; status: string }[]>(
      'GET',
      '/api/moderation',
    ),
  moderate: (id: string, action: string) => request('POST', `/api/moderation/${id}`, { action }),
  combatValidation: (id: string) =>
    request<{
      valid: boolean;
      trials: { classId: string; seed: number; outcome: string; ticks: number }[];
    }>('POST', `/api/drafts/${id}/combat-validation`, {}),
  me: () => request<{ user: UserDto }>('GET', '/api/me'),
  users: () => request<UserDto[]>('GET', '/api/users'),
  login: (userId: string) =>
    request<AuthResponse>('POST', '/api/auth/login', { userId } satisfies { userId: string }),
  atlas: () => request<AtlasResponse>('GET', '/api/atlas'),
  dungeon: (id: string, revision?: number) =>
    request<DungeonDetailResponse>(
      'GET',
      `/api/dungeons/${encodeURIComponent(id)}${revision === undefined ? '' : `?revision=${revision}`}`,
    ),
  revision: (id: string, revision: number) =>
    request<{ definition: unknown; revisionHash: string }>(
      'GET',
      `/api/dungeons/${encodeURIComponent(id)}/revisions/${revision}`,
    ),
  rate: (id: string, stars: number) =>
    request<RateDungeonResponse>('POST', `/api/dungeons/${encodeURIComponent(id)}/ratings`, {
      stars,
    }),
  leaderboards: () => request<LeaderboardResponse>('GET', '/api/leaderboards'),
  creatorStats: (userId: string) =>
    request<CreatorStatsResponse>('GET', `/api/creators/${encodeURIComponent(userId)}/stats`),
  profile: () => request<ProfileResponse>('GET', '/api/profile'),

  startRun: (body: StartRunRequest) => request<StartRunResponse>('POST', '/api/runs', body),
  stepRun: (runId: string, body: RunStepRequest) =>
    request<RunStepResponse>('POST', `/api/runs/${runId}/step`, body),
  runStatus: (runId: string) => request<RunStatusResponse>('GET', `/api/runs/${runId}`),
  abandonRun: (runId: string) => request<{ ok: true }>('POST', `/api/runs/${runId}/abandon`),

  drafts: () => request<DraftDto[]>('GET', '/api/drafts'),
  createDraft: (body: CreateDraftRequest) => request<DraftDto>('POST', '/api/drafts', body),
  getDraft: (id: string) => request<DraftDto>('GET', `/api/drafts/${id}`),
  saveDraft: (id: string, definition: unknown) =>
    request<SaveDraftResponse>('PUT', `/api/drafts/${id}`, { definition }),
  validateDraft: (id: string) =>
    request<ValidateDraftResponse>('POST', `/api/drafts/${id}/validate`, {}),
  playtestDraft: (
    id: string,
    draftHash: string,
    build?: import('@arpg/game-domain').PlayerBuildV1,
  ) => request<PlaytestResponse>('POST', `/api/drafts/${id}/playtest`, { draftHash, build }),
  publishDraft: (id: string, playtestHash: string) =>
    request<PublishResponse>('POST', `/api/drafts/${id}/publish`, { playtestHash }),
};

export type {
  AtlasResponse,
  CreatorStatsResponse,
  DraftDto,
  DungeonSummaryDto,
  LeaderboardResponse,
  ProfileResponse,
  RunResultDto,
  RunStepResponse,
  StartRunResponse,
};
