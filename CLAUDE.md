# Fork This Recipe

A recipe box where a household saves recipes, logs each time it cooks one, and keeps versions, for the website forkthisrecipe.com and an iPhone app. It has accounts, households, recipes with versions, cookings, sources and the AI allowance, on the server and on the screens. A public product with open sign-up. The repository is public: nothing secret or personal goes in a file, a commit message, a branch name or an issue.

The architecture and the owner's decisions are in `docs/decisions/0001-architecture.md`. The recipe model and every recipe route are in `docs/decisions/0006-recipe-box.md`, and the recipe screens in `docs/decisions/0007-recipe-screens.md`. Read them before designing anything. A new decision gets its own numbered file beside it. Read `GOTCHAS.md` before acting: it lists traps already hit here. The places a new feature touches are in `docs/examples/README.md`.

## Stack

- One npm workspace repo, TypeScript `strict` everywhere, Node 26.
- `client/`: Expo (React Native) with Expo Router. Its web export is the website. One codebase for both: never add a web-only front end or a separate native app. iPhone only for now; Android is left for later.
- `server/`: Express on Node's built-in SQLite (`node:sqlite`). It serves the API and the client's web export.
- `shared/`: zod schemas and the types inferred from them. Client and server both import from here; neither declares an API shape of its own.
- The repository follows the app standard, at the version in `standard.json`. The files listed there are standard-owned and never edited here: `node tooling/check-standard.js`, a part of `npm run lint`, fails when one differs. To change one, file an issue on app-standards.

## Conventions

- **Organised by feature.** `households/`, `auth/`, `recipes/`, `cookings/`, `sources/`, `recreations/`, `allowance/`, `mistake-reports/` and `landing/` on both sides, and one for each new feature. A feature folder owns its routes, queries, tests and screens. No `controllers/`, `services/`, `models/` or `utils/` folders.
- **Files stay short:** aim for 200 lines, never past 400.
- **All I/O sits behind an interface:** the database, the clock, mail, and the client's one `api` module. The server's AI, page reader and video facts are ports too. Business logic takes these as arguments and never calls `fetch`, `Date.now()` or SQLite directly.
- **One word per concept,** the same in the schema, the API and the screens. The words are in `GLOSSARY.md`.
- **A number carries its unit in its name:** `duration_secs`, `expires_at_ms`.
- **A boolean is an unnegated predicate:** `is_deleted`, `has_ended`.
- **Every query on a household's data filters by the signed-in household.** `server/src/households/isolation.test.ts` proves one household cannot read or change another's: add a row to `SEEDS` for each new table and to `ROUTES` for each new route.
- **A table of what a household saves cascades on delete from `households`, never from `members`.** A column saying which member did something is nullable with `ON DELETE SET NULL`. Deleting an account (Apple requires it in the app) deletes the account's own rows, such as sessions, which cascade from `members`; what the household saved stays, unless the household itself is deleted with its last member.
- **Sign-in is a bearer token, never a cookie.** Only the token's hash is stored. A route that needs a member is wrapped in `signedIn` from `server/src/auth/index.ts`.
- **The schema changes only by adding to the end of `MIGRATIONS`** in `server/src/migrations.ts`. A migration that has reached the live site is never edited: the server counts the ones a database has had.
- **A household's rows have the key `(household_id, id)`,** and a reference to one names both. The device makes the id, so the same id in two households is two rows, and a request sent twice must add one.
- **Every question to the AI goes through `useAi`** in `server/src/allowance/`, which counts it.
- **Check a row again after an `await`.** What was read before it may be gone, so the write that follows re-reads it inside `database.transaction`, which is synchronous and never waits.
- **Tests come before the implementation,** and a change is one feature slice.

## Prohibited

