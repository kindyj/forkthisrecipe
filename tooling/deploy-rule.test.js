// Runs the commands of docs/hosting.md, "Unattended deploys", as they are written there, on
// scratch repositories and with a stand-in for az. An agent copies them from the page.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';

import { findBash, run, scratchClone, scratchFolder } from './deploy-scratch-clone.js';

const page = readFileSync(join(import.meta.dirname, '..', 'docs', 'hosting.md'), 'utf8');
const [, after_heading] = page.replaceAll('\r\n', '\n').split('\n### Unattended deploys\n');
const [section] = after_heading.split(/\n##+ /);
const blocks = [...section.matchAll(/^ *```\w+\n([\s\S]*?)^ *```$/gm)].map(([, block]) => block);

/** The one block of the section that holds this text. */
function blockWith(text) {
  const found = blocks.filter((block) => block.includes(text));
  assert.equal(found.length, 1, `blocks with ${text}`);
  return found[0];
}

const MIGRATIONS = 'server/src/migrations.ts';
const FILES = {
  [MIGRATIONS]: "import { REPORTS } from './reports/migration.ts';\n",
  'server/src/reports/migration.ts': 'one\n',
  'server/src/ports/sqlite-database.ts': 'one\n',
  'docs/hosting.md': '### Unattended deploys\n',
};

/** A checkout at the live commit, and what the page's comparison prints for a tip after it. */
async function liveCheckout(t) {
  const folder = scratchFolder(t);
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  const env = Object.fromEntries(inherited);
  const shell = (commands) => run(findBash(), ['-c', commands], { cwd: folder, env });
  const commit = async (files, before = 'true') => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), content);
    }
    const commands = `set -e; ${before}; git add -A; git commit -q --allow-empty -m Change
      git update-ref refs/remotes/origin/main HEAD; git rev-parse HEAD`;
    const { status, output } = await shell(commands);
    assert.equal(status, 0, output);
    return output.trim();
  };
  await shell(`git init -q -b main; git config user.name Test; git config user.email test@example.com
    git config core.autocrlf false`);
  const live = await commit(FILES);
  const compare = (from) => shell(blockWith('NOT DECIDED').replace('<live commit>', from));
  return { live, commit, compare };
}

describe('the comparison', { concurrency: true }, () => {
  test('says nothing but that the database is the same, whatever else changed', async (t) => {
    const { live, commit, compare } = await liveCheckout(t);
    const tip = await commit({
      'server/src/settings.ts': 'const settings = {\n  NEW_SETTING: 1,\n};\n',
      'server/src/other.ts': 'process.env.NEW_SETTING;\n',
      'azure/origin-access.json': '{}\n',
      'scripts/deploy.sh': 'true\n',
      'scripts/deploy-package.sh': 'true\n',
      'server/tsconfig.build.json': '{}\n',
      'server/tsconfig.json': '{}\n',
      'tsconfig.base.json': '{}\n',
      '.github/workflows/ci.yml': 'name: ci\n',
      'docs/hosting.md': '### Unattended deploys\n\nChanged.\n',
    });
    assert.deepEqual(await compare(live), {
      status: 0,
      output: `COMPARED ${live} ${tip}\nDATABASE SAME\n`,
    });
  });

  const MOVE = 'git mv server/src/ports/sqlite-database.ts server/src/ports/moved.ts';
  const NEW_IMPORT = `${FILES[MIGRATIONS]}import { MORE } from './more.ts';\n`;
  // Each row: the test's name, the files changed, the file it names and a command run first.
  for (const [change, files, named, before] of [
    ['the list of migrations', { [MIGRATIONS]: `${FILES[MIGRATIONS]}// more\n` }, MIGRATIONS],
    [
      "a migration's own file",
      { 'server/src/reports/migration.ts': 'two\n' },
      'server/src/reports/migration.ts',
    ],
    [
      'a file that a new migration is in',
      { [MIGRATIONS]: NEW_IMPORT, 'server/src/more.ts': 'one\n' },
      'server/src/more.ts',
    ],
    [
      'how the database is opened',
      { 'server/src/ports/sqlite-database.ts': 'two\n' },
      'server/src/ports/sqlite-database.ts',
    ],
    ['where the database is opened', {}, 'server/src/ports/sqlite-database.ts', MOVE],
    ['a list of migrations that is gone', {}, MIGRATIONS, `git rm -q ${MIGRATIONS}`],
  ]) {
    test(`sees a database change in ${change}`, async (t) => {
      const { live, commit, compare } = await liveCheckout(t);
      await commit(files, before);
      const { output } = await compare(live);
      assert.match(output, /^DATABASE DIFFERS /m);
      assert.ok(output.includes(named), output);
      assert.doesNotMatch(output, /DATABASE SAME/);
    });
  }

  test('counts a list whose own files cannot be read as a database change', async (t) => {
    const { commit, compare } = await liveCheckout(t);
    const live = await commit({ [MIGRATIONS]: 'export const MIGRATIONS = [];\n' });
    await commit({ 'other.txt': 'one\n' });
    assert.match((await compare(live)).output, /^DATABASE DIFFERS /m);
  });

  test('does not decide without a live commit that is on main', async (t) => {
    const { live, commit, compare } = await liveCheckout(t);
    const off_main = await commit({ 'other.txt': 'one\n' });
    await commit({ 'new.txt': 'one\n' }, `git reset -q --hard ${live}`);
    for (const [from, reason] of [
      ['', 'the live commit is not 40 characters'],
      ['<live commit>', 'the live commit is not 40 characters'],
      ['HEAD', 'the live commit is not 40 characters'],
      ['1'.repeat(40), 'the live commit is not in this checkout'],
      [off_main, 'the live commit is not an ancestor of origin/main'],
    ]) {
      const answer = { status: 1, output: `NOT DECIDED: ${reason}\n` };
      assert.deepEqual(await compare(from), answer, `from "${from}"`);
    }
  });
});

