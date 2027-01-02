import assert from 'node:assert/strict';
import { test } from 'node:test';

test('no schema makes code as it runs, which the website’s content policy refuses', async (t) => {
  const made: unknown[] = [];
  const own = globalThis.Function;
  t.after(() => void (globalThis.Function = own));
  globalThis.Function = new Proxy(own, {
    construct(target, given) {
      made.push(given);
      return Reflect.construct(target, given) as object;
    },
  });
  // Loaded here, because a schema decides it as it is made.
  const { credentialsSchema } = await import('./index.ts');
  credentialsSchema.parse({ email: 'ada@example.com', password: 'a long password' });
  assert.deepEqual(made, []);
});
