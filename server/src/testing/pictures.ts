/** A picture for tests, as Base64: it starts as a JPEG does, and the rest says nothing. */
export function jpeg(size_bytes = 300, fill = 1): string {
  const bytes = Buffer.alloc(size_bytes, fill);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes.toString('base64');
}
