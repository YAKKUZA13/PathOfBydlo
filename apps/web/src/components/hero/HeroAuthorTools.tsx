import { useEffect, useState } from 'react';
import { api, type ProfileResponse } from '../../api';

export type AuthorTab = 'maps' | 'chains' | 'moderation';

export function HeroAuthorTools({
  tab,
  profile,
  moderator,
  setNotice,
  setError,
}: {
  tab?: AuthorTab;
  profile: ProfileResponse;
  moderator: boolean;
  setNotice: (message: string) => void;
  setError: (message: string) => void;
}) {
  const [chainTitle, setChainTitle] = useState('');
  const [chainMaps, setChainMaps] = useState<string[]>([]);
  const [reports, setReports] = useState<
    { id: string; dungeonId: string; reason: string; status: string }[]
  >([]);
  useEffect(() => {
    if (!moderator || tab !== 'moderation') return;
    let alive = true;
    void api
      .moderation()
      .then((data) => {
        if (alive) setReports(data);
      })
      .catch((error) => {
        if (alive) setError(String(error));
      });
    return () => {
      alive = false;
    };
  }, [moderator, tab, setError]);
  return (
    <>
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
    </>
  );
}
