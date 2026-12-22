import { useCallback, useEffect, useState } from 'react';
import type { UserDto } from '@arpg/game-protocol';
import { api, getToken, setToken } from './api';
import { Login } from './views/Login';
import { Atlas } from './views/Atlas';
import { DungeonView } from './views/Dungeon';
import { PlayView, type PlayMode } from './views/Play';
import { EditorView } from './views/Editor';
import { ProfileView } from './views/Profile';
import { LeaderboardView } from './views/Leaderboard';
import { SettingsView } from './views/Settings';
import { Expedition } from './views/Expedition';
import { EXPEDITION_THEMES, type ExpeditionTheme } from '@arpg/game-dungeon';

export type Route =
  | { name: 'atlas'; node?: string }
  | { name: 'dungeon'; id: string; revision?: number }
  | {
      name: 'play';
      id: string;
      mode: PlayMode;
      classId: string;
      revision?: number;
      expeditionSeed?: number;
      expeditionTheme?: ExpeditionTheme;
    }
  | { name: 'expedition' }
  | { name: 'editor'; id?: string }
  | { name: 'profile' }
  | { name: 'leaderboard' }
  | { name: 'login' }
  | { name: 'settings' };

export interface Session {
  token: string;
  user: UserDto;
}

function parseRoute(hash: string): Route {
  const clean = hash.replace(/^#\/?/, '');
  const [path = '', query = ''] = clean.split('?');
  const segments = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  const rawRevision = params.get('revision');
  const revision =
    rawRevision && /^[1-9]\d*$/.test(rawRevision) && Number.isSafeInteger(Number(rawRevision))
      ? Number(rawRevision)
      : undefined;
  if (segments.length === 0) return { name: 'atlas' };
  if (segments[0] === 'dungeon' && segments[1])
    return { name: 'dungeon', id: decodeURIComponent(segments[1]), revision };
  if (segments[0] === 'expedition') {
    const seed = segments[1] && /^\d+$/.test(segments[1]) ? Number(segments[1]) : undefined;
    if (seed === undefined || seed > 0xffffffff) return { name: 'expedition' };
    const theme = params.get('theme');
    return {
      name: 'play',
      id: 'expedition',
      mode: 'sandbox',
      classId: params.get('class') ?? 'witch',
      revision,
      expeditionSeed: seed,
      expeditionTheme:
        theme && Object.hasOwn(EXPEDITION_THEMES, theme) ? (theme as ExpeditionTheme) : undefined,
    };
  }
  if (segments[0] === 'play' && segments[1]) {
    const mode =
      params.get('mode') === 'ranked'
        ? 'ranked'
        : params.get('mode') === 'playtest'
          ? 'playtest'
          : 'sandbox';
    return {
      name: 'play',
      id: decodeURIComponent(segments[1]),
      revision,
      mode: mode as PlayMode,
      classId: params.get('class') ?? 'witch',
    };
  }
  if (segments[0] === 'editor')
    return { name: 'editor', id: segments[1] ? decodeURIComponent(segments[1]) : undefined };
  if (segments[0] === 'profile') return { name: 'profile' };
  if (segments[0] === 'leaderboard') return { name: 'leaderboard' };
  if (segments[0] === 'settings') return { name: 'settings' };
  if (segments[0] === 'login') return { name: 'login' };
  return { name: 'atlas', node: params.get('node') || undefined };
}

export function navigate(path: string): void {
  window.location.hash = path.startsWith('#') ? path : `#${path}`;
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));

  useEffect(() => {
    const onHash = (): void => {
      setRoute(parseRoute(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    api
      .me()
      .then(({ user }) => {
        if (!cancelled) setSession({ token, user });
      })
      .catch(() => {
        if (!cancelled) setToken(null);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const onLogin = useCallback((next: Session) => {
    setToken(next.token);
    setSession(next);
    const returnTo = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('returnTo');
    navigate(returnTo?.startsWith('/') ? returnTo : '/atlas');
  }, []);

  const logout = useCallback(() => {
    void api.logout().catch(() => undefined);
    setToken(null);
    setSession(null);
    navigate('/atlas');
  }, []);

  if (checking) {
    return (
      <div className="boot-screen">
        <div className="boot-sigil" />
        <p className="mono">Загрузка атласа…</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Header route={route} session={session} onLogout={logout} />
      <main className="app-main">
        {route.name === 'settings' && <SettingsView />}
        {route.name === 'login' && <Login onLogin={onLogin} />}
        {route.name === 'atlas' && (
          <Atlas key={route.node ?? ''} session={session} initialNode={route.node} />
        )}
        {route.name === 'expedition' && <Expedition />}
        {route.name === 'leaderboard' && <LeaderboardView session={session} />}
        {route.name === 'dungeon' && (
          <DungeonView session={session} dungeonId={route.id} revision={route.revision} />
        )}
        {route.name === 'play' && (
          <PlayView
            key={location.hash}
            session={session}
            dungeonId={route.id}
            mode={route.mode}
            classId={route.classId}
            revision={route.revision}
            expeditionSeed={route.expeditionSeed}
            expeditionTheme={route.expeditionTheme}
          />
        )}
        {route.name === 'editor' && <EditorView session={session} draftId={route.id} />}
        {route.name === 'profile' && <ProfileView session={session} />}
      </main>
    </div>
  );
}

function Header({
  route,
  session,
  onLogout,
}: {
  route: Route;
  session: Session | null;
  onLogout: () => void;
}) {
  const links = [
    ['atlas', '/atlas', 'Атлас'],
    ['editor', '/editor', 'Редактор'],
    ['profile', '/profile', 'Герой'],
    ['leaderboard', '/leaderboard', 'Рейтинги'],
    ['settings', '/settings', 'Настройки'],
  ];
  return (
    <header className="app-header">
      <a className="brand" href="#/atlas">
        Path of Bydlo
      </a>
      <nav aria-label="Основная навигация">
        {links.map(([name, href, title]) => (
          <a key={name} href={`#${href}`} aria-current={route.name === name ? 'page' : undefined}>
            {title}
          </a>
        ))}
      </nav>
      <div className="account">
        {session ? (
          <>
            <span>{session.user.displayName}</span>
            <button onClick={onLogout}>Выйти</button>
          </>
        ) : (
          <a className="button" href="#/login">
            Войти
          </a>
        )}
      </div>
    </header>
  );
}
