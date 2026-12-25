import assert from 'node:assert/strict';
import { test } from 'node:test';

import { versionCheckSchema } from './index.ts';

const FINDING = {
  kind: 'proportion',
  text: 'There is twice the flour and the same milk.',
  step_number: null,
  ingredient_name: 'flour',
};
const CHECK = { summary: 'The batter is too dry.', findings: [FINDING], checked_at_ms: 1 };

test('a check may have found nothing, and a finding may be about no step or ingredient', () => {
  assert.deepEqual(versionCheckSchema.parse(CHECK), CHECK);
  assert.deepEqual(versionCheckSchema.parse({ ...CHECK, findings: [] }).findings, []);
  const about_nothing = { ...FINDING, ingredient_name: ' ' };
  const [finding] = versionCheckSchema.parse({ ...CHECK, findings: [about_nothing] }).findings;
  assert.equal(finding?.ingredient_name, null);
});

for (const [name, fields] of Object.entries({
  'of an unknown kind': { kind: 'taste' },
  'without words': { text: ' ' },
  'with too many words': { text: 'a'.repeat(501) },
  'about step 0': { step_number: 0 },
})) {
  test(`a finding ${name} is refused`, () => {
    const findings = [{ ...FINDING, ...fields }];
    assert.equal(versionCheckSchema.safeParse({ ...CHECK, findings }).success, false);
  });
}
