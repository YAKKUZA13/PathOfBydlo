// Local Vite middleware. File names, edits and the prospective contents are
// all resolved here. No caller-supplied path or replacement text is written.
import type { RequestListener } from 'node:http';
import { randomUUID } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { hashString } from '../../packages/game-domain/src/math/hash.ts';
import { editRecipe, editStyle, isStyle, sourcePath } from './src/asset-edits.ts';

type Change = {
  file: string;
  before: string;
  after: string;
  diff: string;
  expires: number;
  applied: boolean;
};
class Conflict extends Error {}

export function frameSource(root: string): RequestListener {
  const base = realpathSync(root);
  const changes = new Map<string, Change>();
  function read(file: string) {
    const path = resolve(base, file);
    const stat = lstatSync(path);
    if (realpathSync(path) !== path || !stat.isFile() || stat.nlink !== 1 || stat.size > 1_000_000)
      throw new Error();
    return { path, mode: stat.mode, raw: readFileSync(path, 'utf8') };
  }
  function replace(change: Change, undo: boolean) {
    const { path, mode, raw } = read(change.file);
    const expected = undo ? change.after : change.before;
    if (raw !== expected)
      throw new Conflict('Исходник изменился. Обновите страницу и повторите сравнение.');
    const tmp = path + '.' + randomUUID() + '.tmp';
    writeFileSync(tmp, undo ? change.before : change.after, { flag: 'wx', mode, flush: true });
    try {
      if (read(change.file).raw !== expected) throw new Conflict('Файл изменился во время записи.');
      renameSync(tmp, path);
    } catch (error) {
      unlinkSync(tmp);
      throw error;
    }
  }
  return async (req, res) => {
    const reply = (status: number, data: object) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    const host = req.headers.host ?? '';
    if (
      req.method !== 'POST' ||
      !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(req.socket.remoteAddress ?? '') ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
      req.headers.origin !== ('encrypted' in req.socket ? 'https' : 'http') + '://' + host ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['x-frame-source'] !== '1'
    )
      return reply(403, {});
    try {
      let body = '';
      for await (const part of req) {
        body += part;
        if (body.length > 6000) return reply(413, {});
      }
      const input = JSON.parse(body);
      for (const [token, c] of changes) if (c.expires < Date.now()) changes.delete(token);
      if (input.action === 'prepare') {
        if (changes.size >= 32) throw new Conflict('Дождитесь истечения предыдущих подтверждений.');
        const patch = input.patch;
        const file = sourcePath(patch);
        const { raw } = read(file);
        const source = JSON.parse(raw);
        if (hashString(JSON.stringify(source)) !== input.base)
          throw new Conflict(
            'Исходник отличается от кадра. Откатите локальные правки этого файла или обновите страницу.',
          );
        const edited = isStyle(patch) ? editStyle(source, patch) : editRecipe(source, patch);
        const json = JSON.stringify(edited.source);
        if (hashString(json) !== input.result)
          throw new Conflict('Результат не совпал с предпросмотром.');
        let after = JSON.stringify(edited.source, null, 2);
        if (isStyle(patch)) after = after.replace(/\[\s+([\d.]+),\s+([\d.]+)\s+\]/g, '[$1, $2]');
        if (raw.endsWith('\n')) after += '\n';
        if (raw.includes('\r\n')) after = after.replaceAll('\n', '\r\n');
        const token = randomUUID();
        changes.set(token, {
          file,
          before: raw,
          after,
          diff: edited.diff,
          expires: Date.now() + 120000,
          applied: false,
        });
        return reply(200, { token, file, diff: edited.diff });
      }
      const change = changes.get(input.token);
      if (!change) throw new Conflict('Подтверждение истекло или сервер перезапущен.');
      if (input.action === 'status')
        return reply(200, { file: change.file, applied: change.applied });
      if (input.file !== change.file || input.confirm !== true) throw new Error();
      if (input.action === 'write' && !change.applied) {
        replace(change, false);
        change.applied = true;
        change.expires = Date.now() + 30 * 60_000;
      } else if (input.action === 'undo' && change.applied) {
        replace(change, true);
        changes.delete(input.token);
      } else throw new Conflict('Действие уже выполнено.');
      return reply(200, { file: change.file });
    } catch (error) {
      if (error instanceof Conflict) return reply(409, { error: error.message });
      reply(400, { error: 'Проверьте исходный файл и параметры правки.' });
    }
  };
}
