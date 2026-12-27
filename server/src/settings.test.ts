import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseSettings } from './settings.ts';

test('every setting has a default', () => {
  assert.deepEqual(parseSettings({}), {
    host: '127.0.0.1',
    port: 3000,
    data_dir: 'data',
    database_path: 'data/forkthisrecipe.db',
    public_url: 'http://127.0.0.1:3000',
    visitor_header: undefined,
    resend_api_key: undefined,
    mail_from: 'Fork This Recipe <no-reply@mail.forkthisrecipe.com>',
    google: undefined,
    kroger: undefined,
    kroger_missing_setting: undefined,
    gemini_api_key: undefined,
    gemini_model: 'gemini-3.1-flash-lite',
    backup_container_url: undefined,
    identity_endpoint: undefined,
    identity_header: undefined,
    allowance_limits: {
      admin_emails: [],
      beta_uses_per_day: 20,
      free_uses_per_month: 5,
      site_uses_per_day: 300,
    },
  });
});

test('reads a port', () => {
  assert.equal(parseSettings({ PORT: '8080' }).port, 8080);
});

for (const port of ['', ' ', 'three thousand', '80.5', '-1', '0x50', '65536']) {
  test(`refuses "${port}" as a port, naming the setting`, () => {
    assert.throws(() => parseSettings({ PORT: port }), /PORT must be a whole number, 0 to 65535/);
  });
}

test('the database is in the data folder unless it has a path of its own', () => {
  const DATA_DIR = '/home/data';
  assert.equal(parseSettings({ DATA_DIR }).database_path, '/home/data/forkthisrecipe.db');
  assert.equal(parseSettings({ DATA_DIR, DATABASE_PATH: 'my.db' }).database_path, 'my.db');
});

test('the public address loses a slash at its end, so that a path can follow it', () => {
  assert.equal(parseSettings({ PUBLIC_URL: 'https://a.test/' }).public_url, 'https://a.test');
});

for (const address of [
  '',
  'forkthisrecipe.com',
  'ftp://a.test',
  'https://a.test/?q=1',
  'https://a.test/a b',
  'https://a.test\nSitemap:',
]) {
  test(`refuses ${JSON.stringify(address)} as the public address, naming the setting`, () => {
    assert.throws(() => parseSettings({ PUBLIC_URL: address }), /PUBLIC_URL/);
  });
}

test('reads the name of the header holding the visitor address', () => {
  const { visitor_header } = parseSettings({ VISITOR_HEADER: 'X-Visitor' });
  assert.equal(visitor_header, 'X-Visitor');
  assert.throws(() => parseSettings({ VISITOR_HEADER: 'two words' }), /VISITOR_HEADER/);
});

for (const sender of ['hello@mail.example.com', 'Fork This Recipe <hello@mail.example.com>']) {
  test(`reads "${sender}" as the sender of mail`, () => {
    assert.equal(parseSettings({ MAIL_FROM: sender }).mail_from, sender);
  });
}

for (const sender of [
  '',
  'Fork This Recipe',
  'hello@localhost',
  'Fork This Recipe hello@example.com',
]) {
  test(`refuses "${sender}" as the sender of mail, naming the setting`, () => {
    const environment = { RESEND_API_KEY: 're_not_a_key', MAIL_FROM: sender };
    assert.throws(() => parseSettings(environment), /MAIL_FROM must be an email address/);
  });
}

for (const api_key of ['', 'sk_not_a_key', 're_', 're_not_a_key\n', 're_not a key']) {
  test(`refuses ${JSON.stringify(api_key)} as a Resend key, without repeating it`, () => {
    assert.throws(
      () => parseSettings({ RESEND_API_KEY: api_key }),
      ({ message }: Error) =>
        message.includes('RESEND_API_KEY must be a Resend key') &&
        (api_key.trim().length < 4 || !message.includes(api_key.trim())),
    );
  });
}

const GOOGLE = {
  GOOGLE_CLIENT_ID: '1234567890-abc123.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'not-a-google-client-secret',
};

test('Google is used once both its settings are there', () => {
  assert.deepEqual(parseSettings(GOOGLE).google, {
    client_id: GOOGLE.GOOGLE_CLIENT_ID,
    client_secret: GOOGLE.GOOGLE_CLIENT_SECRET,
  });
});

test('the Google secret may be saved before the client id, which turns signing in on', () => {
  const { GOOGLE_CLIENT_SECRET } = GOOGLE;
  assert.equal(parseSettings({ GOOGLE_CLIENT_SECRET }).google, undefined);
});

test('refuses a Google client id with no secret, naming the setting', () => {
  const { GOOGLE_CLIENT_ID } = GOOGLE;
  assert.throws(() => parseSettings({ GOOGLE_CLIENT_ID }), /GOOGLE_CLIENT_SECRET must be set/);
});

for (const client_id of [
  '',
  'abc123.apps.googleusercontent.com',
  '1234567890-abc123.example.com',
  '1234567890-abc123.apps.googleusercontent.com.example.com',
  ' 1234567890-abc123.apps.googleusercontent.com',
]) {
  test(`refuses "${client_id}" as a Google client id, naming the setting`, () => {
    const environment = { ...GOOGLE, GOOGLE_CLIENT_ID: client_id };
    assert.throws(() => parseSettings(environment), /GOOGLE_CLIENT_ID must be/);
  });
}

