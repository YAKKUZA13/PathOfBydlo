import { afterEach, expect, it, vi } from 'vitest';
import { api, setToken } from '../../apps/web/src/api';

const response = (catalogHash: string) => new Response(JSON.stringify({ catalogHash }));

afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

it('coalesces requests, retries an invalid identity and evicts the least recently used catalog', async () => {
  setToken('catalog-test');
  const fetcher = vi.fn(async (url: string) => response(url.split('/').at(-1)!));
  vi.stubGlobal('fetch', fetcher);

  const a = api.catalog('a');
  expect(api.catalog('a')).toBe(a);
  await a;
  await api.catalog('a');
  expect(fetcher).toHaveBeenCalledTimes(1);
  for (const hash of ['b', 'c', 'd']) await api.catalog(hash);
  await api.catalog('a');
  await api.catalog('e');
  await api.catalog('b');
  expect(fetcher).toHaveBeenCalledTimes(6);

  fetcher.mockResolvedValueOnce(response('other'));
  await expect(api.catalog('bad')).rejects.toMatchObject({ code: 'CATALOG_HASH' });
  await expect(api.catalog('bad')).resolves.toMatchObject({ catalogHash: 'bad' });
});

it('keeps an earlier session response out of the new session cache', async () => {
  setToken('catalog-old');
  let release!: (response: Response) => void;
  const fetcher = vi.fn(async () => response('a'))
    .mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  vi.stubGlobal('fetch', fetcher);
  const previous = api.catalog('a');
  setToken('catalog-new');
  const next = api.catalog('a');
  expect(next).not.toBe(previous);
  const active = await next;
  release(response('a'));
  await previous;
  expect(await api.catalog('a')).toBe(active);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
