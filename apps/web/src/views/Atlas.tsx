import { useEffect, useState } from 'react';
import { api, type AtlasResponse } from '../api';
import type { AuthorChain } from '@arpg/game-domain';
import type { Session } from '../App';
export const difficultyLabel: Record<string, string> = {
  trivial: 'Лёгкая',
  standard: 'Обычная',
  hard: 'Сложная',
  extreme: 'Очень сложная',
};
export function Atlas({ session }: { session: Session | null }) {
  const [data, setData] = useState<AtlasResponse | null>(null),
    [chains, setChains] = useState<AuthorChain[]>([]),
    [selected, setSelected] = useState(''),
    [search, setSearch] = useState(''),
    [difficulty, setDifficulty] = useState(''),
    [sort, setSort] = useState('new'),
    [error, setError] = useState('');
  const load = () => {
    setError('');
    Promise.all([api.atlas(), api.chains()])
      .then(([a, c]) => {
        setData(a);
        setChains(c);
        setSelected(a.nodes[0]?.id ?? '');
      })
      .catch((e) => setError(String(e)));
  };
  useEffect(load, []);
  const nodes = (data?.nodes ?? [])
    .filter(
      (n) =>
        (!difficulty || n.dungeon.difficultyTier === difficulty) &&
        `${n.dungeon.title} ${n.dungeon.authorName}`.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'rating'
        ? b.dungeon.ratingAverage - a.dungeon.ratingAverage
        : sort === 'clears'
          ? b.dungeon.uniqueClears - a.dungeon.uniqueClears
          : b.dungeon.publishedAt.localeCompare(a.dungeon.publishedAt),
    );
  const current = nodes.find((n) => n.id === selected) ?? nodes[0];
  const point = (id: string) => {
    const i = nodes.findIndex((n) => n.id === id);
    return i < 0 ? null : { x: 145 + (i % 3) * 290, y: 85 + Math.floor(i / 3) * 130 };
  };
  return (
    <section className="atlas-page">
      <div className="page-heading">
        <div>
          <h1>Атлас подземелий</h1>
          <p className="muted">{data ? `${data.total} карт` : 'Загрузка карт…'}</p>
        </div>
        <a className="button primary" href={session ? '#/editor' : '#/login'}>
          Создать карту
        </a>
      </div>
      <div className="toolbar">
        <label className="search-label">
          Поиск
          <input
            placeholder="Название или автор"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          Сложность
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
            <option value="">Любая</option>
            {Object.entries(difficultyLabel).map(([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Порядок
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="new">Сначала новые</option>
            <option value="rating">По оценке</option>
            <option value="clears">По прохождениям</option>
          </select>
        </label>
      </div>
      {error && (
        <div className="notice error">
          {error}
          <button onClick={load}>Повторить</button>
        </div>
      )}
      <div className="atlas-layout">
        <div className="atlas-scroll">
          <div
            className="atlas-map"
            style={{ height: Math.max(430, Math.ceil(nodes.length / 3) * 130 + 100) }}
          >
            <svg
              className="atlas-edges"
              width="870"
              height={Math.max(430, Math.ceil(nodes.length / 3) * 130 + 100)}
              aria-hidden="true"
            >
              {chains.flatMap((c) =>
                c.dungeonIds.slice(1).map((id, i) => {
                  const a = point(c.dungeonIds[i]!),
                    b = point(id);
                  return a && b ? (
                    <path
                      key={`${c.id}-${id}`}
                      d={`M${a.x},${a.y} C${a.x},${a.y + 65} ${b.x},${b.y - 65} ${b.x},${b.y}`}
                    />
                  ) : null;
                }),
              )}
            </svg>
            {nodes.map((n, i) => (
              <button
                className={`atlas-node ${current?.id === n.id ? 'selected' : ''}`}
                style={{ left: 55 + (i % 3) * 290, top: 45 + Math.floor(i / 3) * 130 }}
                key={n.id}
                onClick={() => setSelected(n.id)}
                aria-pressed={current?.id === n.id}
              >
                <span className={`difficulty-dot ${n.dungeon.difficultyTier}`} />
                <strong>{n.dungeon.title}</strong>
                <span>
                  {difficultyLabel[n.dungeon.difficultyTier]} ·{' '}
                  {n.dungeon.ratingCount
                    ? n.dungeon.ratingAverage.toFixed(1) + ' / 5'
                    : 'Нет оценок'}
                </span>
                <small>{n.dungeon.authorName}</small>
              </button>
            ))}
            {!nodes.length && data && (
              <p className="empty-state">Карты не найдены. Измените фильтры.</p>
            )}
          </div>
        </div>
        <aside className="atlas-detail panel">
          {current ? (
            <>
              <h2>{current.dungeon.title}</h2>
              <p className="muted">Автор: {current.dungeon.authorName}</p>
              <dl>
                <div>
                  <dt>Сложность</dt>
                  <dd>{difficultyLabel[current.dungeon.difficultyTier]}</dd>
                </div>
                <div>
                  <dt>Прохождения</dt>
                  <dd>{current.dungeon.uniqueClears}</dd>
                </div>
                <div>
                  <dt>Оценка</dt>
                  <dd>
                    {current.dungeon.ratingCount
                      ? `${current.dungeon.ratingAverage} / 5 (${current.dungeon.ratingCount})`
                      : 'Пока нет'}
                  </dd>
                </div>
                <div>
                  <dt>Версия</dt>
                  <dd>{current.dungeon.revision}</dd>
                </div>
              </dl>
              <a className="button primary" href={`#/dungeon/${current.id}`}>
                Открыть подземелье
              </a>
              <a className="button" href={`#/play/${current.id}?mode=sandbox`}>
                Быстрая тренировка
              </a>
              <p className="muted">В тренировке герой не получает постоянные награды.</p>
            </>
          ) : (
            <p>Выберите карту на атласе.</p>
          )}
        </aside>
      </div>
      {chains.length > 0 && (
        <section className="section-block">
          <h2>Цепочки авторов</h2>
          <div className="chain-list">
            {chains.map((c) => (
              <article key={c.id} className="panel">
                <h3>{c.title}</h3>
                <ol>
                  {c.dungeonIds.map((id) => (
                    <li key={id}>
                      <a href={`#/dungeon/${id}`}>
                        {data?.nodes.find((n) => n.id === id)?.dungeon.title ?? id}
                      </a>
                    </li>
                  ))}
                </ol>
              </article>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
