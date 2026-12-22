import { useEffect, useState } from 'react';
import type { DungeonDetailResponse } from '@arpg/game-protocol';
import type { AuthorChain, HeroProgression } from '@arpg/game-domain';
import { api } from '../api';
import type { Session } from '../App';
import { trainingTargets } from '@arpg/game-content';
import { CATALOG } from '../content';
import { classes } from '../components/hero/hero-model';
import { difficultyLabel } from './Atlas';
import { atlasLink, dungeonLink, loginLink, playLink } from '../dungeonLinks';
import { DungeonPreview, firstClearName } from '../components/DungeonPreview';
export function DungeonView({
  session,
  dungeonId,
  revision,
}: {
  session: Session | null;
  dungeonId: string;
  revision?: number;
}) {
  const [detail, setDetail] = useState<DungeonDetailResponse | null>(null),
    [hero, setHero] = useState<HeroProgression | null>(null),
    [chains, setChains] = useState<AuthorChain[]>([]),
    [practice, setPractice] = useState(''),
    [classId, setClass] = useState('witch'),
    [roster, setRoster] = useState(CATALOG.classes),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [reason, setReason] = useState('');
  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setError('');
    Promise.all([
      api.dungeon(dungeonId, revision),
      api.chains(),
      session ? api.hero() : Promise.resolve(null),
    ])
      .then(async ([d, c, h]) => {
        const pinned =
          d.catalogHash && d.catalogHash !== CATALOG.catalogHash
            ? await api.catalog(d.catalogHash)
            : CATALOG;
        if (!cancelled) {
          setRoster(pinned.classes);
          setClass((id) => (pinned.classes[id] ? id : 'witch'));
          setDetail(d);
          setChains(c);
          setHero(h);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [dungeonId, revision, session]);
  if (!detail)
    return (
      <section>
        <h1>Подземелье</h1>
        <p>{error || 'Загрузка…'}</p>
        <a href={atlasLink(dungeonId)}>Вернуться в атлас</a>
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
  const practiceLink =
    playLink(dungeonId, 'sandbox', summary.revision, classId) +
    (practice ? '&target=' + practice : '');
  const rankedLink = playLink(dungeonId, 'ranked', summary.revision, classId);
  return (
    <section className="dungeon-page">
      <div className="page-heading">
        <div>
          <a href={atlasLink(dungeonId)}>← Атлас</a>
          <h1>{d.title}</h1>
          <div className="dungeon-meta">
            <span>Автор: {summary.authorName}</span>
            <span>{difficultyLabel[summary.difficultyTier]}</span>
            <span>Ревизия {summary.revision}</span>
            <span>{summary.uniqueClears} прохождений</span>
          </div>
        </div>
        {session && <button onClick={copy}>Копировать текущую карту в редактор</button>}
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
          {detail.publishedRevisions?.length > 1 && (
            <label>
              Опубликованная ревизия
              <select
                value={summary.revision}
                onChange={(e) => {
                  location.hash = dungeonLink(dungeonId, Number(e.target.value));
                }}
              >
                {detail.publishedRevisions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Класс
            <select value={classId} onChange={(e) => setClass(e.target.value)}>
              {Object.values(roster).map((c) => (
                <option value={c.id} key={c.id}>
                  {classes[c.id] ?? c.title}
                </option>
              ))}
            </select>
          </label>
          <p>
            3 попытки. После смерти текущая встреча начинается заново, здоровье босса
            восстанавливается.
          </p>
          <div className="button-row">
            <a className="button primary" href={session ? rankedLink : loginLink(rankedLink)}>
              {session ? 'Начать забег' : 'Войти для прохождения'}
            </a>
          </div>
          <div className="dungeon-training">
            <h3>Тренировка</h3>
            <label>
              Место боя
              <select value={practice} onChange={(e) => setPractice(e.currentTarget.value)}>
                <option value="">Эта карта целиком</option>
                {Object.entries(trainingTargets).map(([id, entry]) => (
                  <option key={id} value={id}>
                    Полигон · {entry.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              {hero?.builds[classId] && (
                <a className="button" href={practiceLink + '&build=saved'}>
                  Мой герой · ур. {hero.builds[classId]!.level}
                </a>
              )}
              <a className="button" href={practiceLink}>
                Тестовый набор · ур. 10
              </a>
            </div>
            <p className="muted">
              Тренировка не даёт опыта, ключей и наград. На полигоне сравните время зачистки базовой
              атакой и со всеми навыками.
            </p>
          </div>
          <h3>Награды</h3>
          {summary.firstClearReward && <p>{firstClearName(summary)}</p>}
          <p>За прохождение начисляется опыт и выдаётся ключ к следующему шагу цепочки автора.</p>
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
          <DungeonPreview summary={summary} />
          <h2>Состав подземелья</h2>
          <ul>
            {d.encounters.map((e) => (
              <li key={e.id}>
                {CATALOG.mobs[e.mobId]?.title ?? e.mobId} × {e.count}
                {e.reinforcements?.map((batch, i) => (
                  <div key={i}>
                    + {CATALOG.mobs[batch.mobId]?.title ?? batch.mobId} × {batch.count} ·{' '}
                    {batch.delayTicks
                      ? (batch.delayTicks / 60).toLocaleString('ru-RU') + ' с'
                      : 'сразу'}
                  </div>
                ))}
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