- `any`, `@ts-ignore`, `eslint-disable`, or a skipped or weakened test.
- Placeholder names outside a short local scope: `data`, `info`, `temp`, `result`, `utils`, `manager`, `process`, `handle`.
- A function named like a read (`get*`, `find*`, `calc*`) that writes or sends.
- Analytics, trackers or any third-party SDK that sees what a household saves.
- Real names, email addresses or household data in tests, seeds, screenshots or prompts. Synthetic data only.
- A new dependency without the owner's approval, except that a worker may add a package the issue cannot be done without. The pull request then needs two independent reviews, and its body gives the package name, maintainer, last publish date and known vulnerabilities. Before proposing or adding one, check those on the npm registry. Client packages go in with `npx expo install`.
- A `TODO`, `FIXME` or "for now" comment. File an issue instead.
- A GitHub Action or Docker image referenced by a tag. Pin the full commit SHA or digest.
- Creating or editing `ios/` or `android/` by hand. They are generated; configure native behaviour in `client/app.json`.

## Commands

Run from the repository root.

- `npm test` runs the tests in `tooling/` that prove the lint and import rules fire, then every workspace's tests. The tests of `server/src/ports/postgres/` use the PostgreSQL that `TEST_DATABASE_URL` names, or PGlite inside the test's own process when it is not set. In CI it must be set.
- `npm run test:race` runs the `*.race.ts` tests, which need `TEST_DATABASE_URL` to name a real PostgreSQL. CI runs them.
- `npm run typecheck` runs `tsc --noEmit` in every workspace.
- `npm run lint` runs the check of the standard-owned files, eslint, the formatter check and the import-boundary check.
- `npm run build:web` exports the client to `client/dist`, which the server serves, and writes the service worker there.
- `npm run icons --workspace client` draws the website's and the iPhone app's icons again after a change to `client/assets/app-icon.svg`.
- `npm run format` rewrites files the way the formatter check wants them.
- `npm start` runs the server on port 3000 and reads `.env` if present. `.env.example` lists every setting.

All four checks must be clean before a change is done.

## Where the owner must write or approve

Auth, anything that reads or deletes personal data, and hosting or DNS are no-go zones for unreviewed AI work: a pull request touching `auth/`, account deletion, household isolation, `azure/` or `scripts/deploy*` gets a second independent review and says so in its body.

## Risks stay in a private register, out of this repository

Everything attached to this repository is public: issues, pull request titles and bodies, review comments, commit messages, branch names, docs, code comments and test names.

- **The test for what is sensitive:** could a stranger use the description to abuse the site, cost the owner money or reach someone else's data? If yes, it is a risk and stays private. If no, it is an ordinary bug or feature and goes on the board. When unsure, treat it as a risk.
- **Risks and edge-case risks live in `risk-register.md`** in the private repository `kindyj/forkthisrecipe-private`, checked out beside this one at `../forkthisrecipe-private`. Read it before reviewing a pull request or filing anything about security or abuse. A risk listed there is not a finding unless the change makes it worse.
- **A newly found risk becomes a register row, not an issue,** as it arises. It becomes a board issue only when the owner says it is to be worked on, and that issue, branch and pull request have neutral names and say what to build, not how the gap is used.
- **Never describe a weakness publicly until its fix is deployed.**
- **A reviewer returns security findings to the session that launched it,** which records them in the register. The public comment carries the verdict and only what is safe to publish.
- **If the register is not on the machine, stop and say so.**

## Expo

- **Before using an Expo or Expo Router API, read the docs for the installed SDK** (docs index: https://docs.expo.dev/llms.txt). Expo renames and removes APIs every release, so remembered usage is often wrong.

## Hosting and deploys

`docs/hosting.md` describes the host, its settings and how a deploy works. Read it before touching Azure, DNS, an app setting or a deploy. `scripts/deploy.sh` is the only way to deploy, and `azure/origin-access.json` holds the access rules. **Who may deploy.** The owner, or an agent he has asked in that conversation. The one deploy that runs with nobody asked is the daily manager agent's, once the conditions in `docs/hosting.md`, "Unattended deploys", are met. No changed file and no kind of change makes it wait for the owner; a condition that is not met, or that the agent cannot decide, leaves the merge for a later run. After a failed deploy the manager pages the owner, reads the deploy log, may retry once when the host did not answer, then fixes the cause through a normal reviewed pull request and deploys again. It never restarts the app, rolls back or changes a setting. A merge that is waiting may be deployed by a later run, as that section allows. What is live is read from the deployed commit and its ancestry, never from timestamps. Changing Azure, DNS or an app setting always needs his say-so.
