import { useEffect, useState } from 'react';
import type { DungeonDetailResponse } from '@arpg/game-protocol';
import type { AuthorChain, HeroProgression } from '@arpg/game-domain';
import { api } from '../api';
import type { Session } from '../App';
import { CATALOG } from '../content';
import { difficultyLabel } from './Atlas';
export function DungeonView({
  session,
  dungeonId,
}: {
  session: Session | null;
  dungeonId: string;
}) {
  const [detail, setDetail] = useState<DungeonDetailResponse | null>(null),
    [hero, setHero] = useState<HeroProgression | null>(null),
    [chains, setChains] = useState<AuthorChain[]>([]),
    [classId, setClass] = useState('witch'),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [reason, setReason] = useState('');
  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setError('');
    Promise.all([
      api.dungeon(dungeonId),
      api.chains(),
      session ? api.hero() : Promise.resolve(null),
    ])
      .then(([d, c, h]) => {
        if (!cancelled) {
          setDetail(d);
          setChains(c);
          setHero(h);
        }
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [dungeonId, session]);
  if (!detail)
    return (
      <section>
        <h1>Подземелье</h1>
        <p>{error || 'Загрузка…'}</p>
        <a href="#/atlas">Вернуться в атлас</a>
      </section>
    );
  const d = detail.definition,
    boss = CATALOG.bosses[d.boss.archetypeId],
    summary = detail.summary,
    passed = hero?.completedDungeons.includes(dungeonId);
  const copy = () =>
    void api
      .createDraft({ sourceDungeonId: dungeonId, title: `Копия ${d.title}` })
      .then((draft) => {
        location.hash = `/editor/${draft.id}`;
      })
      .catch((e) => setError(String(e)));
  return (
    <section>
      <div className="page-heading">
        <div>
          <a href="#/atlas">← Атлас</a>
          <h1>{d.title}</h1>
          <div className="dungeon-meta">
            <span>Автор: {summary.authorName}</span>
            <span>{difficultyLabel[summary.difficultyTier]}</span>
            <span>Версия {summary.revision}</span>
            <span>{summary.uniqueClears} прохождений</span>
          </div>
        </div>
        {session && <button onClick={copy}>Копировать в редактор</button>}
      </div>
      {error && <p className="notice error">{error}</p>}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <div className="dungeon-layout">
        <section className="panel">
          <h2>Начать прохождение</h2>
          <label>
            Класс
            <select value={classId} onChange={(e) => setClass(e.target.value)}>
              {Object.values(CATALOG.classes).map((c) => (
                <option value={c.id} key={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <p>
            3 попытки. После смерти текущая встреча начинается заново, здоровье босса
            восстанавливается.
          </p>
          <div className="button-row">
            <a
              className="button primary"
              href={session ? `#/play/${dungeonId}?mode=ranked&class=${classId}` : '#/login'}
            >
              {session ? 'Начать забег' : 'Войти для прохождения'}
            </a>
            <a className="button" href={`#/play/${dungeonId}?mode=sandbox&class=${classId}`}>
              Тренировка
            </a>
          </div>
          <p className="muted">
            Забег использует сохранённый набор героя. Тренировка — тестовый набор без постоянных
            наград.
          </p>
          <h3>Награды</h3>
          <p>Опыт, коллекционный предмет за первое прохождение и ключ к следующей карте автора.</p>
          <h3>Оценка карты</h3>
          <p>
            {summary.ratingCount
              ? `${summary.ratingAverage} / 5 — ${summary.ratingCount} оценок`
              : 'Пока нет оценок'}
          </p>
          <div className="button-row">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                disabled={!session || !passed || session.user.id === d.authorId}
                aria-label={`Оценить на ${n}`}
                onClick={() =>
                  void api
                    .rate(dungeonId, n)
                    .then(() => setNotice('Оценка сохранена.'))
                    .catch((e) => setError(String(e)))
                }
              >
                {n}
              </button>
            ))}
          </div>
          {!passed && <p className="muted">Оценить карту можно после прохождения.</p>}
        </section>
        <section className="panel">
          <h2>Состав подземелья</h2>
          <ul>
            {d.encounters.map((e) => (
              <li key={e.id}>
                {CATALOG.mobs[e.mobId]?.title ?? e.mobId} × {e.count}
              </li>
            ))}
          </ul>
          <h3>{boss?.title ?? d.boss.archetypeId}</h3>
          <ul>
            {d.boss.selectedAbilityIds.map((id) => {
              const a = boss?.abilities.find((a) => a.abilityId === id);
              return (
                <li key={id}>
                  {a?.title ?? id}
                  <small> · {d.boss.damageOverrides[id] ?? a?.allowedDamageTypes[0]}</small>
                </li>
              );
            })}
          </ul>
          <h3>Правила карты</h3>
          <ul>
            {d.combat?.mapRules.map((r) => (
              <li key={r.ruleId}>{CATALOG.mapRules[r.ruleId]?.title ?? r.ruleId}</li>
            ))}
          </ul>
          {!d.combat?.mapRules.length && <p className="muted">Без дополнительных правил.</p>}
        </section>
      </div>
      {chains
        .filter((c) => c.dungeonIds.includes(dungeonId))
        .map((c) => (
          <section className="panel section-block" key={c.id}>
            <h2>{c.title}</h2>
            <ol>
              {c.dungeonIds.map((id, i) => {
                const unlocked =
                  i === 0 || hero?.keys.includes(`author-key:${c.dungeonIds[i - 1]}`);
                return (
                  <li key={id}>
                    {unlocked ? (
                      <span>
                        <a href={`#/dungeon/${id}`}>{id}</a>{' '}
                        {session && (
                          <a
                            className="button small"
                            href={`#/play/${id}?mode=ranked&class=${classId}&chain=${c.id}`}
                          >
                            Пройти шаг {i + 1}
                          </a>
                        )}
                      </span>
                    ) : (
                      <span className="muted">{id} — нужен ключ предыдущей карты</span>
                    )}
                  </li>
                );
              })}
            </ol>
            <p className="muted">Каждая карта также доступна отдельно через атлас.</p>
          </section>
        ))}
      {session && (
        <details className="report-form">
          <summary>Сообщить о проблеме с картой</summary>
          <label>
            Что произошло?
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={10}
              maxLength={1000}
            />
          </label>
          <button
            disabled={reason.trim().length < 10}
            onClick={() =>
              void api
                .report(dungeonId, reason)
                .then(() => {
                  setNotice('Жалоба отправлена модератору.');
                  setReason('');
                })
                .catch((e) => setError(String(e)))
            }
          >
            Отправить жалобу
          </button>
        </details>
      )}
    </section>
  );
}
