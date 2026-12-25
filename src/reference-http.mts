import { boundedBody, object } from './input.mts';
import { fundDay } from './fund-observation.mts';
import { FundDataError } from './errors.mts';

export type ReferenceOptions = {
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  signal?: AbortSignal;
};
export type KeyOptions = ReferenceOptions & { apiKey?: string };
export type ReferenceFailure =
  | 'forbidden'
  | 'unavailable'
  | 'invalid-response'
  | 'rate-limited'
  | 'cancelled'
  | 'timeout'
  | 'missing';
export type Parsed =
  { status: ReferenceFailure; value: null } | { status: 'available'; value: string };
export function failure(status: ReferenceFailure): Parsed {
  return { status, value: null };
}
export function requireDay(day: string) {
  if (!fundDay(day)) throw new FundDataError('FUND_DATA_INVALID_DATE');
}
export function hasKey(key: unknown): key is string {
  return typeof key === 'string' && /^[a-zA-Z0-9_-]{1,512}$/.test(key);
}

type ParseReference = (body: Record<string, unknown>) => Parsed;
type ReadRequest =
  | { method: 'GET'; headers?: Record<string, string> }
  | { method: 'POST'; body: string; headers: { 'Content-Type': 'application/json' } };

export function referenceGet(
  url: URL,
  options: ReferenceOptions,
  parse: ParseReference,
  authHeaders?: Record<string, string>,
  parseBadRequest = false
) {
  return referenceRequest(url, options, parse, { method: 'GET', headers: authHeaders }, parseBadRequest);
}

// Some read-only official APIs put the query in a JSON body rather than a URL.
export function referencePostQuery(
  url: URL, options: ReferenceOptions, query: Record<string, unknown>, parse: ParseReference
) {
  return referenceRequest(url, options, parse, {
    method: 'POST', body: JSON.stringify(query), headers: { 'Content-Type': 'application/json' }
  }, false);
}

function discardResponse(response: Response) {
  try { void response.body?.cancel().catch(() => {}); } catch { /* cleanup cannot revive an aborted request */ }
}

// A fetch adapter can ignore AbortSignal. Stop waiting locally without implying
// that the upstream request ended, and dispose of any response which arrives later.
function awaitReferenceResponse(start: () => Promise<Response>, signal: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', abort);
      action();
    };
    const abort = () => finish(() => reject(new Error('FUND_DATA_REFERENCE_ABORTED')));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    try {
      start().then((response) => {
        if (signal.aborted) {
          discardResponse(response);
          abort();
          return;
        }
        finish(() => resolve(response));
      }, (error: unknown) => {
        finish(() => reject(error));
      });
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

async function referenceRequest(
  url: URL, options: ReferenceOptions, parse: ParseReference, request: ReadRequest, parseBadRequest: boolean
) {
  const timeout = AbortSignal.timeout(20000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const headers: Record<string, string> = { Accept: 'application/json', ...request.headers };
  let received = false;
  try {
    signal.throwIfAborted();
    const response = await awaitReferenceResponse(() => (options.fetchImpl ?? fetch)(url.href, {
      ...request,
      headers,
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      signal
    }), signal);
    received = true;
    // Abort can win after dispatch even if the transport returns a late response.
    // Do not read its body or project its HTTP status into a historical observation.
    if (signal.aborted) {
      discardResponse(response);
      signal.throwIfAborted();
    }
    if (response.redirected || response.headers.has('Content-Range')) {
      discardResponse(response);
      return failure('invalid-response');
    }
    if (response.status === 400 && parseBadRequest) {
      const error = await boundedBody(response, signal);
      signal.throwIfAborted();
      if (object(error) && error.status === 'error' && error.code === 400) return parse(error);
      return failure('unavailable');
    }
    if (response.status !== 200) {
      discardResponse(response);
      if (response.status === 429) return failure('rate-limited');
      return failure([401, 403].includes(response.status) ? 'forbidden' : 'unavailable');
    }
    const body = await boundedBody(response, signal);
    signal.throwIfAborted();
    if (!object(body)) return failure('invalid-response');
    return parse(body);
  } catch {
    if (options.signal?.aborted) return failure('cancelled');
    if (timeout.aborted) return failure('timeout');
    return failure(received ? 'invalid-response' : 'unavailable');
  }
}
export function dated(on: string, result: Parsed) {
  const read = result.status === 'available' || result.status === 'missing';
  return {
    ...result,
    requestedOn: on,
    observedOn: result.status === 'available' ? on : null,
    retrievedAt: read ? new Date().toISOString() : null
  };
}
