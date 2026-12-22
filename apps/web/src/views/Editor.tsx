import { encounterCount } from '@arpg/game-domain';
import { useEffect, useState } from 'react';
import { api, type DraftDto } from '../api';
import type { Session } from '../App';
import { DraftEditor } from '../editor/DraftEditor';

export function EditorView({ session, draftId }: { session: Session | null; draftId?: string }) {
  if (!session)
    return (
      <section className="empty-state">
        <h1>Редактор подземелий</h1>
        <p>Войдите, чтобы создавать и публиковать карты.</p>
        <a className="button primary" href="#/login?returnTo=/editor">
          Войти
        </a>
      </section>
    );
  return draftId ? (
    <DraftEditor key={session.user.id + draftId} session={session} draftId={draftId} />
  ) : (
    <DraftList />
  );
}
function DraftList() {
  const [drafts, setDrafts] = useState<DraftDto[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .drafts()
      .then(setDrafts)
      .catch((e) => setError(String(e)));
  }, []);
  const create = async (copy: boolean) => {
    setBusy(true);
    try {
      const d = await api.createDraft({
        title: copy ? 'Копия Crypt of Ashes' : 'Новое подземелье',
        ...(copy ? { sourceDungeonId: 'crypt-of-ashes' } : {}),
      });
      location.hash = `/editor/${d.id}`;
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <div className="page-heading">
        <div>
          <h1>Мои черновики</h1>
          <p className="muted">Соберите карту, пройдите её проверку и опубликуйте.</p>
        </div>
        <div className="button-row">
          <button disabled={busy} onClick={() => void create(true)}>
            Копировать тестовую карту
          </button>
          <button className="primary" disabled={busy} onClick={() => void create(false)}>
            Новая карта
          </button>
        </div>
      </div>
      {error && <p className="notice error">{error}</p>}
      <div className="draft-grid">
        {drafts.map((d) => (
          <a className="draft-card" href={`#/editor/${d.id}`} key={d.id}>
            <h2>{d.definition.title}</h2>
            <p>
              {d.definition.placements.length} объектов ·{' '}
              {d.definition.encounters.reduce((n, e) => n + encounterCount(e), 0)} врагов
            </p>
            <small>
              {d.publishedRevision
                ? `Опубликована версия ${d.publishedRevision}`
                : 'Не опубликовано'}
            </small>
          </a>
        ))}
      </div>
      {!drafts.length && (
        <p className="muted">Пока нет черновиков. Создайте новую карту или скопируйте тестовую.</p>
      )}
    </section>
  );
}
