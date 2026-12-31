// Proves that the check of the standard-owned files refuses a change to one, and that lint runs it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const repository_root = join(import.meta.dirname, '..');
const owned_paths = Object.keys(
  JSON.parse(readFileSync(join(repository_root, 'standard.json'), 'utf8')).files,
);

function runCheck(folder) {
  const script = join(repository_root, 'tooling/check-standard.js');
  return spawnSync(process.execPath, [script], { cwd: folder, encoding: 'utf8' });
}

test('one more character in any standard-owned file fails the check', (t) => {
  const copy = mkdtempSync(join(tmpdir(), 'standard-'));
  t.after(() => rmSync(copy, { recursive: true }));
  for (const path of ['standard.json', ...owned_paths]) {
    cpSync(join(repository_root, path), join(copy, path));
  }
  assert.equal(runCheck(copy).status, 0);

  for (const path of owned_paths) {
    const text = readFileSync(join(copy, path), 'utf8');
    writeFileSync(join(copy, path), `${text} `);
    const { status, stderr } = runCheck(copy);
    assert.equal(status, 1, path);
    assert.ok(stderr.includes(`${path} differs from the standard`), path);
    writeFileSync(join(copy, path), text);
  }
});

test('lint runs the check', () => {
  const { scripts } = JSON.parse(readFileSync(join(repository_root, 'package.json'), 'utf8'));
  assert.ok(scripts.lint.split(' && ').includes('node tooling/check-standard.js'));
});
