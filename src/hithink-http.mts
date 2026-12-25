import timers from 'node:timers/promises';
import { object, boundedBody } from './input.mts';
import { awaitReferenceResponse, discardResponse } from './http-read.mts';

export type FailureState =
  | 'timeout'
  | 'cancelled'
  | 'busy'
  | 'missing'
  | 'forbidden'
  | 'rate-limited'
  | 'daily-limited'
  | 'unavailable'
  | 'invalid-response';

export type Transport = {
  /** Explicit opt-in. A recognized per-second quota allows only one retry. */
  retryRateLimit?: boolean;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  now?: () => Date;
};

function classify(status: number, body: unknown): FailureState | undefined {
  const code = object(body) ? body.code : undefined;
  const message = object(body) ? body.message : undefined;

  if (status === 401 || status === 403 || code === 2001 || code === 2003 || code === 2004)
    return 'forbidden';
  if (status === 429 || code === 4001)
    return message === 'daily_limited' ? 'daily-limited' : 'rate-limited';
  if (status === 404 || code === 3001 || code === 3002) return 'missing';
  if (status >= 500 || code === 5001 || code === 5002 || code === 5003) return 'unavailable';
  if (status !== 200 || code !== 0) return 'invalid-response';
}

const allowedPaths = new Set([
  '/api/fund/performance/nav',
  '/api/fund/performance/nav-snapshot',
  '/api/fund/portfolio/holdings',
  '/api/fund/market/historical',
  '/api/fund/portfolio/stock-report-dates',
  '/api/fund/portfolio/stock-history',
  '/api/fund/portfolio/bond-report-dates',
  '/api/fund/portfolio/bond-history'
]);

async function attempt(
  url: URL,
  { apiKey, fetchImpl = fetch, signal }: Transport
): Promise<{ status: FailureState; retryable?: boolean } | { status: 'ok'; items: unknown[] }> {
  const unavailable = (status: FailureState) => ({ status });
  if (
    url.origin !== 'https://fuyao.aicubes.cn' ||
    !allowedPaths.has(url.pathname) ||
    url.username ||
    url.password ||
    url.hash
  )
    return unavailable('forbidden');
  if (
    typeof apiKey !== 'string' ||
    apiKey.trim() !== apiKey ||
    apiKey.length > 512 ||
    !/[!-~]/.test(apiKey) ||
    /[^!-~]/.test(apiKey)
  )
    return unavailable('forbidden');
  const deadline = AbortSignal.timeout(8000);
  const guard = signal ? AbortSignal.any([signal, deadline]) : deadline;
  if (guard.aborted) return unavailable(signal?.aborted ? 'cancelled' : 'timeout');
  let response: Response;
  try {
    response = await awaitReferenceResponse(() => fetchImpl(new URL(url), {
      method: 'GET',
      headers: { 'X-api-key': apiKey, Accept: 'application/json' },
      signal: guard,
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit'
    }), guard);
  } catch {
    return unavailable(
      signal?.aborted ? 'cancelled' : deadline.aborted ? 'timeout' : 'unavailable'
    );
  }
  if (guard.aborted || response.redirected || response.headers.has('Content-Range')) {
    discardResponse(response);
    if (guard.aborted) return unavailable(signal?.aborted ? 'cancelled' : 'timeout');
    return unavailable('invalid-response');
  }
  let body: unknown;
  try {
    body = await boundedBody(response, guard);
  } catch {
    if (guard.aborted) return unavailable(signal?.aborted ? 'cancelled' : 'timeout');
    return unavailable(
      response.status === 200
        ? 'invalid-response'
        : (classify(response.status, null) ?? 'invalid-response')
    );
  }
  if (guard.aborted) return unavailable(signal?.aborted ? 'cancelled' : 'timeout');
  const state = classify(response.status, body);
  if (
    state === 'rate-limited' &&
    object(body) &&
    body.code === 4001 &&
    body.message === 'rate_limited' &&
    (response.status === 200 || response.status === 429)
  )
    return { status: state, retryable: true };
  if (state) return unavailable(state);

  if (!object(body) || !object(body.data) || !Array.isArray(body.data.item))
    return unavailable('invalid-response');
  const expected = url.searchParams.get('thscode');
  const data = body.data;
  if (expected && data.thscode !== undefined && data.thscode !== expected)
    return unavailable('invalid-response');
  if (
    url.pathname === '/api/fund/market/historical' &&
    (data.thscode !== expected || data.interval !== '1d' || data.adjust !== null)
  )
    return unavailable('invalid-response');
  return { status: 'ok', items: body.data.item };
}

// Bound simultaneous local waits, including backoff. A local deadline or
// cancellation does not prove the upstream request ended. Never retain keys or
// responses in a shared queue.
let active = 0;
export async function readItems(
  url: URL,
  options: Transport
): Promise<Awaited<ReturnType<typeof attempt>>> {
  const target = new URL(url.href);
  const transport = { ...options };
  if (active >= 2) return { status: 'busy' };
  active++;
  try {
    const first = await attempt(target, transport);
    if (first.status !== 'rate-limited' || !first.retryable || transport.retryRateLimit !== true)
      return first;
    try {
      await timers.setTimeout(1000, undefined, { signal: transport.signal });
    } catch {
      return { status: 'cancelled' };
    }
    return await attempt(target, transport);
  } finally {
    active--;
  }
}
