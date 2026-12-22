import { useState } from 'react';
import { validateBuild, type PlayerBuildV1 } from '@arpg/game-domain';
import { CATALOG } from '../../content';
import { PassiveArt } from './HeroArt';
import { classes, describeOp, earlyChoices, nameOf, spentPoints } from './hero-model';

const nodes = Object.values(CATALOG.passives);
const links = nodes.flatMap((node) =>
  node.connections
    .filter((id) => node.id < id && CATALOG.passives[id])
    .map((id) => [node, CATALOG.passives[id]!] as const),
);
const point = (node: (typeof nodes)[number]) => ({
  x: 350 + node.position.x * 126,
  y: 220 + node.position.y * 81,
});
const descriptions = new Map(
  nodes.map((node) => [
    node.id,
    CATALOG.modifiers[node.modifierId]?.ops.map(describeOp) ?? [node.description],
  ]),
);

function pathTo(id: string, roots: readonly string[]) {
  const pending = roots.filter((root) => CATALOG.passives[root]).map((root) => [root]);
  const seen = new Set(roots);
  for (const path of pending) {
    const last = path[path.length - 1]!;
    if (last === id) return path;
    for (const next of CATALOG.passives[last]?.connections ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        pending.push([...path, next]);
      }
    }
  }
  return [];
}

