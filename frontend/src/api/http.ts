// The only place that calls fetch. Every API module goes through here, so error handling, query building and the
// "offline" distinction are written once.

/** A failed request. `offline` means the network was unreachable, as opposed to the server refusing. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly offline = false) {
    super(message);
    this.name = 'ApiError';
  }
}

type QueryValue = string | number | boolean | string[] | null | undefined;
export type Query = Record<string, QueryValue>;

export function buildQuery(query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

interface SendOptions {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
}

async function send<T>(method: 'GET' | 'POST', path: string, { query, body, signal }: SendOptions): Promise<T> {
  // API calls must stay on this site's /api proxy so session cookies never travel to a configured external host.
  if (!path.startsWith('/api/') || path.startsWith('//') || path.includes('#')) {
    throw new ApiError('Invalid API path.', 0);
  }
  let response: Response;
  try {
    response = await fetch(path + buildQuery(query), {
      method,
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('The server could not be reached. Check your connection.', 0, true);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (payload as { error?: string } | null)?.error ?? 'The request failed.';
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

export const http = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => send<T>('GET', path, { query, signal }),
  post: <T>(path: string, body: unknown = {}, signal?: AbortSignal) => send<T>('POST', path, { body, signal })
};

export const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';
