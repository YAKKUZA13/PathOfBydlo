import { useEffect, useState } from 'react';
import {
  defaultBuildFor,
  validateBuild,
  xpForLevel,
  type HeroProgression,
  type PlayerBuildV1,
} from '@arpg/game-domain';
import { api, type ProfileResponse } from '../api';
import type { Session } from '../App';
import { CATALOG } from '../content';
import { HeroPortrait } from '../components/TouchArtwork';
import { HeroEquipment } from '../components/hero/HeroEquipment';
import { HeroSkills } from '../components/hero/HeroSkills';
import { HeroPassives } from '../components/hero/HeroPassives';
import { HeroAuthorTools, type AuthorTab } from '../components/hero/HeroAuthorTools';
import { SigilArt } from '../components/hero/HeroArt';
import { classes, getStats, number, spentPoints } from '../components/hero/hero-model';
import './Hero.css';

const heroTabs = [
  ['equipment', 'Снаряжение'],
  ['skills', 'Навыки'],
  ['passives', 'Пассивы'],
  ['collection', 'Коллекция'],
] as const;
type HeroTab = (typeof heroTabs)[number][0];
type Tab = HeroTab | AuthorTab;

export function ProfileView({ session }: { session: Session | null }) {
  if (!session)
    return (
      <section className="empty-state">
        <h1>Герой</h1>
        <p>Войдите, чтобы сохранять навыки, экипировку и прогресс.</p>
        <a className="button primary" href="#/login?returnTo=/profile">
          Войти
        </a>
      </section>
    );
  return <HeroPage key={session.user.id} session={session} />;
}

