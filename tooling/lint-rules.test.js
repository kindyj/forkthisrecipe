// Proves the lint rules fire, by linting snippets as if they were files in the repository.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { ESLint } from 'eslint';

const repository_root = join(import.meta.dirname, '..');
const eslint = new ESLint({
  cwd: repository_root,
  // Reading types takes a file on the disk, or one named here: a test below makes up its files.
  overrideConfig: {
    files: ['server/src/**/*.{ts,tsx,mts,cts}'],
    languageOptions: {
      parserOptions: { projectService: { allowDefaultProject: ['server/src/health/a.*'] } },
    },
  },
});

async function reportedRules(code, path) {
  const [report] = await eslint.lintText(code, { filePath: join(repository_root, path) });
  return report.messages.map(({ ruleId, message }) => ruleId ?? message);
}

const FEATURE_FILE = 'server/src/recipes/routes.ts';

const GLOBAL = 'no-restricted-globals';
const IMPORT = '@typescript-eslint/no-restricted-imports';
const PROPERTY = 'no-restricted-properties';
const SYNTAX = 'no-restricted-syntax';
const TS_COMMENT = '@typescript-eslint/ban-ts-comment';

const FORBIDDEN = [
  ['export const x: any = 1;', '@typescript-eslint/no-explicit-any'],
  ['// @ts-ignore\nexport {};', TS_COMMENT],
  ['// @ts-expect-error: a reason\nexport {};', TS_COMMENT],
  ['// @ts-nocheck\nexport {};', TS_COMMENT],

  ["export const reply = fetch('/');", GLOBAL],
  ['export const request = new XMLHttpRequest();', GLOBAL],
  ["export const socket = new WebSocket('/');", GLOBAL],
  ["export const source = new EventSource('/');", GLOBAL],
  ["export const reply = globalThis.fetch('/');", PROPERTY],
  ["export const reply = window.fetch('/');", PROPERTY],
  ["export const reply = self.fetch('/');", PROPERTY],
  ["export const reply = global.fetch('/');", PROPERTY],
  ["export const socket = new globalThis.WebSocket('/');", PROPERTY],
  ["export { fetch } from 'expo/fetch';", IMPORT],
  ["export { File } from 'expo-file-system';", IMPORT],
  ["export { request } from 'node:http';", IMPORT],
  ["export { request } from 'node:https';", IMPORT],
  ["export { request } from 'https';", IMPORT],
  ["export { connect } from 'node:http2';", IMPORT],
  ["export { connect } from 'node:net';", IMPORT],
  ["export { connect } from 'node:tls';", IMPORT],
  ["export { createSocket } from 'node:dgram';", IMPORT],
  ["export { request } from 'undici';", IMPORT],
  ["export { Pool } from 'pg';", IMPORT],
  ["export { default } from 'pg/lib/client.js';", IMPORT],
  ["export const pg = import('pg');", SYNTAX],
  ["export const http = import('node:http');", SYNTAX],

  ['export const now = Date.now();', PROPERTY],
  ['export const now = new Date();', SYNTAX],
  ['export const now = Date();', SYNTAX],
  ['export const now = globalThis.Date.now();', PROPERTY],
  ['export const now = new globalThis.Date();', PROPERTY],
  ['export const now = performance.now();', GLOBAL],
  ['export const now = globalThis.performance.now();', PROPERTY],
  ["export { performance } from 'node:perf_hooks';", IMPORT],

  ["export { DatabaseSync } from 'node:sqlite';", IMPORT],
  ["export const sqlite = import('node:sqlite');", SYNTAX],
  ['export const sqlite = import(`node:sqlite`);', SYNTAX],
  ["export const sqlite = process.getBuiltinModule('node:sqlite');", SYNTAX],
  ["import module from 'node:module';\nexport const load = module.createRequire('/');", SYNTAX],
];

for (const [code, rule] of FORBIDDEN) {
  test(`reports ${code.replaceAll('\n', ' ')}`, async () => {
    assert.deepEqual(await reportedRules(code, FEATURE_FILE), [rule]);
  });
}