for (const secret of ['', 'too-short', 'two words that are long enough', GOOGLE.GOOGLE_CLIENT_ID]) {
  test(`refuses ${JSON.stringify(secret)} as the Google secret, without repeating it`, () => {
    assert.throws(
      () => parseSettings({ ...GOOGLE, GOOGLE_CLIENT_SECRET: secret }),
      ({ message }: Error) =>
        message.includes('GOOGLE_CLIENT_SECRET must be') && (!secret || !message.includes(secret)),
    );
  });
}

for (const api_key of ['', 'too-short', 'two words that are long enough', `${'a'.repeat(30)}\n`]) {
  test(`refuses ${JSON.stringify(api_key)} as a Gemini key, without repeating it`, () => {
    assert.throws(
      () => parseSettings({ GEMINI_API_KEY: api_key }),
      ({ message }: Error) =>
        message.includes('GEMINI_API_KEY must be') &&
        (!api_key || !message.includes(api_key.trim())),
    );
  });
}

test('reads a Gemini key and a model', () => {
  const GEMINI_API_KEY = 'not.a-gemini_key-at-all';
  const { gemini_api_key, gemini_model } = parseSettings({
    GEMINI_API_KEY,
    GEMINI_MODEL: 'gemini-9-pro',
  });
  assert.deepEqual([gemini_api_key, gemini_model], [GEMINI_API_KEY, 'gemini-9-pro']);
  assert.throws(() => parseSettings({ GEMINI_MODEL: 'models/../x' }), /GEMINI_MODEL must be/);
});

test('reads the admins as addresses are stored, however they are typed', () => {
  const admins = (ADMIN_EMAILS: string) =>
    parseSettings({ ADMIN_EMAILS }).allowance_limits.admin_emails;
  assert.deepEqual(admins(' Ada@Example.com, bob@example.com ,'), [
    'ada@example.com',
    'bob@example.com',
  ]);
  assert.deepEqual(admins(''), []);
  assert.throws(() => admins('ada@example.com bob'), /ADMIN_EMAILS must be/);
});

for (const [name, field] of [
  ['BETA_USES_PER_DAY', 'beta_uses_per_day'],
  ['FREE_USES_PER_MONTH', 'free_uses_per_month'],
  ['SITE_USES_PER_DAY', 'site_uses_per_day'],
] as const) {
  test(`reads ${name}, and refuses what is not a whole number`, () => {
    assert.equal(parseSettings({ [name]: '0' }).allowance_limits[field], 0);
    for (const uses of ['', '-1', '1.5', 'many']) {
      assert.throws(() => parseSettings({ [name]: uses }), new RegExp(`${name} must be a whole`));
    }
  });
}

test('reads the container for backups, and the identity the host gives the server', () => {
  const settings = parseSettings({
    BACKUP_CONTAINER_URL: 'https://account1.blob.core.windows.net/daily-backups',
    IDENTITY_ENDPOINT: 'http://127.0.0.1:4141/msi/token',
    IDENTITY_HEADER: 'not-an-identity-header',
  });
  assert.equal(
    settings.backup_container_url,
    'https://account1.blob.core.windows.net/daily-backups',
  );
  assert.equal(settings.identity_endpoint, 'http://127.0.0.1:4141/msi/token');
  assert.equal(settings.identity_header, 'not-an-identity-header');
});

for (const address of [
  '',
  'http://account1.blob.core.windows.net/backups',
  'https://account1.blob.core.windows.net',
  'https://account1.blob.core.windows.net/backups/',
  'https://account1.blob.core.windows.net/backups?sig=a',
  'https://account1.blob.core.windows.net.example.com/backups',
  'https://example.com/backups',
]) {
  test(`refuses "${address}" as the container for backups, naming the setting`, () => {
    assert.throws(
      () => parseSettings({ BACKUP_CONTAINER_URL: address }),
      /BACKUP_CONTAINER_URL must be/,
    );
  });
}

const KROGER = {
  KROGER_CLIENT_ID: 'fork-this-recipe-0123456789abcdef',
  KROGER_CLIENT_SECRET: 'not-a-kroger-client-secret',
};

test('Kroger is used once both its settings are there, whichever is saved first', () => {
  const { KROGER_CLIENT_ID, KROGER_CLIENT_SECRET } = KROGER;
  assert.deepEqual(parseSettings(KROGER).kroger, {
    client_id: KROGER_CLIENT_ID,
    client_secret: KROGER_CLIENT_SECRET,
  });
  assert.equal(parseSettings(KROGER).kroger_missing_setting, undefined);
  for (const [half, missing] of [
    [{ KROGER_CLIENT_ID }, 'KROGER_CLIENT_SECRET'],
    [{ KROGER_CLIENT_SECRET }, 'KROGER_CLIENT_ID'],
  ] as const) {
    const { kroger, kroger_missing_setting } = parseSettings(half);
    assert.deepEqual([kroger, kroger_missing_setting], [undefined, missing]);
  }
});

for (const [setting, wrong] of [
  ['KROGER_CLIENT_ID', ''],
  // It would end the name in the header that carries both.
  ['KROGER_CLIENT_ID', 'an-id:with-a-colon'],
  ['KROGER_CLIENT_SECRET', ''],
  ['KROGER_CLIENT_SECRET', 'too-short'],
  ['KROGER_CLIENT_SECRET', 'two words that are long enough'],
] as const) {
  test(`refuses ${JSON.stringify(wrong)} as ${setting}, without repeating it`, () => {
    assert.throws(
      () => parseSettings({ ...KROGER, [setting]: wrong }),
      ({ message }: Error) =>
        message.includes(`${setting} must be`) && (!wrong || !message.includes(wrong)),
    );
  });
}
