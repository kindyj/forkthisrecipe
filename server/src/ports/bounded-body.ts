/**
 * Reads at most `max_bytes` of an answer, for as long as `signal` allows, and drops the connection
 * there. It listens to the signal itself: once `fetch` has given its answer, Node 22 may no longer
 * end the body with the signal that `fetch` was given.
 */
export async function readBoundedBody(
  response: Response,
  max_bytes: number,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array; is_cut: boolean }> {
  const chunks: Uint8Array[] = [];
  let bytes_left = max_bytes;
  let is_cut = false;
  const reader = response.body?.getReader();
  let end = () => {};
  const ended = new Promise<never>((_resolve, reject) => {
    end = () => reject(signal.reason);
  });
  // Without a body nothing below waits for it, and a rejection nobody handles ends the process.
  ended.catch(() => {});
  signal.addEventListener('abort', end, { once: true });
  if (signal.aborted) end();
  try {
    while (reader && !is_cut) {
      const { done, value } = await Promise.race([ended, reader.read()]);
      if (done) break;
      chunks.push(value.subarray(0, bytes_left));
      is_cut = value.length > bytes_left;
      bytes_left -= value.length;
    }
  } finally {
    signal.removeEventListener('abort', end);
    // Not waited for, since what failed to come may not end either.
    reader?.cancel().catch(() => {});
  }
  return { bytes: Buffer.concat(chunks), is_cut };
}

/**
 * Reads an answer as JSON, or gives undefined when it is longer than allowed or not JSON. Throws
 * when it breaks off or `signal` ends it.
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
