// Shared local HTTP wait and bounded response processing, without provider policy.
export function discardResponse(response: Response) {
  try { void response.body?.cancel().catch(() => {}); } catch { /* cleanup cannot revive an aborted request */ }
}

// A fetch adapter can ignore AbortSignal. Stop waiting locally without implying
// that the upstream request ended, and dispose of any response which arrives later.
export function awaitReferenceResponse(start: () => Promise<Response>, signal: AbortSignal) {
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

export async function readResponseBytes(response: Response, maxBytes: number, signal?: AbortSignal) {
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
      if (used > maxBytes) throw new Error('FUND_DATA_RESPONSE_TOO_LARGE');
      chunks.push(part.value);
    }
    const all = new Uint8Array(used);
    let index = 0;
    for (const chunk of chunks) {
      all.set(chunk, index);
      index += chunk.byteLength;
    }
    return all;
  } finally {
    signal?.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}
