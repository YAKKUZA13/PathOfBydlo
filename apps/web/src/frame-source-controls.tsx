import { useEffect, useRef, useState } from 'react';
import { hashString } from '@arpg/game-domain';
import type { Candidate } from './frame-changes';
import { isStyle } from './asset-edits';

const key = 'pob.frame.sourceUndo';
type Receipt = { token: string; file: string };
async function send(body: object, signal: AbortSignal) {
  const response = await fetch('/api/studio/source', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'X-Frame-Source': '1' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || 'Запись доступна только на локальном dev-сервере.');
  signal.throwIfAborted();
  return data;
}
export function SourceControls({
  edit,
  report,
}: {
  edit?: Candidate;
  report: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Receipt>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    if (!edit) {
      try {
        const prior = sessionStorage.getItem(key);
        const receipt: Receipt | null = prior && JSON.parse(prior);
        if (receipt && typeof receipt.token === 'string' && typeof receipt.file === 'string')
          void send({ action: 'status', token: receipt.token }, controller.signal)
            .then((data) => {
              if (data.applied && data.file === receipt.file) setUndo(receipt);
            })
            .catch(() => {});
      } catch {
        // A blocked or corrupt session store must not prevent local previews.
      }
    }
    return () => controller.abort();
  }, [edit]);
  async function submit() {
    const controller = active.current;
    if (!controller || controller.signal.aborted) return;
    setBusy(true);
    report('');
    try {
      const signal = controller.signal;
      if (edit) {
        const { patch, base } = edit.entry;
        if (patch.kind === 'spawn') return;
        const result = hashString(
          JSON.stringify(isStyle(patch) ? edit.presentation : edit.recipes[patch.character]),
        );
        const { token, file, diff } = await send(
          { action: 'prepare', patch, base, result },
          signal,
        );
        if (
          !window.confirm(
            [
              'Записать изменение в исходный файл?',
              file,
              diff,
              'Файл используется и в обычной сборке. Страница перезагрузится. Откат доступен в этой вкладке 30 минут до перезапуска Vite.',
            ].join('\n\n'),
          )
        )
          return;
        // Persist the receipt before the write because Vite can reload immediately.
        const prior = sessionStorage.getItem(key);
        sessionStorage.setItem(key, JSON.stringify({ token, file }));
        try {
          await send({ action: 'write', file, token, confirm: true }, signal);
        } catch (error) {
          if (!signal.aborted) {
            if (prior) sessionStorage.setItem(key, prior);
            else sessionStorage.removeItem(key);
          }
          throw error;
        }
      } else if (undo) {
        if (
          !window.confirm(
            'Восстановить предыдущую версию файла ' + undo.file + ' и перезагрузить страницу?',
          )
        )
          return;
        await send({ action: 'undo', ...undo, confirm: true }, signal);
        sessionStorage.removeItem(key);
      } else return;
      location.reload();
    } catch (e) {
      if (!controller.signal.aborted)
        report(e instanceof Error ? e.message : 'Не удалось изменить исходник.');
    } finally {
      setBusy(false);
    }
  }
  if (edit?.entry.patch.kind === 'spawn' || (!edit && !undo)) return null;
  return (
    <button disabled={busy} onClick={submit}>
      {edit ? 'Записать в исходник…' : 'Вернуть исходник…'}
    </button>
  );
}
