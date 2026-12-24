import { TERRACES } from '@arpg/game-content';
import { useEffect, useMemo, useState } from 'react';
import type { AuthorChain } from '@arpg/game-domain';
import type { AtlasNodeDto } from '@arpg/game-protocol';
import { api, type AtlasResponse } from '../api';
import type { Session } from '../App';
import { arrangeAtlas, AtlasGlyph, AtlasMap, isOfficialLocation } from '../components/AtlasMap';
import { DungeonPreview, firstClearName } from '../components/DungeonPreview';
import { atlasLink, dungeonLink, playLink } from '../dungeonLinks';
import './Atlas.css';

export const difficultyLabel: Record<string, string> = {
  trivial: 'Лёгкая',
  standard: 'Обычная',
  hard: 'Сложная',
  extreme: 'Очень сложная',
};
const campaignBriefs: Readonly<Record<string, string>> = {
  ...Object.fromEntries(TERRACES.map(({ plan }) => [plan.id, plan.brief])),
  'royal-tomb':
    'Король скорби выпускает веер огня. Следите за меткой под ногами и отступайте, когда вспыхивает его корона.',
  'eclipse-court':
    'Владыка затмения бьёт когтями вблизи. Проходите между осколками и уходите из сектора луча.',
  'rime-causeway':
    'Инейные дозорные обстреливают проход. За разрушаемым укрытием можно переждать залп.',
  'cinder-foundry':
    'Пауки гонят к литейной площадке, где через равные интервалы вспыхивает огненная зона.',
  'drowned-cloister':
    'После гибели врагов на полу остаются опасные зоны. На забег даётся один заряд лечения.',
};
const emptyNodes: readonly AtlasNodeDto[] = [];

