import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const PLACEHOLDER_NAMES = [
  'data',
  'info',
  'temp',
  'result',
  'utils',
  'manager',
  'process',
  'handle',
];

/** What only an implementation behind an interface may touch: by global name, by module, by syntax. */
const NETWORK = {
  message: 'Call the server through client/src/api/.',
  globals: ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'],
  modules: [
    'expo/fetch',
    'undici',
    ...bothSpellings('http', 'https', 'http2', 'net', 'tls', 'dgram'),
  ],
  // The driver of PostgreSQL, by its name and by every path in it.
  module_patterns: ['^pg(?![-\\w])'],
};
/** A package that also sends and fetches files, by its name and by every path in it. */
const PHONE_FILES = {
  message: 'Only client/src/pictures/phone-pictures.ts reaches the files on the phone.',
  module_patterns: ['^expo-file-system(?![-\\w])'],
};
const CLOCK = {
  message: 'Take the time from the Clock port.',
  globals: ['performance'],
  modules: bothSpellings('perf_hooks'),
  // `Date` itself is allowed, to make a date from a given instant.
  properties: [{ object: 'Date', property: 'now' }, ...onGlobalObjects('Date')],
  syntax: [
    "NewExpression[callee.name='Date'][arguments.length=0]",
    "CallExpression[callee.name='Date']",
  ],
};
const CONSOLE = {
  message: 'The client writes nothing to the console.',
  globals: ['console'],
  modules: bothSpellings('console'),
};
const SQLITE = {
  message: 'Take the Database port instead.',
  modules: ['node:sqlite'],
};

const UNTRACEABLE_IMPORTS = [
  {
    selector: "ImportExpression[source.type!='Literal']",
    message: 'Write the path as a plain string, so that the import rules can read it.',
  },
  {
    selector: 'Identifier[name=/^(createRequire|getBuiltinModule)$/]',
    message: 'Use import, so that the import rules can read the path.',
  },
];

function bothSpellings(...names) {
  return names.flatMap((name) => [name, `node:${name}`]);
}

function onGlobalObjects(property) {
  return ['globalThis', 'window', 'self', 'global'].map((object) => ({ object, property }));
}

/** The rules that keep the given kinds of I/O out of a file. */
function forbid(...kinds) {
  const list = (entries) =>
    kinds.flatMap((kind) => entries(kind).map((entry) => ({ ...entry, message: kind.message })));

  return {
    'no-restricted-globals': [
      'error',
      ...list(({ globals = [] }) => globals.map((name) => ({ name }))),
    ],
    'no-restricted-properties': [
      'error',
      ...list(({ globals = [], properties = [] }) => [
        ...globals.flatMap(onGlobalObjects),
        ...properties,
      ]),
    ],
    // A type is erased, so importing one reaches nothing.
    '@typescript-eslint/no-restricted-imports': [
      'error',
      {
        paths: list(({ modules = [] }) =>
          modules.map((name) => ({ name, allowTypeImports: true })),
        ),
        patterns: list(({ module_patterns = [] }) =>
          module_patterns.map((regex) => ({ regex, allowTypeImports: true })),
        ),
      },
    ],
    'no-restricted-syntax': [
      'error',
      ...UNTRACEABLE_IMPORTS,
      ...list(({ modules = [], module_patterns = [], syntax = [] }) => [
        ...modules.map((name) => ({ selector: `ImportExpression[source.value='${name}']` })),
        ...module_patterns.map((regex) => ({
          selector: `ImportExpression[source.value=/${regex}/]`,
        })),
        ...syntax.map((selector) => ({ selector })),
      ]),
    ],
  };
}

export default defineConfig(
  globalIgnores(['**/dist/', '**/.expo/', '**/expo-env.d.ts', '.claude/', 'tooling/fixtures/']),
  tseslint.configs.recommended,
  {
    // Named in full: eslint skips a file whose extension no entry names, without saying so.
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
    // An eslint-disable comment has no effect, and is itself reported.
    linterOptions: { noInlineConfig: true },
    // Declared so that reading process.env is not taken for a variable named `process`.
    languageOptions: { globals: { ['process']: 'readonly' } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': true, 'ts-expect-error': true, 'ts-nocheck': true },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'id-denylist': ['error', ...PLACEHOLDER_NAMES],
      'max-lines': ['error', { max: 400 }],
      ...forbid(NETWORK, PHONE_FILES, CLOCK, SQLITE),
    },
  },
  {
    // These rules read types, so each file is linted with the tsconfig.json beside it.
    files: ['server/src/**/*.{ts,tsx,mts,cts}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        // The runner waits for a test by itself.
        { allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: 'test' }] },
      ],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    // The pool waits for what `onConnect` gives, but the types of `pg` say that it gives nothing.
    // The file is standard-owned, so it is not changed here. Every other check stays on.
    files: ['server/src/ports/postgres/postgres-database.ts'],
    rules: {
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { properties: false } },
      ],
    },
  },
  { files: ['client/src/**'], rules: forbid(NETWORK, PHONE_FILES, CLOCK, SQLITE, CONSOLE) },
  // The implementations behind the interfaces, each let off its own rule only.
  { files: ['client/src/api/**'], rules: forbid(PHONE_FILES, CLOCK, SQLITE, CONSOLE) },
  // It deletes the files that the picker leaves.
  {
    files: ['client/src/pictures/phone-pictures.ts'],
    rules: forbid(NETWORK, CLOCK, SQLITE, CONSOLE),
  },
  {
    files: ['client/src/device/system-device.ts'],
    rules: forbid(NETWORK, PHONE_FILES, SQLITE, CONSOLE),
  },
  // Tests use it to see that nothing was written.
  {
    files: ['client/src/testing/console-calls.ts'],
    rules: forbid(NETWORK, PHONE_FILES, CLOCK, SQLITE),
  },
  // Tests reach the running app over HTTP.
  { files: ['server/src/testing/test-server.ts'], rules: forbid(PHONE_FILES, CLOCK, SQLITE) },
  { files: ['server/src/ports/system-clock.ts'], rules: forbid(NETWORK, PHONE_FILES, SQLITE) },
  { files: ['server/src/ports/sqlite-database.ts'], rules: forbid(NETWORK, PHONE_FILES, CLOCK) },
  {
    files: [
      'server/src/ports/azure-backup-store.ts',
      'server/src/ports/gemini-recipe-ai.ts',
      'server/src/ports/google-http.ts',
      'server/src/ports/kroger-http.ts',
      'server/src/ports/managed-identity.ts',
      'server/src/ports/postgres/column-types.ts',
      'server/src/ports/postgres/migrate.ts',
      'server/src/ports/postgres/postgres-database.ts',
      'server/src/ports/postgres/sign-in.ts',
      // It asks node:net only what an address means.
      'server/src/ports/public-address.ts',
      'server/src/ports/public-request.ts',
      // These three connect to a server of their own on this machine.
      'server/src/ports/backup-upload.test.ts',
      'server/src/ports/public-request.test.ts',
      'server/src/testing/stalling-server.ts',
      // The stand-in for a PostgreSQL server, and the client of a real one.
      'server/src/testing/postgres-stub.ts',
      'server/src/testing/test-database.ts',
      'server/src/ports/resend-mail.ts',
      'server/src/ports/youtube-video-facts.ts',
    ],
    rules: forbid(PHONE_FILES, CLOCK, SQLITE),
  },
);