describe('the backup read', { concurrency: true }, () => {
  // Stands in for the clock, at noon UTC on 2026-01-02. The page calls it in two ways.
  const NOON = `date() {
  if [ "$2" = -d ]; then command date -u -d "2026-01-02 12:00 UTC $3" "$4"
  else command date -u -d '2026-01-02 12:00 UTC' "$2"; fi
}
`;
  const backupOf = (time) => `forkthisrecipe-2026-01-${time}-00-00-000Z.db`;
  // Each row: the test's name, the names az lists, its exit code, and the word expected.
  for (const [backups, names, code, word] of [
    ['25 hours old', [backupOf('01T11'), backupOf('01T03')], 0, 'RECENT'],
    ['27 hours old', [backupOf('01T09')], 0, 'NOT RECENT'],
    ['in the future', [backupOf('02T14')], 0, 'NOT RECENT'],
    ['of another form', ['forkthisrecipe-newest.db'], 0, 'NOT RECENT'],
    ['missing', [], 0, 'NOT RECENT'],
    ['listed with an error', [backupOf('02T11')], 1, 'NOT RECENT'],
  ]) {
    test(`prints ${word} when the newest is ${backups}`, async (t) => {
      const az = `az() { printf '%s\\r\\n' ${names.join(' ')}; return ${code}; }\n`;
      const { output } = await run(findBash(), ['-c', NOON + az + blockWith('storage blob list')], {
        cwd: scratchFolder(t),
        env: process.env,
      });
      assert.match(output, new RegExp(`^${word} `), output);
    });
  }
});

describe('the words that decide what comes after a deploy', { concurrency: true }, () => {
  /** What the script prints when Azure never reports the end of a deploy, at once. */
  const NO_ANSWER = { NEWEST_DEPLOYMENT: 'after 1', DEPLOY_RECORD_WAIT_SECS: '1' };

  test('the line that allows the one retry is the last one the script prints', async (t) => {
    const { deploy } = await scratchClone(t);
    const { output } = await deploy(NO_ANSWER);
    const allowed = blockWith('DEPLOY FAILED').trim();
    assert.match(allowed, / 600 seconds: /);
    assert.equal(output.trimEnd().split('\n').at(-1), allowed.replace(' 600 ', ' 1 '));
    assert.match(output, /^== Upload$/m);
    const script = readFileSync(join(import.meta.dirname, '..', 'scripts', 'deploy.sh'), 'utf8');
    assert.match(script, /DEPLOY_RECORD_WAIT_SECS:-600\}/);
  });

  // Each row: the test's name and what the stand-ins answer.
  for (const [stop, settings] of [
    ['a refusal', { MEMORY: '85.0' }],
    ['a check that fails', { DURING_TESTS: 'exit 1' }],
    ['a run that is stopped after packaging', { AFTER_PACKAGING: 'kill -TERM $PPID' }],
  ]) {
    test(`${stop} leaves no line that says the upload began`, async (t) => {
      const { commit, deploy, uploaded } = await scratchClone(t);
      const { status, output } = await deploy(settings);
      assert.equal(status, 1, output);
      assert.match(output, new RegExp(`^Commit ${commit}$`, 'm'));
      assert.doesNotMatch(output, /^== Upload$/m);
      assert.equal(uploaded(), undefined);
    });
  }
});
