import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { AiNotSetUpError } from '../ports/index.ts';
import { addMember, mailedToken, type TestMember } from '../testing/members.ts';
import { ADAS_CLAIMS, signInWithGoogle, standInGoogle } from '../testing/google.ts';
import { ADAS_ITEM, standInKroger } from '../testing/kroger.ts';
import { EGGS, MISSED, rereadAs, send, withLines } from '../testing/mistake-reports.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { importLink, typeRecipe, VIDEO_URL } from '../testing/recipes.ts';
import { recreate } from '../testing/recreations.ts';
import { startTestServer, TEST_ADMIN_EMAIL, type TestServer } from '../testing/test-server.ts';

interface WriteCase {
  name: string;
  /** The write that fails, after others have been made. */
  failing_write: RegExp;
  /** Tables that are rightly written before the wait that the failing write follows. */
  written_before_wait?: string[];
  /** Makes what the request needs, and returns the request. */
  prepare(members: {
    server: TestServer;
    kroger: ReturnType<typeof standInKroger>;
    ada: TestMember;
    bob: TestMember;
  }): Promise<() => Promise<Response>>;
}

const CASES: WriteCase[] = [
  {
    name: 'accepting an invitation',
    failing_write: /^DELETE FROM invitations WHERE token_hash/,
    async prepare({ server, ada }) {
      const eve = addMember(server, 'eve@example.test');
      await ada.api('POST', '/household/invitations', { email: eve.email });
      const body = {
        token: mailedToken(server, eve.email),
        is_household_deletion_confirmed: true,
      };
      return () => eve.api('POST', '/invitations/accept', body);
    },
  },
  {
    name: 'leaving a household',
    failing_write: /^DELETE FROM households/,
    prepare:
      async ({ bob }) =>
      () =>
        bob.api('POST', '/household/leave'),
  },
  {
    name: 'removing a member',
    failing_write: /^DELETE FROM households/,
    prepare:
      async ({ ada, bob }) =>
      () =>
        ada.api('DELETE', `/household/members/${bob.id}`),
  },
  {
    name: 'deleting an account',
    failing_write: /^DELETE FROM sign_ups WHERE email/,
    prepare:
      async ({ bob }) =>
      () =>
        bob.api('DELETE', '/account'),
  },
  {
    name: 'confirming a sign-up',
    failing_write: /^DELETE FROM sign_ups WHERE email/,
    async prepare({ server }) {
      const email = 'eve@example.test';
      const body = { email, password: 'eve-password-1' };
      await server.api('POST', '/sign-up', { body });
      const token = mailedToken(server, email);
      return () => server.api('POST', '/sign-up/confirm', { body: { token } });
    },
  },
  {
    name: 'signing up with Google',
    failing_write: /^INSERT INTO sessions/,
    async prepare({ server }) {
      const [{ email }, password] = [ADAS_CLAIMS, 'ada-password-1'];
      await server.api('POST', '/sign-up', { body: { email, password } });
      return () => signInWithGoogle(server);
    },
  },
  {
    name: 'joining an account with Google',
    failing_write: /^INSERT INTO sessions/,
    async prepare({ server }) {
      addMember(server, ADAS_CLAIMS.email);
      return () => signInWithGoogle(server);
    },
  },
  {
    name: 'resetting a password',
    failing_write: /^DELETE FROM sessions WHERE member_id/,
    async prepare({ server, ada }) {
      await server.api('POST', '/password-reset', { body: { email: ada.email } });
      const body = { token: mailedToken(server, ada.email), password: 'new-password' };
      return () => server.api('POST', '/password-reset/confirm', { body });
    },
  },
  {
    name: 'adding a recipe',
    failing_write: /^INSERT INTO recipe_versions/,
    prepare:
      async ({ ada }) =>
      () =>
        ada.api('POST', '/recipes', { id: randomUUID(), content: PANCAKES }),
  },
  {
    name: 'importing a link the site has',
    failing_write: /^INSERT INTO recipe_versions/,
    async prepare({ server, ada }) {
      await importLink(addMember(server, 'eve@example.test'));
      return () => ada.api('POST', '/recipes/import', { id: randomUUID(), url: VIDEO_URL });
    },
  },
  {
    name: 'adding a version',
    failing_write: /^UPDATE recipes SET current_version_id/,
    async prepare({ ada }) {
      const { id } = await typeRecipe(ada);
      const body = { id: randomUUID(), content: PANCAKES, change_summary: 'Less salt' };
      return () => ada.api('POST', `/recipes/${id}/versions`, body);
    },
  },
  {
    name: 'starting another trip to Kroger',
    failing_write: /^INSERT INTO kroger_trips/,
    async prepare({ ada }) {
      const { id: recipe_id } = await typeRecipe(ada);
      const body = { recipe_id, items: [ADAS_ITEM], returns_to: 'website' };
      await ada.api('POST', '/kroger/trips', body);
      return () => ada.api('POST', '/kroger/trips', body);
    },
  },
  {
    name: 'finishing a trip to Kroger',
    failing_write: /^DELETE FROM kroger_trips WHERE expires_at_ms/,
    async prepare({ ada, kroger }) {
      const { id: recipe_id } = await typeRecipe(ada);
      await ada.api('POST', '/kroger/trips', {
        ...{ recipe_id, items: [ADAS_ITEM], returns_to: 'website' },
      });
      const body = { state: kroger.states.at(-1), code: 'a-code' };
      return () => ada.api('POST', '/kroger/trips/finish', body);
    },
  },
  {
    name: 'reporting a mistake',
    failing_write: /^UPDATE recipes SET current_version_id/,
    async prepare({ ada }) {
      const recipe = await importLink(ada);
      return () => send(ada, recipe, MISSED);
    },
  },
  {
    name: 'keeping a report with the use that reads its source again',
    failing_write: /^INSERT INTO ai_uses/,
    async prepare({ ada }) {
      const recipe = await importLink(ada);
      return () => send(ada, recipe, MISSED);
    },
  },
  {
    name: 'reporting a mistake a second time',
    failing_write: /^UPDATE mistake_reports SET outcome = 'confirmed'/,
    async prepare({ server, ada }) {
      const eve = addMember(server, 'eve@example.test');
      await send(eve, await importLink(eve), MISSED);
      const recipe = await importLink(ada);
      return () => send(ada, recipe, MISSED);
    },
  },
  {
    name: 'correcting a source after a new reading',
    failing_write: /^UPDATE mistake_reports SET outcome = 'confirmed'/,
    written_before_wait: ['ai_uses'],
    async prepare({ server, ada }) {
      const recipe = await importLink(ada);
      server.recipe_ai.read = async () => {
        throw new AiNotSetUpError();
      };
      await send(ada, recipe, MISSED);
      rereadAs(server, withLines(EGGS));
      return () => send(ada, recipe, MISSED);
    },
  },
  {
    name: 'saving a recreation',
    failing_write: /^INSERT INTO recipe_versions/,
    async prepare({ server, ada }) {
      const recreation_id = await recreate(addMember(server, 'eve@example.test'), 'Omelette');
      const body = { id: randomUUID(), recreation_id };
      return () => ada.api('POST', '/recipes/from-recreation', body);
    },
  },
  {
    name: 'removing a recreation',
    failing_write: /^DELETE FROM recreation_names/,
    async prepare({ server, ada }) {
      const recreation_id = await recreate(ada, 'Omelette');
      const admin = addMember(server, TEST_ADMIN_EMAIL);
      return () => admin.api('DELETE', `/admin/recreations/${recreation_id}`);
    },
  },
  {
    name: 'asking for a removal',
    failing_write: /^UPDATE sources SET is_hidden/,
    async prepare({ server, ada }) {
      await importLink(ada);
      const body = { address: VIDEO_URL, reason: 'It is mine.' };
      return () => server.api('POST', '/removal-requests', { body });
    },
  },
];

function everyRow({ database }: TestServer, left_out: string[]) {
  const tables = database
    .all("SELECT name FROM sqlite_schema WHERE type = 'table'")
    .filter(({ name }) => !left_out.includes(String(name)));
  return tables.map(({ name }) => [name, database.all(`SELECT * FROM ${String(name)}`)]);
}

for (const { name, failing_write, written_before_wait = [], prepare } of CASES) {
  test(`${name} leaves nothing half-done when a write fails`, async (t) => {
    const kroger = standInKroger();
    const server = await startTestServer({ google: standInGoogle(), kroger });
    t.after(server.stop);
    const ada = addMember(server, 'ada@example.test');
    const bob = addMember(server, 'bob@example.test', ada.household_id);
    const send = await prepare({ server, kroger, ada, bob });
    const before = everyRow(server, written_before_wait);
    server.database.interrupt(failing_write, () => {
      throw new Error('the disk is full');
    });

    assert.equal((await send()).status, 500);

    assert.match(String(server.logged_errors[0]), /the disk is full/);
    assert.deepEqual(everyRow(server, written_before_wait), before);
  });
}
