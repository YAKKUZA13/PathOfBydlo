import type { PlayMode } from './views/Play';

export function atlasLink(id: string): string {
  return `#/atlas?node=${encodeURIComponent(id)}`;
}

export function dungeonLink(id: string, revision?: number): string {
  return `#/dungeon/${encodeURIComponent(id)}${revision === undefined ? '' : `?revision=${revision}`}`;
}

export function playLink(id: string, mode: PlayMode, revision: number, classId?: string): string {
  const query = new URLSearchParams({ mode, revision: String(revision) });
  if (classId) query.set('class', classId);
  return `#/play/${encodeURIComponent(id)}?${query}`;
}

export function loginLink(target: string): string {
  return `#/login?returnTo=${encodeURIComponent(target.replace(/^#/, ''))}`;
}
