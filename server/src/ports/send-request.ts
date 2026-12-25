/** The part of `fetch` a port needs, so that a test can stand in for the network. */
export type SendRequest = (url: string, init: RequestInit) => Promise<Response>;

/**
 * What to log of an error from `fetch`, which can itself quote a header or an address: a code such
 * as ENOTFOUND, which it puts on the cause, or a name such as TimeoutError.
 */
export function failureName(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  const { cause } = error;
  if (!(cause instanceof Error)) return error.name;
  if ('code' in cause && typeof cause.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(cause.code)) {
    return cause.code;
  }
  return cause.name === 'Error' ? error.name : cause.name;
}