export function Atlas({ session, initialNode }: { session: Session | null; initialNode?: string }) {
  const [data, setData] = useState<AtlasResponse | null>(null);
  const [chains, setChains] = useState<AuthorChain[]>([]);
  const [selected, setSelected] = useState(initialNode ?? 'crypt-of-ashes');
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(
    initialNode ? { id: initialNode } : null,
  );
  const [activeChain, setActiveChain] = useState('');
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [origin, setOrigin] = useState('');
  const [sort, setSort] = useState('new');
  const [error, setError] = useState('');
  const [request, setRequest] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.atlas(), api.chains()])
      .then(([atlas, authorChains]) => {
        if (cancelled) return;
        setData(atlas);
        setChains(authorChains);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  const allNodes = data?.nodes ?? emptyNodes;
  const points = useMemo(() => arrangeAtlas(allNodes), [allNodes]);
  const searchText = search.trim().toLowerCase();
  const nodes = allNodes
    .filter(
      (node) =>
        (!difficulty || node.dungeon.difficultyTier === difficulty) &&
        (!origin || isOfficialLocation(node) === (origin === 'official')) &&
        `${node.dungeon.title} ${node.dungeon.authorName}`.toLowerCase().includes(searchText),
    )
    .sort((a, b) =>
      sort === 'rating'
        ? b.dungeon.ratingAverage - a.dungeon.ratingAverage
        : sort === 'clears'
          ? b.dungeon.uniqueClears - a.dungeon.uniqueClears
          : b.dungeon.publishedAt.localeCompare(a.dungeon.publishedAt),
    );
  const current = nodes.find((node) => node.id === selected) ?? nodes[0];
  const campaignBrief = current && isOfficialLocation(current) && campaignBriefs[current.id];
  const currentChain = chains.find((chain) => chain.id === activeChain);
  const filteredFocus = searchText || difficulty || origin ? current?.id : undefined;
  const focus = useMemo(() => {
    const point = points.get(focusRequest?.id ?? filteredFocus ?? '');
    return point && { ...point };
  }, [points, focusRequest, filteredFocus]);
  const selectNode = (id: string, center: boolean) => {
    setSelected(id);
    setFocusRequest(center ? { id } : null);
    history.replaceState(history.state, '', atlasLink(id));
  };

  return (
    <section className="atlas-page">
      <div className="atlas-heading">
        <h1>Атлас подземелий</h1>
        <div className="atlas-heading-actions">
          <a className="button atlas-open" href="#/expedition">
            Экспедиция
          </a>
          <a className="button atlas-create" href={session ? '#/editor' : '#/login'}>
            <AtlasGlyph name="plus" />
            Создать карту
          </a>
        </div>
      </div>

      <div className="atlas-filters">
        <label className="atlas-search">
          <span className="atlas-sr-only">Поиск карты</span>
          <span aria-hidden="true" className="atlas-search-icon" />
          <input
            type="search"
            placeholder="Название или автор"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setFocusRequest(null);
            }}
          />
        </label>
        <label>
          <span className="atlas-sr-only">Происхождение карты</span>
          <select
            value={origin}
            onChange={(e) => {
              setOrigin(e.target.value);
              setFocusRequest(null);
            }}
          >
            <option value="">Все карты</option>
            <option value="official">Штатные</option>
            <option value="ugc">Авторские</option>
          </select>
        </label>
        <label>
          <span className="atlas-sr-only">Сложность</span>
          <select
            value={difficulty}
            onChange={(e) => {
              setDifficulty(e.target.value);
              setFocusRequest(null);
            }}
          >
            <option value="">Любая сложность</option>
            {Object.entries(difficultyLabel).map(([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {data && (
          <span className="atlas-count">
            {nodes.length === data.total
              ? `Карт: ${data.total}`
              : `Найдено: ${nodes.length} из ${data.total}`}
          </span>
        )}
      </div>

      {error && (
        <div className="notice error" role="alert">
          {error}
          <button
            onClick={() => {
              setError('');
              setRequest((value) => value + 1);
            }}
          >
            Повторить
          </button>
        </div>
      )}

      <div className="atlas-layout">
        <AtlasMap
          nodes={nodes}
          points={points}
          chains={chains}
          activeChain={activeChain}
          selected={current?.id}
          focus={focus}
          onSelect={(id) => selectNode(id, false)}
        />
        <aside className="atlas-detail" aria-label="Данные подземелья">
          {current ? (
            <>
              <div className="atlas-detail-title">
                <h2>{current.dungeon.title}</h2>
                <p className="atlas-author">
                  {current.dungeon.authorName} <span>· ревизия {current.dungeon.revision}</span>
                </p>
              </div>
              <DungeonPreview summary={current.dungeon} />
              {campaignBrief && <p className="atlas-brief">{campaignBrief}</p>}
              <dl>
                <div>
                  <dt>Сложность</dt>
                  <dd className={`atlas-tier ${current.dungeon.difficultyTier}`}>
                    {difficultyLabel[current.dungeon.difficultyTier]}
                  </dd>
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
              </dl>
              <p className="atlas-reward">
                <AtlasGlyph name="marker" /> {firstClearName(current.dungeon)}
              </p>
              <div className="atlas-actions">
                <a
                  className="button atlas-open"
                  href={dungeonLink(current.id, current.dungeon.revision)}
                >
                  Открыть подземелье
                </a>
                <a
                  className="button"
                  href={playLink(current.id, 'sandbox', current.dungeon.revision)}
                  aria-describedby="atlas-training-note"
                >
                  Быстрая тренировка
                </a>
                <p id="atlas-training-note" className="atlas-training-note">
                  Без постоянных наград
                </p>
              </div>
            </>
          ) : (
            <p role="status">
              {error
                ? 'Не удалось загрузить подземелья.'
                : data
                  ? 'Карты не найдены. Измените фильтры.'
                  : 'Загрузка карт…'}
            </p>
          )}
          {nodes.length > 0 && (
            <details className="atlas-index">
              <summary>Список карт</summary>
              <label>
                <span className="atlas-sr-only">Порядок карт в списке</span>
                <select value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="new">Сначала новые</option>
                  <option value="rating">По оценке</option>
                  <option value="clears">По прохождениям</option>
                </select>
              </label>
              <ul>
                {nodes.map(({ id, dungeon }) => (
                  <li key={id}>
                    <button
                      onClick={() => selectNode(id, true)}
                      aria-current={current?.id === id || undefined}
                    >
                      {dungeon.title}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      </div>

      {chains.length > 0 && (
        <section className="atlas-routes" aria-label="Цепочки авторов">
          <label>
            Цепочки авторов
            <select value={activeChain} onChange={(e) => setActiveChain(e.target.value)}>
              <option value="">Все цепочки</option>
              {chains.map((chain) => (
                <option key={chain.id} value={chain.id}>
                  {chain.title}
                </option>
              ))}
            </select>
          </label>
          {currentChain && (
            <ol>
              {currentChain.dungeonIds.map((id) => (
                <li key={id}>
                  <button
                    onClick={() => {
                      setDifficulty('');
                      setSearch('');
                      setOrigin('');
                      selectNode(id, true);
                    }}
                  >
                    {allNodes.find((node) => node.id === id)?.dungeon.title ?? id}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </section>
  );
}