function HeroPage({ session }: { session: Session }) {
  const [hero, setHero] = useState<HeroProgression | null>(null);
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [classId, setClass] = useState('witch');
  const [drafts, setDrafts] = useState<Partial<Record<string, PlayerBuildV1>>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<Tab>('equipment');
  const [saving, setSaving] = useState(false);
  const [cosmeticBusy, setCosmeticBusy] = useState(false);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    let current = true;
    Promise.all([api.hero(), api.profile()])
      .then(([hero, profile]) => {
        if (!current) return;
        setHero(hero);
        setProfile(profile);
      })
      .catch((e) => {
        if (current) setError(String(e));
      });
    return () => {
      current = false;
    };
  }, [request]);

  if (!hero || !profile)
    return (
      <section className="empty-state">
        <h1>Герой</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              onClick={() => {
                setError('');
                setRequest((value) => value + 1);
              }}
            >
              Повторить
            </button>
          </>
        ) : (
          <p role="status">Загрузка…</p>
        )}
      </section>
    );

  const moderator = session.user.role === 'moderator';
  const authorTabs: readonly (readonly [AuthorTab, string])[] = [
    ['maps', 'Мои карты'],
    ['chains', 'Цепочки'],
    ...(moderator ? [['moderation', 'Жалобы'] as const] : []),
  ];
  const authorTab = authorTabs.find(([id]) => id === tab)?.[0];
  const editing = tab === 'equipment' || tab === 'skills' || tab === 'passives';
  const saved = hero.builds[classId] ?? { ...defaultBuildFor(CATALOG, classId), level: hero.level };
  const build = drafts[classId] ?? saved;
  const invalid = validateBuild(CATALOG, build).filter((d) => d.severity === 'error');
  const stats = invalid.length ? null : getStats(build);
  const dirty = !!drafts[classId];
  const levelFloor = xpForLevel(hero.level);
  const levelSpan = xpForLevel(Math.min(50, hero.level + 1)) - levelFloor;
  const xp = hero.level < 50 ? Math.max(0, Math.min(levelSpan, hero.xp - levelFloor)) : 0;

  const update = (patch: Partial<PlayerBuildV1>) => {
    setDrafts((previous) => ({
      ...previous,
      [classId]: { ...(previous[classId] ?? saved), ...patch },
    }));
    setNotice('');
  };
  const chooseTab = (next: Tab) => {
    setTab(next);
    setError('');
    setNotice('');
  };
  const save = async () => {
    if (saving || invalid.length) return;
    setSaving(true);
    setError('');
    try {
      const updated = await api.saveBuild(build);
      setHero(
        (current) =>
          current && { ...current, builds: { ...current.builds, [build.classId]: updated } },
      );
      setDrafts((previous) =>
        previous[build.classId] === build ? { ...previous, [build.classId]: undefined } : previous,
      );
      setNotice(
        `Набор «${classes[build.classId] ?? build.classId}» сохранён для следующего рейтингового забега.`,
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };
  const equipCosmetic = async (id: string | null) => {
    if (cosmeticBusy) return;
    setCosmeticBusy(true);
    setError('');
    try {
      await api.equipCosmetic(id);
      setHero((current) => current && { ...current, equippedCosmetic: id ?? undefined });
      setNotice(id ? 'Украшение выбрано.' : 'Украшение снято.');
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setCosmeticBusy(false);
    }
  };

  return (
    <section className="hero-page">
      <header className="hero-page-head">
        <div>
          <h1>Герой</h1>
          <p>
            {session.user.displayName} <span>· Уровень {hero.level}</span>
          </p>
        </div>
        <div className="hero-xp">
          {levelSpan ? (
            <>
              <span>До уровня {hero.level + 1}</span>
              <progress aria-label="Опыт до следующего уровня" value={xp} max={levelSpan} />
              <small>
                {number.format(xp)} / {number.format(levelSpan)} опыта
              </small>
            </>
          ) : (
            <span>Максимальный уровень</span>
          )}
        </div>
        <a className="button hero-atlas-link" href="#/atlas">
          В атлас <span aria-hidden="true">↗</span>
        </a>
      </header>

      <div className="hero-navigation">
        <div
          className="hero-nav"
          role="tablist"
          aria-label="Разделы героя"
          onKeyDown={(e) => {
            if (
              e.key !== 'ArrowLeft' &&
              e.key !== 'ArrowRight' &&
              e.key !== 'Home' &&
              e.key !== 'End'
            )
              return;
            const current = heroTabs.findIndex(([id]) => id === tab);
            const index =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? heroTabs.length - 1
                  : (current + (e.key === 'ArrowLeft' ? -1 : 1) + heroTabs.length) %
                    heroTabs.length;
            const id = heroTabs[index]![0];
            e.preventDefault();
            chooseTab(id);
            e.currentTarget.querySelector<HTMLButtonElement>(`#hero-tab-${id}`)?.focus();
          }}
        >
          {heroTabs.map(([id, label], index) => (
            <button
              role="tab"
              key={id}
              id={`hero-tab-${id}`}
              aria-controls={`hero-panel-${id}`}
              aria-selected={tab === id}
              tabIndex={tab === id || (authorTab && index === 0) ? 0 : -1}
              onClick={() => chooseTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <details className="hero-author-nav">
          <summary>{authorTabs.find(([id]) => id === tab)?.[1] ?? 'Карты автора'}</summary>
          <div>
            {authorTabs.map(([id, label]) => (
              <button
                key={id}
                aria-current={tab === id || undefined}
                onClick={(e) => {
                  e.currentTarget.closest('details')?.removeAttribute('open');
                  chooseTab(id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </details>
      </div>

      {editing && (
        <div className="hero-classes" role="group" aria-label="Класс героя">
          {Object.values(CATALOG.classes).map((cls) => (
            <button
              key={cls.id}
              className={cls.id}
              aria-pressed={classId === cls.id}
              onClick={() => {
                setClass(cls.id);
                setError('');
                setNotice('');
              }}
            >
              <HeroPortrait classId={cls.id} />
              <span>
                {classes[cls.id] ?? cls.title}
                {drafts[cls.id] && (
                  <span aria-label="Есть несохранённые изменения" className="hero-dirty-dot" />
                )}
              </span>
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <div
        role={authorTab ? undefined : 'tabpanel'}
        id={`hero-panel-${tab}`}
        aria-labelledby={authorTab ? undefined : `hero-tab-${tab}`}
      >
        {tab === 'equipment' && (
          <HeroEquipment key={classId} hero={hero} build={build} stats={stats} update={update} />
        )}
        {tab === 'skills' && (
          <HeroSkills key={classId} build={build} stats={stats} update={update} />
        )}
        {tab === 'passives' && <HeroPassives key={classId} build={build} update={update} />}
        {tab === 'collection' && (
          <div className="hero-collection">
            <section className="hero-box">
              <div className="hero-section-head">
                <h2>Украшения</h2>
                {hero.equippedCosmetic && (
                  <button disabled={cosmeticBusy} onClick={() => void equipCosmetic(null)}>
                    Снять
                  </button>
                )}
              </div>
              <div className="hero-collection-grid">
                {profile.rewards.map((reward) => (
                  <button
                    key={reward.rewardId + reward.grantedAt}
                    aria-pressed={hero.equippedCosmetic === reward.cosmeticId}
                    disabled={cosmeticBusy || hero.equippedCosmetic === reward.cosmeticId}
                    onClick={() => void equipCosmetic(reward.cosmeticId)}
                  >
                    <SigilArt name="star" />
                    <span>{reward.title}</span>
                    <small>
                      {hero.equippedCosmetic === reward.cosmeticId ? 'Выбрано' : 'Использовать'}
                    </small>
                  </button>
                ))}
              </div>
              {!profile.rewards.length && (
                <p className="hero-muted">Украшения выдаются за первые прохождения.</p>
              )}
            </section>
            <section className="hero-box">
              <div className="hero-section-head">
                <h2>Ключи авторов</h2>
                <span>{hero.keys.length}</span>
              </div>
              <div className="hero-collection-grid">
                {hero.keys.map((key) => (
                  <div key={key}>
                    <SigilArt name="key" />
                    <span>{key.replace('author-key:', '')}</span>
                  </div>
                ))}
              </div>
              {!hero.keys.length && (
                <p className="hero-muted">Первые прохождения открывают шаги авторских цепочек.</p>
              )}
            </section>
          </div>
        )}
        <HeroAuthorTools
          tab={authorTab}
          profile={profile}
          moderator={moderator}
          setError={setError}
          setNotice={setNotice}
        />
      </div>

      {editing && (
        <div className={`hero-savebar ${dirty ? 'has-changes' : ''}`}>
          <div>
            <strong>{dirty ? 'Есть изменения' : 'Набор сохранён'}</strong>
            <span>Свободно очков: {hero.level * 2 - spentPoints(build)}</span>
          </div>
          {invalid.length > 0 && (
            <details>
              <summary>Исправить набор</summary>
              <ul>
                {invalid.map((d, i) => (
                  <li key={i}>{d.message}</li>
                ))}
              </ul>
            </details>
          )}
          <button
            className="primary"
            disabled={saving || invalid.length > 0}
            onClick={() => void save()}
          >
            {saving ? 'Сохранение…' : 'Сохранить героя'}
          </button>
        </div>
      )}
    </section>
  );
}
