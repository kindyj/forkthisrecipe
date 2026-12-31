// Proves the conditions of docs/hosting.md, "Unattended deploys", are on the page: the commands
// are run as written there, with stand-ins for gh, az and curl, and the sentences are read.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { blockWith, section } from './deploy-rule-page.js';
import { findBash, run, scratchFolder } from './deploy-scratch-clone.js';

const TIP = '1234567890abcdef1234567890abcdef12345678';

/** Runs commands in an empty folder, without the settings a git hook leaves in the shell. */
function runIn(cwd, commands) {
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  return run(findBash(), ['-c', commands], { cwd, env: Object.fromEntries(inherited) });
}

/** A stand-in that prints its arguments, one to a line, and then its answer. */
const standIn = (name, answer) =>
  `${name}() { printf '<%s>\\n' "$@"; printf '%s\\n' ${answer}; }\n`;

/** What a command of the page is given, and what its stand-in answers. */
async function runWithStandIn(t, name, answer, command) {
  const { status, output } = await runIn(scratchFolder(t), standIn(name, answer) + command);
  assert.equal(status, 0, output);
  const lines = output.trimEnd().split('\n');
  const given = lines.filter((line) => line.startsWith('<')).map((line) => line.slice(1, -1));
  return { given, printed: lines.slice(given.length) };
}

describe('the commands that decide a condition', { concurrency: true }, () => {
  test('the live commit is read from the build tag of the home page', async (t) => {
    const tag = `<meta name="build" content="${TIP}-2026-01-02T03:04:05Z">`;
    const read = async (html) => {
      const curl = `curl() { [ "\${@: -1}" = https://forkthisrecipe.com/ ] && echo '${html}'; }\n`;
      return (await runIn(scratchFolder(t), curl + blockWith('name="build"'))).output;
    };
    assert.equal(await read(`<head>${tag}</head>`), `${tag}\n`);
    assert.equal(await read('<head></head>'), '');
  });

  test('CI is asked for the newest run of a push to main on exactly the tip', async (t) => {
    const command = blockWith('gh run list').replace('<tip>', TIP);
    const { given } = await runWithStandIn(t, 'gh', "''", command);
    assert.deepEqual(given, [
      ...['run', 'list', '--repo', 'kindyj/forkthisrecipe', '--workflow', 'ci.yml'],
      ...['--branch', 'main', '--event', 'push', '--commit', TIP, '--limit', '1'],
      ...['--json', 'headSha,status,conclusion'],
      ...['--jq', '.[] | [.headSha, .status, .conclusion] | join(" ")'],
    ]);
    assert.match(
      section,
      /\*\*CI passed on exactly that commit\.\*\* This prints `<tip> completed success`:/,
    );
  });

  test("Azure's record is asked for the newest deployment's status and end", async (t) => {
    const { given, printed } = await runWithStandIn(t, 'az', '4 true', blockWith('az rest'));
    assert.deepEqual(given, [
      ...['rest', '--url', 'https://forkthisrecipe.scm.azurewebsites.net/api/deployments'],
      ...['--resource', 'https://management.azure.com/'],
      ...['--query', '[0].[to_string(status), to_string(complete)]'],
      ...['--output', 'tsv', '--only-show-errors'],
    ]);
    const [, ...stated] = /complete and succeeded\.\*\* This prints `(\w+)` and `(\w+)`\./.exec(
      section,
    );
    assert.deepEqual(printed, stated);
  });
});

