const FIRST_BUFFER_BYTES = 64 * 1024;

/** One buffer that grows as it is filled. It is never given more than `max_bytes`. */
export function growingBuffer(max_bytes: number) {
  let buffer = Buffer.allocUnsafe(Math.min(FIRST_BUFFER_BYTES, max_bytes));
  let size_bytes = 0;
  return {
    append(chunk: Uint8Array) {
      const needed_bytes = size_bytes + chunk.length;
      if (needed_bytes > buffer.length) {
        const grown_bytes = Math.max(needed_bytes, 2 * buffer.length);
        const larger = Buffer.allocUnsafe(Math.min(grown_bytes, max_bytes));
        buffer.copy(larger, 0, 0, size_bytes);
        buffer = larger;
      }
      buffer.set(chunk, size_bytes);
      size_bytes = needed_bytes;
    },
    filled: () => buffer.subarray(0, size_bytes),
  };
}
