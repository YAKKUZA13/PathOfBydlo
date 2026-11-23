import { useEffect, useState } from 'react';
import { api, type LeaderboardResponse } from '../api';
import type { Session } from '../App';
export function LeaderboardView(_props: { session: Session | null }) {
  const [data, setData] = useState<LeaderboardResponse | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    api
      .leaderboards()
      .then(setData)
      .catch((e) => setError(String(e)));
  }, []);
  return (
    <section>
      <h1>Рейтинги</h1>
      <p className="muted">Повторные прохождения не увеличивают число уникальных карт.</p>
      {error && <p className="notice error">{error}</p>}
      <div className="ledger-columns">
        <section className="panel">
          <h2>Игроки</h2>
          <table>
            <thead>
              <tr>
                <th>Игрок</th>
                <th>Пройдено карт</th>
                <th>Уровень</th>
              </tr>
            </thead>
            <tbody>
              {data?.players?.map((p) => (
                <tr key={p.userId}>
                  <td>{p.displayName}</td>
                  <td>{p.uniqueClears}</td>
                  <td>{p.level}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel">
          <h2>Авторы</h2>
          <table>
            <thead>
              <tr>
                <th>Автор</th>
                <th>Прохождения</th>
                <th>Карт</th>
              </tr>
            </thead>
            <tbody>
              {data?.authors.map((a) => (
                <tr key={a.userId}>
                  <td>{a.displayName}</td>
                  <td>{a.uniqueClears}</td>
                  <td>{a.dungeonCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel">
          <h2>Карты</h2>
          <table>
            <thead>
              <tr>
                <th>Подземелье</th>
                <th>Оценка</th>
                <th>Прохождения</th>
              </tr>
            </thead>
            <tbody>
              {data?.dungeons.map((d) => (
                <tr key={d.dungeonId}>
                  <td>
                    <a href={`#/dungeon/${d.dungeonId}`}>{d.title}</a>
                  </td>
                  <td>{d.ratingAverage || '—'}</td>
                  <td>{d.uniqueClears}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </section>
  );
}
