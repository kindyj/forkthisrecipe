import assert from 'node:assert/strict';
import { test } from 'node:test';

import { acceptInvitationRequestSchema } from './index.ts';

test('accepting an invitation does not confirm a deletion unless it says so', () => {
  assert.deepEqual(acceptInvitationRequestSchema.parse({ token: 'abc' }), {
    token: 'abc',
    is_household_deletion_confirmed: false,
  });
});