describe('the checks afterwards', { concurrency: true }, () => {
  const [, afterwards] = section.split('\n**Afterwards** ');
  const checks = [...afterwards.matchAll(/^- `(curl [^`]+)`.* prints (.+)[;.]$/gm)];
  const HEALTH = '{"status":"ok"}';
  // A healthy site, which prints a status only when it is asked for one.
  const CURL = `curl() {
  case "\${@: -1}" in
    https://forkthisrecipe.com/api/health) body='${HEALTH}'; status=200 ;;
    https://forkthisrecipe.com/api/ai-allowance) body=refused; status=401 ;;
    https://forkthisrecipe.azurewebsites.net/) body=refused; status=403 ;;
    *) return 1 ;;
  esac
  case "$*" in *"-o /dev/null"*"-w %{http_code}"*) printf "$status" ;; *) printf "$body" ;; esac
}
`;

  // Each row: the test's name, the address, what the page says it prints, and what it prints.
  for (const [name, address, stated, answer] of [
    ['the health', 'forkthisrecipe.com/api/health', 'JSON whose `status` is `ok`', HEALTH],
    ['a signed-out request', 'forkthisrecipe.com/api/ai-allowance', '401', '401'],
    ['the direct address', 'forkthisrecipe.azurewebsites.net/', '403', '403'],
  ]) {
    test(`read ${name}`, async (t) => {
      const found = checks.filter(([, command]) => command.endsWith(`https://${address}`));
      assert.equal(found.length, 1);
      const [[, command, says]] = found;
      assert.equal(says, stated);
      assert.equal((await runIn(scratchFolder(t), CURL + command)).output, answer);
    });
  }
});

test('a fix comes after the failed deploy and is in what is deployed', async (t) => {
  const folder = scratchFolder(t);
  const { output } = await runIn(
    folder,
    `git init -q -b main; git config user.name Test; git config user.email test@example.com
    for name in failed fix tip; do git commit -q --allow-empty -m $name; git rev-parse HEAD; done
    git checkout -q -b aside HEAD~2; git commit -q --allow-empty -m aside; git rev-parse HEAD
    git checkout -q --orphan apart; git commit -q --allow-empty -m apart; git rev-parse HEAD`,
  );
  const [failed, fix, tip, aside, apart] = output.trim().split('\n');
  const lines = blockWith('merge-base --is-ancestor <failed> <fix>').trim().split('\n');
  assert.equal(lines.length, 2);
  /** The exit code of each line, for these three commits. */
  const exitCodes = (commits) =>
    Promise.all(
      lines.map(async (line) => {
        const command = line.replace(/<(\w+)>/g, (_, name) => commits[name]);
        return (await runIn(folder, command)).status;
      }),
    );
  assert.deepEqual(await exitCodes({ failed, fix, tip }), [0, 0]);
  assert.deepEqual(await exitCodes({ failed, fix: aside, tip }), [0, 1], 'not in the tip');
  assert.deepEqual(await exitCodes({ failed: apart, fix, tip }), [1, 0], 'not after the failure');
  assert.match(section, /Both of these must exit 0, and `<fix>` must not be `<failed>`:/);
});

