import { growingBuffer } from '../growing-buffer.ts';

/**
 * How many pieces of an answer are read. A network carries about 1,200 bytes at a time, so a page of
 * 1 MB comes in under 1,000. A server that sends its page line by line makes more of them: this
 * leaves room for 1 MB in lines of 33 bytes.
 */
export const MAX_CHUNKS = 32_000;

/** An answer came in more pieces than are read. What did come is not given, as it is not all. */
export class TooManyChunksError extends Error {
  override name = 'TooManyChunksError';
}

/**
 * Reads at most `max_bytes` of an answer into one buffer, for as long as `signal` allows, and drops
 * the connection there. Throws a `TooManyChunksError` after `MAX_CHUNKS` pieces. It listens to the
 * signal itself: once `fetch` has given its answer, Node 22 may no longer end the body with the
 * signal that `fetch` was given.
 */
export async function readBoundedBody(
  response: Response,
  max_bytes: number,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array; is_cut: boolean }> {
  const body = growingBuffer(max_bytes);
  const reader = response.body?.getReader();
  if (!reader) return { bytes: body.filled(), is_cut: false };
  // Not waited for, since what failed to come may not end either.
  const letGo = () => void reader.cancel().catch(() => {});
  // This ends the read that is waiting too, so no read has to be raced against the signal.
  signal.addEventListener('abort', letGo, { once: true });
  if (signal.aborted) letGo();
  try {
    let bytes_left = max_bytes;
    for (let chunks_count = 1; ; chunks_count += 1) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return { bytes: body.filled(), is_cut: false };
      if (chunks_count > MAX_CHUNKS) throw new TooManyChunksError();
      body.append(value.subarray(0, bytes_left));
      if (value.length > bytes_left) return { bytes: body.filled(), is_cut: true };
      bytes_left -= value.length;
    }
  } finally {
    signal.removeEventListener('abort', letGo);
    letGo();
  }
}

/**
 * Reads an answer as JSON, or gives undefined when it is longer than allowed or not JSON. Throws
 * when it breaks off, comes in too many pieces or `signal` ends it.
 */
export async function readBoundedJson(
  response: Response,
  max_bytes: number,
  signal: AbortSignal,
): Promise<unknown> {
  const { bytes, is_cut } = await readBoundedBody(response, max_bytes, signal);
  if (is_cut) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}