const HAS_RECIPE = 'declare function hasRecipe(id: string): Promise<boolean>;\n';
const PROMISE_CODE = [
  [`${HAS_RECIPE}hasRecipe('a');`, '@typescript-eslint/no-floating-promises'],
  [`${HAS_RECIPE}if (hasRecipe('a')) throw new Error();`, '@typescript-eslint/no-misused-promises'],
  ["export const title = await 'Soup';", '@typescript-eslint/await-thenable'],
];
for (const [code, rule] of PROMISE_CODE) {
  test(`the server may not write ${code.replaceAll('\n', ' ')}`, async () => {
    for (const path of [FEATURE_FILE, 'server/src/recipes/recipes.test.ts']) {
      assert.deepEqual(await reportedRules(code, path), [rule]);
    }
  });
}

test('the server may wait for a promise, or mark it as left on purpose', async () => {
  const waited = "if (await hasRecipe('a')) throw new Error();";
  const left = "void hasRecipe('a');\nhasRecipe('b').catch(() => {});";
  for (const code of [waited, left]) {
    assert.deepEqual(await reportedRules(`${HAS_RECIPE}${code}\nexport {};`, FEATURE_FILE), []);
  }
});

test('only the pool of PostgreSQL may give a promise to a property typed as giving nothing', async () => {
  const MISUSED = '@typescript-eslint/no-misused-promises';
  const pool_file = 'server/src/ports/postgres/postgres-database.ts';
  const property = 'export const hooks: { onConnect: () => void } = { onConnect: async () => {} };';
  const argument = '[1].forEach(async () => {});\nexport {};';

  assert.deepEqual(await reportedRules(property, pool_file), []);
  for (const path of [FEATURE_FILE, 'server/src/ports/postgres/migrate.ts']) {
    assert.deepEqual(await reportedRules(property, path), [MISUSED]);
  }
  for (const [code, rule] of [...PROMISE_CODE, [argument, MISUSED]]) {
    assert.deepEqual(await reportedRules(code, pool_file), [rule]);
  }
});

const CONSOLE_CODE = [
  ["console.log('words');", GLOBAL],
  ["const { log } = console;\nlog('words');", GLOBAL],
  ["globalThis.console.log('words');", PROPERTY],
  ["window.console.log('words');", PROPERTY],
  ["self.console.log('words');", PROPERTY],
  ["global.console.log('words');", PROPERTY],
  ["const { console: written } = globalThis;\nwritten.log('words');", PROPERTY],
  ["export { log } from 'node:console';", IMPORT],
];
for (const [code, rule] of CONSOLE_CODE) {
  test(`the client may not write to the console by ${code.replaceAll('\n', ' ')}`, async () => {
    for (const path of ['auth/sign-out.ts', 'api/request.ts', 'device/system-device.ts']) {
      assert.deepEqual(await reportedRules(code, `client/src/${path}`), [rule]);
    }
    for (const path of ['client/src/testing/console-calls.ts', 'server/src/index.ts']) {
      assert.deepEqual(await reportedRules(code, path), []);
    }
  });
}

test('reports a file over 400 lines', async () => {
  assert.deepEqual(await reportedRules('export {};\n'.repeat(400), FEATURE_FILE), []);
  assert.deepEqual(await reportedRules('export {};\n'.repeat(401), FEATURE_FILE), ['max-lines']);
});

for (const name of ['data', 'info', 'temp', 'result', 'utils', 'manager', 'process', 'handle']) {
  test(`reports the name ${name}`, async () => {
    assert.deepEqual(await reportedRules(`export function ${name}() {}`, FEATURE_FILE), [
      'id-denylist',
    ]);
  });
}

for (const extension of ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts']) {
  test(`applies to a .${extension} file`, async () => {
    const code = "export const seen = [Date.now(), fetch('/')];";
    for (const folder of ['client/src/health', 'server/src/health', 'shared/src']) {
      assert.deepEqual(await reportedRules(code, `${folder}/a.${extension}`), [PROPERTY, GLOBAL]);
    }
  });
}

