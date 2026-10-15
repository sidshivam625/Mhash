import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, buildQuery, http } from './http';
import { publicApi } from './publicApi';
import { workspaceApi } from './workspaceApi';

function mockFetch(response: { ok?: boolean; status?: number; body?: unknown } | Error) {
  const fetchMock = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return { ok: response.ok ?? true, status: response.status ?? 200, json: async () => response.body ?? {} } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
afterEach(() => vi.unstubAllGlobals());

describe('http', () => {
  it('builds query strings, dropping empty values and joining lists', () => {
    expect(buildQuery({ a: 'x', b: undefined, c: null, d: '', e: ['p', 'q'], f: 0 })).toBe('?a=x&e=p%2Cq&f=0');
    expect(buildQuery()).toBe('');
  });

  it('turns a server refusal into an ApiError carrying the server message and status', async () => {
    mockFetch({ ok: false, status: 403, body: { error: 'Request origin is not allowed.' } });
    await expect(http.get('/api/x')).rejects.toMatchObject({ message: 'Request origin is not allowed.', status: 403, offline: false });
  });

  it('distinguishes "could not reach the server" from a refusal', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    const error = await http.get('/api/x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ offline: true, status: 0 });
  });

  it('posts JSON with the right content type', async () => {
    const fetchMock = mockFetch({ body: { ok: true } });
    await http.post('/api/y', { a: 1 });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(init.body).toBe('{"a":1}');
    expect(init.credentials).toBe('same-origin');
    expect(init.cache).toBe('no-store');
    expect(init.redirect).toBe('error');
  });

  it('refuses API requests outside the same-origin proxy', async () => {
    const fetchMock = mockFetch({ body: {} });
    await expect(http.get('https://example.com/api/session')).rejects.toMatchObject({ message: 'Invalid API path.' });
    await expect(http.get('//example.com/api/session')).rejects.toMatchObject({ message: 'Invalid API path.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('endpoint payloads', () => {
  it('explain sends exactly the fields the server accepts (it rejects extras)', async () => {
    const fetchMock = mockFetch({ body: {} });
    const item = { entity_key: 'r', variable_key: 'accessibility', scope_key: '', id: 'ignored', name: 'ignored', value: 'ignored' };
    await publicApi.explain('inc-1', item, 'hi');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/incidents/inc-1/explain');
    expect(JSON.parse(String(init.body))).toEqual({ entity_key: 'r', variable_key: 'accessibility', scope_key: '', lang: 'hi' });
  });

  it('changes passes pinned places as a comma list and language in the query', async () => {
    const fetchMock = mockFetch({ body: {} });
    await publicApi.changes('inc-1', '2026-10-14T07:00:00Z', 'ja', ['a', 'b']);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe('/api/incidents/inc-1/changes?since=2026-10-14T07%3A00%3A00Z&lang=ja&places=a%2Cb');
  });

  it.each(['en', 'hi', 'kn', 'ja'] as const)('keeps the %s language on translated change requests', async language => {
    const fetchMock = mockFetch({ body: { translated: language !== 'en' } });
    const result = await publicApi.changes('inc-1', '2026-10-14T07:00:00Z', language);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toContain(`lang=${language}`);
    expect(result.translated).toBe(language !== 'en');
  });

  it('overview omits as_of when looking at now and encodes incident keys', async () => {
    const fetchMock = mockFetch({ body: {} });
    await workspaceApi.overview('sim flood/1');
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe('/api/incidents/sim%20flood%2F1/overview');
  });
});
