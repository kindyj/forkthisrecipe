// What an install may do: `.npmrc`, the `allowScripts` list in package.json, and the
// installs that CI runs. The npm that comes with Node 22 reads neither of the first two,
// so CI's installs also say `--ignore-scripts`, which every npm reads.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (...path) => readFileSync(join(import.meta.dirname, '..', ...path), 'utf8');
const { allowScripts } = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));

test('npm waits seven days for a new version and stops at an install script nobody ruled on', () => {
  const settings = read('.npmrc')
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'));

  assert.deepEqual(settings, ['min-release-age=7', 'strict-allow-scripts=true']);
});

test('no package may run an install script, and each one that has one is named', () => {
  const with_scripts = Object.entries(lock.packages)
    .filter(([, entry]) => entry.hasInstallScript)
    .map(([path]) => path.split('node_modules/').at(-1));

  assert.deepEqual(Object.keys(allowScripts).sort(), [...new Set(with_scripts)].sort());
  assert.ok(Object.values(allowScripts).every((is_allowed) => is_allowed === false));
});

test('every install in CI runs no scripts', () => {
  const installs = read('.github', 'workflows', 'ci.yml').match(/\bnpm (ci|i|install)\b.*/g);

  assert.deepEqual(installs, ['npm ci --ignore-scripts']);
});