export function HeroPassives({
  build,
  update,
}: {
  build: PlayerBuildV1;
  update: (patch: Partial<PlayerBuildV1>) => void;
}) {
  const roots = CATALOG.classes[build.classId]?.startingPassiveIds ?? [];
  const [selected, select] = useState(roots[0] ?? nodes[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const current = CATALOG.passives[selected];
  const owned = new Set(build.passiveIds);
  const path = pathTo(selected, roots);
  const cost = (id: string) => CATALOG.passives[id]?.cost ?? 0;
  const needed = path.filter((id) => !owned.has(id) && (id === selected || !roots.includes(id)));
  const price = needed.reduce((sum, id) => sum + cost(id), 0);
  const available = build.level * 2 - spentPoints(build);
  const allocated = owned.has(selected);
  const refund = build.passiveIds.filter((id) => id !== selected);
  const disconnected =
    allocated &&
    validateBuild(CATALOG, { ...build, passiveIds: refund }).some(
      (diagnostic) => diagnostic.code === 'PASSIVE_DISCONNECTED',
    );
  const criteria = query.trim().toLowerCase();
  const matching = (id: string) =>
    `${nameOf(id, CATALOG.passives[id]?.title)} ${CATALOG.passives[id]?.title ?? ''} ${descriptions.get(id)?.join(' ') ?? ''}`
      .toLowerCase()
      .includes(criteria);

  const choices = earlyChoices[build.classId] ?? [];
  const chosen = choices.find(([id]) => owned.has(id))?.[0];
  const swap = build.level === 1 && chosen && available === 0 ? chosen : undefined;
  return (
    <div className="hero-passives">
      <section className="hero-box hero-tree-panel">
        <div className="hero-section-head">
          <h2>Дерево пассивов</h2>
          <span>
            Свободно очков: <strong>{available}</strong>
          </span>
        </div>
        {choices.length > 0 &&
          (swap ||
            (!chosen && available > 0 && build.passiveIds.every((id) => roots.includes(id)))) && (
            <section className="hero-first-choice" aria-label="Первый выбор">
              <h3>{classes[build.classId]} · первое очко</h3>
              <div>
                {choices.map(([id, reason]) => {
                  const next = [...build.passiveIds.filter((node) => node !== swap), id];
                  const blocked =
                    owned.has(id) ||
                    validateBuild(CATALOG, { ...build, passiveIds: next }).some(
                      (d) => d.severity === 'error',
                    );
                  return (
                    <button
                      key={id}
                      disabled={blocked}
                      aria-pressed={owned.has(id)}
                      onClick={() => {
                        update({ passiveIds: next });
                        select(id);
                      }}
                    >
                      <strong>
                        {nameOf(id)} · {descriptions.get(id)?.join(', ')}
                      </strong>
                      <span>{reason}</span>
                      <small>
                        {owned.has(id) ? 'Выбрано' : swap ? 'Заменить выбор' : 'Вложить 1 очко'}
                      </small>
                    </button>
                  );
                })}
              </div>
              <p>Можно выбрать любой доступный узел ниже. Для забегов сохраните героя.</p>
            </section>
          )}
        <form
          className="hero-tree-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            const result = criteria && nodes.find((node) => matching(node.id));
            if (result) select(result.id);
          }}
        >
          <input
            aria-label="Поиск пассивов"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Найти пассив или эффект"
          />
        </form>
        <div className="hero-tree-board">
          <svg
            viewBox="0 0 700 440"
            preserveAspectRatio="none"
            className="hero-tree-links"
            aria-hidden="true"
          >
            <ellipse cx="350" cy="220" rx="121" ry="79" />
            <ellipse cx="350" cy="220" rx="252" ry="163" />
            {links.map(([from, to]) => {
              const a = point(from),
                b = point(to);
              const onPath =
                Math.abs(path.indexOf(from.id) - path.indexOf(to.id)) === 1 &&
                path.includes(from.id) &&
                path.includes(to.id);
              return (
                <line
                  key={`${from.id}:${to.id}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  className={
                    owned.has(from.id) && owned.has(to.id) ? 'owned' : onPath ? 'preview' : ''
                  }
                />
              );
            })}
          </svg>
          {nodes.map((node) => {
            const p = point(node);
            const known = owned.has(node.id);
            const reachable =
              roots.includes(node.id) ||
              node.connections.some((id) => owned.has(id) || roots.includes(id));
            return (
              <button
                key={node.id}
                className={`hero-tree-node ${node.kind}`}
                data-state={known ? 'owned' : reachable ? 'reachable' : 'locked'}
                data-match={criteria ? matching(node.id) : undefined}
                aria-label={`${nameOf(node.id, node.title)} · ${known ? 'изучено' : reachable ? 'доступно' : 'требует пути'}`}
                aria-pressed={selected === node.id}
                style={{ left: `${p.x / 7}%`, top: `${p.y / 4.4}%` }}
                onClick={() => select(node.id)}
              >
                <span className="hero-node-glyph">
                  <PassiveArt id={node.id} />
                </span>
                <span className="hero-node-label">{nameOf(node.id, node.title)}</span>
              </button>
            );
          })}
        </div>
        <div className="hero-tree-footer">
          <span className="hero-legend">
            <span>Изучено</span>
            <span>Доступно</span>
            <span>Требует пути</span>
          </span>
          <details>
            <summary>Сброс</summary>
            <button onClick={() => update({ passiveIds: [...roots], modifierIds: [] })}>
              Сбросить пассивы и модификаторы
            </button>
          </details>
        </div>
        {criteria && !nodes.some((node) => matching(node.id)) && (
          <p className="hero-muted" role="status">
            Пассивы не найдены.
          </p>
        )}
      </section>
      <aside className="hero-box hero-inspector" aria-label="Сведения о пассиве">
        {current && (
          <>
            <header className="hero-inspect-title">
              <span className="hero-passive-art">
                <PassiveArt id={selected} />
              </span>
              <div>
                <span>
                  {roots.includes(selected)
                    ? 'Начальный узел'
                    : allocated
                      ? 'Изучено'
                      : `${current.cost} очк.`}
                </span>
                <h2>{nameOf(selected, current.title)}</h2>
              </div>
            </header>
            <ul className="hero-effects">
              {descriptions.get(selected)?.map((line) => (
                <li key={line}>{line}</li>
              ))}
              {selected === 'w.cross1' && <li>Преобразует классовый ресурс</li>}
            </ul>
            {!allocated && needed.length > 1 && (
              <div className="hero-comparison">
                <h3>Путь к узлу</h3>
                <ol>
                  {needed.map((id) => (
                    <li key={id}>{nameOf(id, CATALOG.passives[id]?.title)}</li>
                  ))}
                </ol>
              </div>
            )}
            <button
              className={allocated ? undefined : 'primary'}
              disabled={allocated ? disconnected : !path.length || price > available}
              onClick={() =>
                update({ passiveIds: allocated ? refund : [...build.passiveIds, ...needed] })
              }
            >
              {allocated
                ? 'Вернуть очки'
                : `${needed.length > 1 ? 'Открыть путь' : 'Изучить'} · ${price} очк.`}
            </button>
            {disconnected && <p className="hero-muted">Сначала верните очки зависимых пассивов.</p>}
            {!allocated && price > available && (
              <p className="hero-muted">Не хватает очков: {price - available}.</p>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