describe('the page says that', () => {
  // What no command can decide. Each row: the test's name and the sentence.
  for (const [rule, sentence] of [
    [
      'the section is read at the commit that is live',
      '**This section is read at the commit that is live,** with `git show <live>:docs/hosting.md`, its commands included, so that a change still waiting cannot alter the rules that judge it.',
    ],
    [
      'a condition that is not met means no deploy',
      'One that is not met, or that cannot be decided, means no deploy in this run:',
    ],
    [
      'a merge is waiting on the live commit',
      '- **The live commit is an ancestor of `origin/main`, and a merge is waiting.**',
    ],
    [
      'a database change needs a backup',
      '- **A database change has a recent backup.** The comparison prints `DATABASE SAME`, or the backup read below prints `RECENT`.',
    ],
    [
      'only a finished deployment counts',
      'While a failed deploy is open, `3` may stand in place of `4`, but never anything in place of `true`:',
    ],
    [
      'no failed deploy is open',
      '- **No failed deploy is open,** or this deploy is one of the two that "After a failed deploy" allows.',
    ],
    ['25 minutes are left', "- **At least 25 minutes of the agent's run are left.**"],
    [
      'the script is stopped at another commit',
      'If it is missing or names another commit than `<tip>`, the agent stops the script before `== Upload`.',
    ],
    [
      'a refusal needs the complete output',
      'its complete output has no `== Upload` line, nothing was uploaded',
    ],
    [
      'output that cannot be read is a failure',
      'An output file that is missing or cannot be read means a failed deploy, not a refusal.',
    ],
    [
      'the build afterwards is the tip',
      '**Afterwards** the agent reads the live commit again, which must be `<tip>`,',
    ],
    [
      'the retry is of the same commit',
      'It is a second deploy in the same run, of the same commit: `<tip>` is still `<failed>`.',
    ],
    [
      'the retry is noted before it starts, and there is one',
      'The agent writes in its notes that the retry is used before it starts it. A retry that fails does not earn another.',
    ],
    [
      'a fix that fails gets no more than another failed deploy',
      'It is a failed deploy like any other: at most the one retry of point 1, under exactly its conditions, and after that only a new fix.',
    ],
    [
      'a deploy is once in a day, as the last act',
      "deploys `main` with nobody asked: once in a day's run, as the last act of the run, when a merge is waiting and every condition below is met.",
    ],
    [
      'nothing is waiting when the live commit is the tip',
      'The comparison below prints `COMPARED <live> <tip>`, and the two differ.',
    ],
    [
      'only the exact words clear the database',
      '**Only the exact words `DATABASE SAME` say that the database did not change.** After `DATABASE DIFFERS`, the deploy needs the backup read. `NOT DECIDED`, an error or a missing line means no deploy.',
    ],
    [
      "a file that a migration's own file imports counts",
      "When a migration's own file imports another that changed, the agent counts that as a database change too.",
    ],
    [
      'no recent backup means a later run',
      'After anything but `RECENT`, an error included, the build waits for a later run,',
    ],
    [
      'a refusal needs a script that has ended',
      'When the script is confirmed to be no longer running and its complete output',
    ],
    [
      'a deploy has failed after the upload began, or at a check',
      'A deploy has failed when its output has the `== Upload` line and the script then ended with any exit code but 0 or was cut off, or when a check afterwards gives a wrong answer or none.',
    ],
    [
      'a note without a result is a failure',
      'A note without a result is a failed deploy as well, unless it is a refusal as described above.',
    ],
    [
      'an open failure allows two deploys, under every condition',
      'While it is open the agent deploys in two ways only, and every condition above applies to both:',
    ],
    [
      'the retry needs one exact line',
      "The last line of the script's output must be exactly this:",
    ],
    ['a used fix is struck from the notes', 'and the old `<fix>` is struck from the notes.'],
    [
      'a success closes a failed deploy',
      '- **A failed deploy is closed by a deploy that succeeds:** the script exits 0 and every check under "Afterwards" is right.',
    ],
    [
      'a failed deploy that is live and healthy is closed',
      "It is also closed when a later run finds that the site runs it after all: `git merge-base --is-ancestor <failed> <live>` exits 0, Azure's record prints `4` and `true`, and the checks of `/api/health`, `/api/ai-allowance` and the direct address are right.",
    ],
    [
      'nothing else closes a failed deploy',
      'Nothing else closes it, and nothing written on GitHub does.',
    ],
    [
      'notes that cannot be read mean no deploy',
      '- **Notes that cannot be read decide nothing,** so there is no deploy in that run,',
    ],
    [
      'a site that shows no build gets no deploy',
      '- **While the site shows no build, the live commit cannot be read,** and so there is no deploy, of a fix either.',
    ],
    [
      'the agent never restarts, rolls back or changes a setting',
      '- **The agent never restarts the app, never rolls back and never changes a setting.**',
    ],
  ]) {
    test(rule, () => assert.ok(section.includes(sentence), sentence));
  }
});

test('no other sentence of the page makes a build wait for the owner', () => {
  const sentences = section.split(/(?<=[.:;])\s+|\n\n/);
  const holds = sentences.filter((sentence) =>
    /\b(wait|held|hold|left|leave)\w*\b.*\bowner\b|\bowner (\w+ )?(lift|deploy)/is.test(sentence),
  );
  assert.equal(holds.length, 1, holds.join('\n'));
  assert.match(
    holds[0],
    /^\*\*No changed file and no kind of change makes a build wait for the owner\*\*/,
  );
});
