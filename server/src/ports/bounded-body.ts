/** Reads at most `max_bytes` of an answer and drops the connection there. */
export async function readBoundedBody(
  response: Response,
  max_bytes: number,
): Promise<{ bytes: Uint8Array; is_cut: boolean }> {
  const chunks: Uint8Array[] = [];
  let bytes_left = max_bytes;
  let is_cut = false;
  // Leaving the loop early cancels the rest of the body.
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk.subarray(0, bytes_left));
    is_cut = chunk.length > bytes_left;
    bytes_left -= chunk.length;
    if (is_cut) break;
  }
  return { bytes: Buffer.concat(chunks), is_cut };
}

/** Reads an answer as JSON, or gives undefined when it is longer than allowed or not JSON. */
export async function readBoundedJson(response: Response, max_bytes: number): Promise<unknown> {
  const { bytes, is_cut } = await readBoundedBody(response, max_bytes);
  if (is_cut) return undefined;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}
