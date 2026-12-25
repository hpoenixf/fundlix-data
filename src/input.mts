import { FundDataError } from './errors.mts';
export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function exact(input: unknown, names: string[]) {
  if (
    !object(input) ||
    Object.keys(input).length !== names.length ||
    !names.every((name) => Object.hasOwn(input, name))
  )
    throw new FundDataError('FUND_DATA_INVALID_CONTRACT');
  return input;
}

export function parseInput(bytes: Uint8Array): unknown {
  if (bytes.byteLength > 131072) throw new Error('FUND_DATA_INPUT_TOO_LARGE');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
}

export async function boundedBody(response: Response, signal?: AbortSignal) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('FUND_DATA_NO_RESPONSE');
  const chunks: Uint8Array[] = [];
  let used = 0;
  // Cancelling the reader settles a pending read even when the underlying
  // source never produces another chunk. Its remote cleanup may remain pending.
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    while (true) {
      const part = await reader.read();
      signal?.throwIfAborted();
      if (part.done) break;
      used += part.value.byteLength;
      if (used > 131072) throw new Error('FUND_DATA_RESPONSE_TOO_LARGE');
      chunks.push(part.value);
    }
    const all = new Uint8Array(used);
    let index = 0;
    for (const chunk of chunks) {
      all.set(chunk, index);
      index += chunk.byteLength;
    }
    return parseInput(all);
  } finally {
    signal?.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}