test('an eslint-disable comment does not silence a rule', async () => {
  const code = '/* eslint-disable */\nexport const now = Date.now();';
  const reported = await reportedRules(code, FEATURE_FILE);
  assert.ok(reported.includes(PROPERTY));
  assert.equal(reported.length, 2);
});

const NETWORK_CODE = [
  "export const reply = fetch('/');",
  "export const reply = globalThis.fetch('/');",
  "export { fetch } from 'expo/fetch';",
  "export const http = import('node:http');",
  "export { Pool } from 'pg';",
  "export const pg = import('pg');",
];
const CLOCK_CODE = [
  'export const now = Date.now();',
  'export const now = new Date();',
  'export const now = performance.now();',
];
const FILES_CODE = [
  "export { File } from 'expo-file-system';",
  "export { File } from 'expo-file-system/next';",
  "export { downloadAsync } from 'expo-file-system/legacy';",
  "export { File } from 'expo-file-system/build/File';",
  "export const files = import('expo-file-system');",
  "export const files = import('expo-file-system/next');",
];
const SQLITE_CODE = [
  "export { DatabaseSync } from 'node:sqlite';",
  "export const sqlite = import('node:sqlite');",
];

// Each file with the only code it is let off for.
const ALLOWED_CODE = [
  ['client/src/api/request.ts', NETWORK_CODE],
  ['server/src/testing/test-server.ts', NETWORK_CODE],
  ['client/src/device/system-device.ts', CLOCK_CODE],
  ['client/src/pictures/phone-pictures.ts', FILES_CODE],
  ['server/src/ports/system-clock.ts', CLOCK_CODE],
  ['server/src/ports/sqlite-database.ts', SQLITE_CODE],
  ['server/src/ports/resend-mail.ts', NETWORK_CODE],
  ['server/src/ports/google-http.ts', NETWORK_CODE],
  ['server/src/ports/azure-backup-store.ts', NETWORK_CODE],
  ['server/src/ports/managed-identity.ts', NETWORK_CODE],
  ['server/src/ports/postgres/column-types.ts', NETWORK_CODE],
  ['server/src/ports/postgres/migrate.ts', NETWORK_CODE],
  ['server/src/ports/postgres/postgres-database.ts', NETWORK_CODE],
  ['server/src/ports/postgres/sign-in.ts', NETWORK_CODE],
  ['server/src/testing/postgres-stub.ts', NETWORK_CODE],
  ['server/src/testing/test-database.ts', NETWORK_CODE],
  // Neighbours of those files, which are let off nothing.
  ['client/src/device/device.ts', []],
  ['client/src/pictures/web-pictures.ts', []],
  ['client/src/app/index.tsx', []],
  ['client/src/session.ts', []],
  ['server/src/api/routes.ts', []],
  ['server/src/testing/seed.ts', []],
  ['server/src/ports/memory-mail.ts', []],
  ['server/src/ports/google.ts', []],
  ['server/src/auth/google-sign-in.ts', []],
  ['server/src/ports/backup-store.ts', []],
  ['server/src/ports/postgres/database.ts', []],
  ['server/src/ports/postgres/start-database.ts', []],
  ['server/src/backups/daily-backup.ts', []],
];

for (const [path, allowed_code] of ALLOWED_CODE) {
  test(`${path} may use ${allowed_code.length ? 'what it wraps, and nothing else' : 'none of it'}`, async () => {
    for (const code of [...NETWORK_CODE, ...FILES_CODE, ...CLOCK_CODE, ...SQLITE_CODE]) {
      const reported = await reportedRules(code, path);
      assert.equal(reported.length === 0, allowed_code.includes(code), code);
    }
  });
}

test('allows a date made from a given instant, and a type from a network module', async () => {
  assert.deepEqual(await reportedRules('export const day = new Date(0);', FEATURE_FILE), []);
  const type_import = "import type { Server } from 'node:http';\nexport type Running = Server;";
  assert.deepEqual(await reportedRules(type_import, FEATURE_FILE), []);
  const other_package = "export { File } from 'expo-file-system-other';";
  assert.deepEqual(await reportedRules(other_package, FEATURE_FILE), []);
});
