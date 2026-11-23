import { useEffect, useState } from 'react';
import {
  resolveBuild,
  validateBuild,
  xpForLevel,
  type HeroProgression,
  type PlayerBuildV1,
} from '@arpg/game-domain';
import { api, type ProfileResponse } from '../api';
import type { Session } from '../App';
import { CATALOG } from '../content';
const classNames: Record<string, string> = {
  witch: 'Ведьма',
  druid: 'Друид',
  ranger: 'Дальнобойный боец',
};
export function ProfileView({ session }: { session: Session | null }) {
  const [hero, setHero] = useState<HeroProgression | null>(null),
    [profile, setProfile] = useState<ProfileResponse | null>(null),
    [classId, setClass] = useState('witch'),
    [build, setBuild] = useState<PlayerBuildV1 | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [tab, setTab] = useState('build'),
    [chainTitle, setChainTitle] = useState(''),
    [chainMaps, setChainMaps] = useState<string[]>([]),
    [reports, setReports] = useState<
      { id: string; dungeonId: string; reason: string; status: string }[]
    >([]);
  useEffect(() => {
    if (!session) return;
    Promise.all([api.hero(), api.profile()])
      .then(([h, p]) => {
        setHero(h);
        setProfile(p);
        setBuild(h.builds.witch ?? null);
      })
      .catch((e) => setError(String(e)));
    if (session.user.role === 'moderator')
      api
        .moderation()
        .then(setReports)
        .catch(() => undefined);
  }, [session]);
  if (!session)
    return (
      <section className="empty-state">
        <h1>Герой</h1>
        <p>Войдите, чтобы сохранять навыки, экипировку и прогресс.</p>
        <a className="button primary" href="#/login">
          Войти
        </a>
      </section>
    );
  if (!hero || !build)
    return (
      <section>
        <h1>Герой</h1>
        <p>{error || 'Загрузка…'}</p>
      </section>
    );
  const diagnostics = validateBuild(CATALOG, build),
    errors = diagnostics.filter((d) => d.severity === 'error');
  let stats: ReturnType<typeof resolveBuild> | null = null;
  try {
    stats = resolveBuild(CATALOG, build);
  } catch {}
  const update = (patch: Partial<PlayerBuildV1>) => {
    setBuild({ ...build, ...patch });
    setNotice('');
  };
  const points =
    build.passiveIds.reduce((n, id) => n + (CATALOG.passives[id]?.cost ?? 0), 0) +
    build.modifierIds.reduce((n, id) => n + (CATALOG.modifiers[id]?.budgetCost ?? 0), 0);
  const skills = Object.values(CATALOG.skills).filter(
    (s) =>
      s.slot === 'active' &&
      (s.playerAvailable ||
        Object.values(CATALOG.classes).some((c) => c.defaultSkillIds.includes(s.id))),
  );
  const selectClass = (id: string) => {
    setClass(id);
    setBuild(hero.builds[id]!);
    setNotice('');
  };
  const save = async () => {
    try {
      setError('');
      await api.saveBuild(build);
      setHero(await api.hero());
      setNotice('Герой сохранён. Выбранный набор будет использован в следующем забеге.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <section className="hero-page">
      <div className="page-heading">
        <div>
          <h1>{session.user.displayName}</h1>
          <p className="muted">
            Уровень {hero.level} · {hero.xp} опыта · следующий уровень:{' '}
            {xpForLevel(Math.min(50, hero.level + 1))}
          </p>
        </div>
        <a className="button primary" href="#/atlas">
          Выбрать подземелье
        </a>
      </div>
      <div className="tabs" role="tablist">
        {[
          ['build', 'Навыки и экипировка'],
          ['inventory', 'Инвентарь'],
          ['maps', 'Мои карты'],
          ['chains', 'Цепочки'],
          ...(session.user.role === 'moderator' ? [['moderation', 'Жалобы']] : []),
        ].map(([id, label]) => (
          <button role="tab" aria-selected={tab === id} key={id} onClick={() => setTab(id!)}>
            {label}
          </button>
        ))}
      </div>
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
      {tab === 'build' && (
        <>
          <div className="toolbar">
            <label>
              Класс
              <select value={classId} onChange={(e) => selectClass(e.target.value)}>
                {Object.keys(CATALOG.classes).map((id) => (
                  <option key={id} value={id}>
                    {classNames[id]}
                  </option>
                ))}
              </select>
            </label>
            <span>
              Потрачено очков: {points} / {hero.level * 2}
            </span>
            <button
              className="button primary"
              disabled={errors.length > 0}
              onClick={() => void save()}
            >
              Сохранить героя
            </button>
          </div>
          <div className="hero-layout">
            <section className="panel">
              <h2>Активные навыки</h2>
              <p className="muted">
                Класс не запрещает чужие навыки. Для чужого ресурса нужен Confluence или Beast
                Within.
              </p>
              {([0, 1, 2] as const).map((i) => (
                <label key={i}>
                  Навык {i + 1}
                  <select
                    value={build.skillIds[i]}
                    onChange={(e) => {
                      const ids = [...build.skillIds] as [string, string, string];
                      ids[i] = e.target.value;
                      update({ skillIds: ids });
                    }}
                  >
                    {skills.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <h2>Модификаторы</h2>
              {Object.values(CATALOG.modifiers)
                .filter((m) => m.kind === 'skill')
                .map((m) => (
                  <label className="check-label" key={m.id}>
                    <input
                      type="checkbox"
                      checked={build.modifierIds.includes(m.id)}
                      onChange={(e) =>
                        update({
                          modifierIds: e.target.checked
                            ? [...build.modifierIds, m.id]
                            : build.modifierIds.filter((id) => id !== m.id),
                        })
                      }
                    />
                    {m.title}
                    <small>{m.budgetCost} очк.</small>
                  </label>
                ))}
              <h2>Экипировка</h2>
              {(['weapon', 'armor', 'charm'] as const).map((slot) => (
                <label key={slot}>
                  {{ weapon: 'Оружие', armor: 'Броня', charm: 'Талисман' }[slot]}
                  <select
                    value={
                      (build.equipmentIds ?? []).find((id) => CATALOG.items?.[id]?.slot === slot) ??
                      ''
                    }
                    onChange={(e) =>
                      update({
                        equipmentIds: [
                          ...(build.equipmentIds ?? []).filter(
                            (id) => CATALOG.items?.[id]?.slot !== slot,
                          ),
                          ...(e.target.value ? [e.target.value] : []),
                        ],
                      })
                    }
                  >
                    <option value="">Без предмета</option>
                    {hero.inventory
                      .filter((id) => CATALOG.items?.[id]?.slot === slot)
                      .map((id) => (
                        <option
                          key={id}
                          value={id}
                          disabled={CATALOG.items![id]!.requiredLevel > hero.level}
                        >
                          {CATALOG.items![id]!.title}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              {stats && (
                <dl className="stat-grid">
                  <div>
                    <dt>Здоровье</dt>
                    <dd>{Math.round(stats.stats.maxHp)}</dd>
                  </div>
                  <div>
                    <dt>Мана</dt>
                    <dd>{stats.stats.maxMana}</dd>
                  </div>
                  <div>
                    <dt>Броня</dt>
                    <dd>{stats.stats.armor}</dd>
                  </div>
                  <div>
                    <dt>Щит</dt>
                    <dd>{stats.stats.energyShieldMax}</dd>
                  </div>
                </dl>
              )}
            </section>
            <section className="panel passive-panel">
              <h2>Пассивные навыки</h2>
              <p className="muted">Выбирайте связанные узлы от начального. Сброс бесплатный.</p>
              <div className="passive-scroll">
                <div className="passive-tree">
                  <svg width="600" height="520" aria-hidden="true">
                    {Object.values(CATALOG.passives).flatMap((n) =>
                      n.connections.map((id) => {
                        const to = CATALOG.passives[id];
                        return to ? (
                          <line
                            key={n.id + id}
                            x1={300 + n.position.x * 105}
                            y1={260 + n.position.y * 95}
                            x2={300 + to.position.x * 105}
                            y2={260 + to.position.y * 95}
                          />
                        ) : null;
                      }),
                    )}
                  </svg>
                  {Object.values(CATALOG.passives).map((n) => (
                    <button
                      key={n.id}
                      title={n.description}
                      className={build.passiveIds.includes(n.id) ? 'allocated' : ''}
                      aria-pressed={build.passiveIds.includes(n.id)}
                      style={{ left: 250 + n.position.x * 105, top: 230 + n.position.y * 95 }}
                      onClick={() =>
                        update({
                          passiveIds: build.passiveIds.includes(n.id)
                            ? build.passiveIds.filter((id) => id !== n.id)
                            : [...build.passiveIds, n.id],
                        })
                      }
                    >
                      <strong>{n.title}</strong>
                      <small>{n.cost} очк.</small>
                    </button>
                  ))}
                </div>
              </div>
              <button
                onClick={() =>
                  update({
                    passiveIds: [...CATALOG.classes[classId]!.startingPassiveIds],
                    modifierIds: [],
                  })
                }
              >
                Сбросить пассивы и модификаторы
              </button>
            </section>
          </div>
          {diagnostics.length > 0 && (
            <div className="diagnostics">
              {diagnostics.map((d, i) => (
                <p key={i} className={d.severity === 'error' ? 'error-text' : 'muted'}>
                  {d.message}
                </p>
              ))}
            </div>
          )}
        </>
      )}
      {tab === 'inventory' && (
        <>
          <h2>Предметы</h2>
          <div className="inventory-list">
            {hero.inventory.map((id) => {
              const item = CATALOG.items?.[id];
              return (
                <article className="panel" key={id}>
                  <h3>{item?.title ?? id}</h3>
                  <p>{item?.description}</p>
                  <small>Уровень {item?.requiredLevel ?? 1}</small>
                </article>
              );
            })}
          </div>
          <h2>Ключи авторов</h2>
          <ul>
            {hero.keys.map((key) => (
              <li key={key}>{key}</li>
            ))}
          </ul>
          {!hero.keys.length && (
            <p className="muted">
              Ключ выдаётся за первое прохождение карты и открывает следующий шаг авторской цепочки.
            </p>
          )}
          <h2>Коллекция</h2>
          {hero.equippedCosmetic && (
            <button
              onClick={() =>
                void api
                  .equipCosmetic(null)
                  .then(() => api.hero())
                  .then(setHero)
              }
            >
              Снять украшение
            </button>
          )}
          <ul>
            {profile?.rewards.map((r) => (
              <li key={r.rewardId + r.grantedAt}>
                {r.title}{' '}
                <button
                  disabled={hero.equippedCosmetic === r.cosmeticId}
                  onClick={() =>
                    void api
                      .equipCosmetic(r.cosmeticId)
                      .then(() => api.hero())
                      .then(setHero)
                      .catch((e) => setError(String(e)))
                  }
                >
                  {hero.equippedCosmetic === r.cosmeticId ? 'Выбрано' : 'Использовать'}
                </button>
              </li>
            ))}
          </ul>
          {!profile?.rewards.length && (
            <p className="muted">Здесь появятся награды за первые прохождения.</p>
          )}
        </>
      )}
      {tab === 'maps' && (
        <>
          <h2>Опубликованные карты</h2>
          <div className="map-list">
            {profile?.dungeons.map((d) => (
              <a className="panel" key={d.id} href={`#/dungeon/${d.id}`}>
                <strong>{d.title}</strong>
                <span>
                  {d.uniqueClears} прохождений · версия {d.revision}
                </span>
              </a>
            ))}
          </div>
          <a className="button primary" href="#/editor">
            Открыть редактор
          </a>
        </>
      )}
      {tab === 'chains' && (
        <section className="panel">
          <h2>Новая цепочка</h2>
          <label>
            Название
            <input
              value={chainTitle}
              onChange={(e) => setChainTitle(e.target.value)}
              maxLength={80}
            />
          </label>
          <label>
            Добавить карту
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) setChainMaps([...chainMaps, e.target.value]);
              }}
            >
              <option value="">Выберите свою карту</option>
              {profile?.dungeons
                .filter((d) => !chainMaps.includes(d.id))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
            </select>
          </label>
          <ol>
            {chainMaps.map((id, i) => (
              <li key={id}>
                {profile?.dungeons.find((d) => d.id === id)?.title}
                <button
                  aria-label="Поднять карту"
                  disabled={!i}
                  onClick={() => {
                    const next = [...chainMaps];
                    [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
                    setChainMaps(next);
                  }}
                >
                  ↑
                </button>
                <button onClick={() => setChainMaps(chainMaps.filter((x) => x !== id))}>
                  Убрать
                </button>
              </li>
            ))}
          </ol>
          <button
            className="button primary"
            disabled={chainMaps.length < 2 || chainTitle.trim().length < 2}
            onClick={() =>
              void api
                .createChain(chainTitle, chainMaps)
                .then(() => {
                  setNotice('Цепочка опубликована в атласе.');
                  setChainMaps([]);
                  setChainTitle('');
                })
                .catch((e) => setError(String(e)))
            }
          >
            Опубликовать цепочку
          </button>
        </section>
      )}
      {tab === 'moderation' && (
        <section>
          <h2>Жалобы на карты</h2>
          {reports.map((r) => (
            <article className="panel" key={r.id}>
              <a href={`#/dungeon/${r.dungeonId}`}>{r.dungeonId}</a>
              <p>{r.reason}</p>
              <p>{r.status === 'open' ? 'Ожидает решения' : 'Решена'}</p>
              {[
                ['unlist', 'Скрыть карту'],
                ['restore', 'Восстановить'],
                ['dismiss', 'Отклонить'],
              ].map(([action, label]) => (
                <button
                  key={action}
                  onClick={() =>
                    void api
                      .moderate(r.id, action!)
                      .then(() => api.moderation())
                      .then(setReports)
                      .catch((e) => setError(String(e)))
                  }
                >
                  {label}
                </button>
              ))}
            </article>
          ))}
        </section>
      )}
    </section>
  );
}
