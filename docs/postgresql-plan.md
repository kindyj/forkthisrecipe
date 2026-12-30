# Plan: the move to PostgreSQL

The plan for #142, step 1. It lists every place the code reaches the database, what has to change in each, and the order of the pull requests. It is a plan and not a decision of the owner's: his decisions are in #142 and its comments, and where this file and #142 differ, #142 holds.

The lists were read from the code at `44c6777` (2026-12-30). A slice that starts later runs the [searches](#searches) again first and takes in what has been added.

## What the app moves to

The database layer arrives as standard-owned files with #143. No slice below starts before #143 has merged, and none edits those files.

| File                                          | What the slices use from it                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server/src/ports/postgres/database.ts`       | The types `Reader` (`get`, `all`), `Transaction` (a reader with `run` and `exec`) and `Database` (a transaction with `transaction` and `close`). |
| `server/src/ports/postgres/migrate.ts`        | `migrate(database, migrations, app_user?)` and `countPending`.                                                                                   |
| `server/src/ports/postgres/start-database.ts` | `startDatabase`: migrates as the login that owns the schema, then opens the database as the app's own login.                                     |
| `server/src/ports/postgres/sign-in.ts`        | `databasePassword`: what a login signs in with.                                                                                                  |
| `server/src/ports/postgres/ready.ts`          | `readyHandler`: 200 when the database answers and has had every migration.                                                                       |
| `server/src/testing/test-database.ts`         | `openTestDatabase` (PGlite, or the server `TEST_DATABASE_URL` names; CI must name one) and `createRealDatabase`, for a `*.race.ts` test.         |

What differs from today's port, `server/src/ports/database.ts`:

- **Every call gives a promise.** A statement names its values `$1`, `$2`, where today's say `?`.
- **`transaction(work)` hands `work` a `Transaction`,** and `work` uses only that. The database refuses a call made on itself from inside. So a helper takes a `Reader` when it only reads and a `Transaction` when it writes, and the caller passes what it holds.
- **`work` waits for nothing but the database.** Every transaction takes the app's advisory lock first, so writers still take turns, also across two processes.
- **A write outside a transaction goes through `run` or `exec`.** `get` and `all` there are read-only, `RETURNING` included.
- **Migrations are a list of SQL texts,** counted and fingerprinted in the table `schema_migrations`.
- **A failed statement ends its transaction.** No code here catches an error inside a transaction and goes on, and none may start to.

## Every place that reaches the database

**32 files in 10 feature folders send statements to the port: 111 statements (36 `get`, 7 `all`, 68 `run`) and 25 transactions.** The number after each function is how many statements it sends, and `T` a transaction it opens.

| Folder             | Files | Functions                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allowance/`       | 3     | `limits.ts`: `readStanding` 1, `countUses` 1. `routes.ts`: adding and removing a beta tester 2, `listBetaTesters` 1. `uses.ts`: `useAi` 4 TT, `takeUse` 1, `recordSpend` 1.                                                                                                                                                                                                                                                                                                        |
| `auth/`            | 7     | `account.ts`: `deleteAccount` 4 T. `google-accounts.ts`: `findOrAddGoogleMember` 3, `endPasswordAndSessions` 2, `canJoin` 1. `google-sign-in.ts`: `googleSignIn` T. `members.ts`: `findCredentials` 1, `createMember` 1. `password-reset.ts`: `sendPasswordReset` 2, `resetPassword` 4 T, `findMemberId` 1. `sessions.ts`: `startSession` 2, `startSessionIfUnchanged` 1 T, `endSession` 1, `signedIn` 1. `sign-up.ts`: `signUp` 2, `confirmSignUp` 2 T.                           |
| `cookings/`        | 3     | `cookings.ts`: `findCooking` 1, `listCookings` 1, `insertCooking` 1, `updateCooking` 1. `logging.ts`: `logCooking` T, `makeVersion` 1 T. `routes.ts`: deleting a cooking 1.                                                                                                                                                                                                                                                                                                        |
| `health/`          | 1     | `routes.ts`: `healthRoutes` 1.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `households/`      | 3     | `invitations.ts`: `sendInvitation` 2, `acceptInvitation` 2 T. `membership.ts`: `createHousehold` 1, `listMembers` 1, `moveMember` 2, `checkStillInHousehold` 1, `deleteHouseholdIfEmpty` 1. `routes.ts`: `moveToFreshHousehold` T.                                                                                                                                                                                                                                                 |
| `kroger/`          | 3     | `expired-rows.ts`: `clearExpiredRows` 1. `saved-terms.ts`: `savedTerm` 1, `deleteExpiredTerms` 1, `saveTerms` 3 T. `trips.ts`: `startTrip` 2 T, `isTripFromApp` 1, `takeTrip` 2 T.                                                                                                                                                                                                                                                                                                 |
| `mistake-reports/` | 2     | `reporting.ts`: `mistakeReporter` T, `putRight` T. `reports.ts`: `findReport` 1, `insertReport` 1, `setNotConfirmed` 1, `findOutcome` 1, `isReportedElsewhere` 1, `confirmReports` 1.                                                                                                                                                                                                                                                                                              |
| `recipes/`         | 6     | `adding.ts`: `getOwnCopy` T. `checking.ts`: `versionChecker` T. `checks.ts`: `findCheck` 1, `saveCheck` 1. `recipes.ts`: `listRecipes` 1, `hasRecipe` 1, `getRecipe` 1, `listOpenNotes` 1, `findRecipeFromSource` 1, `findRecipeFromHidden` 1, `findRecipeFromRecreation` 1, `addRecipe` 1 T. `routes.ts`: deleting a recipe 1, adding a version T. `versions.ts`: `getVersion`, `findEarlierContent`, `hasVersion`, `listVersions`, `insertVersion`, `setCurrentVersion`, 1 each. |
| `recreations/`     | 2     | `limits.ts`: `takeWriting` 3 TT, `countToday` 1. `recreations.ts`: `findRecreation`, `findRecreationCredit`, `findRecreationOf`, `isInHousehold`, `findByProperName`, 1 each, `keepRecreation` 1 T, `insertRecreation` 2, `removeRecreation` 2 T.                                                                                                                                                                                                                                  |
| `sources/`         | 2     | `removal.ts`: `requestRemoval` 2 T. `sources.ts`: `findSource`, `findSourceByUrl`, `isPageHidden`, `correctSource`, `insertSource`, 1 each.                                                                                                                                                                                                                                                                                                                                        |

**10 more files in those folders send nothing themselves and hand the port on,** so their signatures or `await`s change too: `allowance/admin-only.ts`, `auth/routes.ts`, `kroger/returning.ts`, `kroger/routes.ts`, `kroger/searching.ts`, `recipes/recreation-routes.ts`, `recreations/recreating.ts`, `recreations/routes.ts`, `sources/reading.ts` and `sources/routes.ts`. Three files get it only inside the options they are given: `mistake-reports/routes.ts`, `recipes/picture-routes.ts` and `sources/rereading.ts`.

**Outside the feature folders:**

- **The port:** `ports/database.ts` (the interface), `ports/sqlite-database.ts` (the only file that imports `node:sqlite`) and `ports/index.ts` (`Ports.database`).
- **The schema:** `migrations.ts`, with `MIGRATIONS` (12 entries) and `migrate`, and the three files it imports: `check-references.ts`, `mistake-reports/migration.ts` and `kroger/saved-terms-migration.ts`. The newest schema has 21 tables, 121 columns, 28 foreign keys and 28 named indexes.
- **The start:** `index.ts` opens the file, migrates, clears expired rows and starts the backups. `app.ts` hands the ports to every feature. `settings.ts` reads `DATA_DIR` and `DATABASE_PATH`.
- **The backups:** `ports/file-snapshots.ts` writes the snapshot, and `kroger/expired-rows.ts` (`snapshotsWithoutExpiredRows`) clears expired rows before it. `backups/daily-backup.ts`, `ports/snapshots.ts`, `ports/backup-store.ts`, `ports/azure-backup-store.ts`, `ports/last-backup.ts` and `ports/file-last-backup.ts` carry the file and send no statement.
- **Reading text whole:** `whole-text.ts`.

**Tests:** 54 files under `server/src` send statements or open a database.

- 15 open one themselves: `testing/test-server.ts`, and `app`, `auth/stale-reads`, `backups/daily-backup`, `health/health`, `migrations`, `mistake-reports/migration`, `ports/backup-upload`, `ports/file-snapshots`, `ports/sqlite-database`, `recipes/pictures-migration`, `recreations/keeping`, `recreations/recreations-migration`, `start` and `testing/schema-walk`, each a `.test.ts`. Every other test gets its database from `startTestServer`.
- The stand-ins and helpers are in `testing/`: `interruptible-database.ts` (makes something happen at one statement), `test-server.ts`, `members.ts`, `kroger-trips.ts`, `mistake-reports.ts`, `recreations.ts` and `schema-walk.ts`.
- 17 use what only SQLite has (`PRAGMA`, `sqlite_schema`, `hex`, triggers with `RAISE`): `testing/schema-walk.ts` with its test, `households/isolation`, `households/unfinished-writes`, `cookings/whole-text`, `kroger/searching`, `recipes/pictures`, `recreations/public-page`, `recreations/recreations`, `start`, and the tests of the migrations (4), of the snapshots (2) and of the SQLite port (1).

**Scripts, tooling and docs:**

- `scripts/deploy.sh` checks `DATA_DIR` and `DATABASE_PATH`. `scripts/deploy-package.sh` starts the packaged server on a new database file. `tooling/deploy-before-upload.test.js` and `tooling/deploy-scratch-clone.js` hold the same settings.
- `eslint.config.js` lets only `ports/sqlite-database.ts` import `node:sqlite`, and `tooling/lint-rules.test.js` proves it.
- `.env.example`, `.gitignore` (`*.db`) and `.github/workflows/ci.yml`.
- `CLAUDE.md` ("Stack"; in "Conventions" the lines on I/O, on `MIGRATIONS` and on `await`), `GOTCHAS.md` (4 entries: `openAsBlob`, `database.run`, rebuilding a table, `CAST(column AS BLOB)`), `GLOSSARY.md` ("backup", "snapshot"), `README.md`, `docs/examples/README.md`, `docs/hosting.md` (settings, unattended deploys, backing up, restoring, not in place yet), and in `docs/decisions/` `0001-architecture.md` ("Shape") and `0010-kroger-cart.md` (clearing expired rows before the snapshot).

Nothing in `client/` or `shared/` reaches the database.

### Searches

Run in `server/src`, leaving out `*.test.ts` and `testing/` unless a line says otherwise:

- Statements: `\b(database|connection)\.(get|all|run|exec|transaction)\b`. 36 files: the 32 above, `migrations.ts`, `check-references.ts`, `ports/file-snapshots.ts` and `ports/sqlite-database.ts`.
- Files that name the port: `\b[Dd]atabase\b`, with comments left out. 50 files: those 36 and 14 that hand it on or define it.
- Tests: `database\.(get|all|run|exec|transaction)|\.run\(|openSqliteDatabase` in `*.test.ts` and `testing/`. 54 files.
- Outside the server's source: `sqlite|DATABASE_PATH|\.db\b|VACUUM|migration|last-backup`, in any case.

## Statements that are SQLite's own

**Searched for and not used by any statement:** `INSERT OR IGNORE`, `INSERT OR REPLACE`, `datetime('now')` and every other date function (each time comes from the clock port, in milliseconds), `AUTOINCREMENT`, `rowid`, `last_insert_rowid`, `WITHOUT ROWID`, `GLOB`, `IFNULL`, `COLLATE`, and, outside tests, `LIKE`. Every table is `STRICT`, so no column holds a value of another type.

While the app can run on either database, one text has to serve both. **The form in the last column runs on both unless it says otherwise.** The SQLite half was tried on Node 22.23.5 with SQLite 3.54.1.

| What                                        | Where                                                                                                                              | Form to move to                                                                                                                                                                                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `?` for a value                             | Every statement that takes one                                                                                                     | `$1`, `$2`. SQLite takes `$1` as a name, so the SQLite implementation binds an object with the keys `$1`, `$2`; values given by position are refused.                                                                                                         |
| `CAST(column AS BLOB)`                      | 9: `cookings.ts` 2, `recipes.ts` 3, `versions.ts` 1, `sources.ts` 2, `saved-terms.ts` 1                                            | The plain column, once no text holds a NUL. See [Text with a NUL](#text-with-a-nul).                                                                                                                                                                          |
| `json_extract(versions.content, '$.title')` | 1: `SELECT_RECIPES` in `recipes.ts`                                                                                                | A column `title` in `recipe_versions`, written with the version. PostgreSQL's JSON operators refuse a text that holds the escape `\u0000` or half of a surrogate pair, and stored content may hold either. Content stays TEXT and is parsed with zod, as now. |
| `sum` of a condition or a flag              | 4: `countToday` in `recreations/limits.ts`                                                                                         | `count(*) FILTER (WHERE …)`. PostgreSQL does not add up booleans, nor take a number for a condition (`has_search AND …` becomes `has_search = 1 AND …`).                                                                                                      |
| `sum` of numbers                            | 1: `countToday`                                                                                                                    | `CAST(coalesce(sum(…), 0) AS BIGINT)`. The layer gives the sum of a BIGINT back as text otherwise.                                                                                                                                                            |
| `column IS ?`                               | 2: `countToday`                                                                                                                    | `member_id = $n`: a member's id is never null here, and a null in the row is not counted either way.                                                                                                                                                          |
| `ON CONFLICT DO UPDATE` with no target      | 1: `insertRecreation` in `recreations.ts`                                                                                          | `ON CONFLICT (name_key) DO UPDATE …`. The other three uses stay: `DO NOTHING` in `allowance/routes.ts` and `keepRecreation`, and `saveCheck`, which names its target.                                                                                         |
| `LIMIT -1 OFFSET ?`                         | 1: `saveTerms` in `saved-terms.ts`                                                                                                 | `WHERE whole_term NOT IN (SELECT whole_term … ORDER BY expires_at_ms DESC, whole_term LIMIT $1)`.                                                                                                                                                             |
| `INSERT … VALUES` without column names      | 1: `saveTerms`                                                                                                                     | Name the columns.                                                                                                                                                                                                                                             |
| A comparison read back as a number          | 1: `is_current` in `versions.ts`                                                                                                   | `CASE WHEN … THEN 1 ELSE 0 END`.                                                                                                                                                                                                                              |
| Flags kept as 0 and 1                       | 8 columns: `is_free`, `is_given_back`, `is_site_only`, `is_from_pictures`, `is_proper`, `has_search`, `is_removed`, `is_hidden`    | Stay numbers with the same `CHECK`, so `= 1` runs on both and the rows compare equal. Making them BOOLEAN is not part of this move.                                                                                                                           |
| `INTEGER`                                   | 32 columns, 19 of them times (`_ms`)                                                                                               | `BIGINT` for all. SQLite's INTEGER has 64 bits and PostgreSQL's 32, too few for a time in milliseconds. It also matters for `version_number`: `listVersions` compares it with `Number.MAX_SAFE_INTEGER`, which must fit the column's type.                    |
| Order of text                               | 89 text columns. Seen by `ORDER BY email`, `ORDER BY … id`, both list cursors, and the range of addresses in `hiddenPageCondition` | `TEXT COLLATE "C"` for every text column in the PostgreSQL schema, which compares by bytes as SQLite does. The range in `hiddenPageCondition` is right only so. It stands in the schema and not in a statement, because SQLite does not know that collation.  |
| `STRICT`                                    | 26 `CREATE TABLE`s in the migrations (21 tables, 5 rebuilds)                                                                       | Left out. PostgreSQL always checks the type.                                                                                                                                                                                                                  |
| Rebuilding a table                          | 5 in the migrations: `ai_uses` 4 times, `recipe_versions` once                                                                     | Not carried over: the first PostgreSQL entry makes the newest shape. Later ones use `ALTER TABLE … DROP CONSTRAINT`, `ADD CONSTRAINT`.                                                                                                                        |
| Two tables that refer to each other         | `recipes` and `recipe_versions`                                                                                                    | PostgreSQL refuses a reference to a table that is not there yet: create both, then `ALTER TABLE recipes ADD CONSTRAINT … DEFERRABLE INITIALLY DEFERRED`.                                                                                                      |
| `PRAGMA foreign_keys`                       | 3: `migrate` 2, `sqlite-database.ts` 1                                                                                             | None. PostgreSQL always checks references, and no migration turns that off.                                                                                                                                                                                   |
| `PRAGMA foreign_key_check`                  | 1: `check-references.ts`                                                                                                           | None. A migration that leaves a broken reference fails by itself.                                                                                                                                                                                             |
| `PRAGMA user_version`                       | 2: `migrate`                                                                                                                       | The layer's `schema_migrations`.                                                                                                                                                                                                                              |
| `PRAGMA busy_timeout`                       | 1: `sqlite-database.ts`                                                                                                            | The layer's own time limits.                                                                                                                                                                                                                                  |
| `VACUUM INTO`                               | 1: `file-snapshots.ts`                                                                                                             | None. The nightly dump and the server's point-in-time restore take its place.                                                                                                                                                                                 |
| `DELETE … RETURNING` read with `get`        | 2: `confirmSignUp`, `takeTrip`                                                                                                     | The same. Both are inside a transaction, where the layer allows it.                                                                                                                                                                                           |
| `pragma_*`, `sqlite_schema`, `hex`          | Tests only, listed above                                                                                                           | `pg_catalog` and `information_schema`. A test that reads the schema asks one helper, which has a form for each database.                                                                                                                                      |

These run on both as they are: comparing two columns with two values, `(a, b) IN (SELECT …)`, `coalesce`, `count(*)`, `max`, `excluded`, `ORDER BY id = $5 DESC`, and a subquery among the values of an `INSERT`. `changed_rows` counts the rows that matched, on both.

**How long an indexed text may be.** An entry of a PostgreSQL index holds about 2,700 bytes at most, and SQLite has no such limit. Every indexed text column is an id, a hash, an address of at most 254 characters or a short word, but for four: `sources.canonical_url`, `mistake_reports.mistake_key`, `recreation_names.name_key` and `kroger_saved_terms.whole_term`. The slice that writes the PostgreSQL schema works out the longest value of each and tests it. Where it can be longer than an entry, the text gets an upper length where it is made, or the column keeps a hash of it, since all but `canonical_url` are only ever compared whole.

### Text with a NUL

PostgreSQL's text cannot hold the character NUL: the statement fails. SQLite stores it, and `node:sqlite` reads text only up to it, which is why nine columns are read as blobs (`GOTCHAS.md`). So:

- **What is written:** one small wrapper around the database port takes every NUL out of each text value before it is bound. It covers what a member types, what the AI answers, what a page says and what an address holds, on either database.
- **What is stored:** a new entry at the end of the SQLite list takes them out of the plain-text columns. `replace(x, char(0), '')` does not do it, since SQLite takes that pattern for an empty one. A recursive query over the text as a blob does. The saved terms of `kroger_saved_terms` whose whole term or found term holds a NUL are deleted instead: they are kept for 30 days at most and are found again.
- **The columns:** `cookings.change_note` and `next_time_note`; `recipes.where_from`; `recipe_versions.change_summary` and the new `title`; `sources.title`, `creator_name` and `creator_url`; `removal_requests.reason` and `contact_email`; `recreations.dish_name` and `maker_name`. The slice looks through the other text columns again.
- **Columns of JSON** (`content` in three tables, `findings`, `items`) are safe: JSON writes a NUL as `\u0000`, which is plain text, and the code parses it. They stay TEXT, never JSONB, which refuses that escape.
- **After that** the nine `CAST`s, `whole-text.ts` and its entry in `GOTCHAS.md` go. The three `whole-text.test.ts` files (`cookings/`, `recipes/`, `sources/`) and the cases with a NUL in `cookings/cookings.test.ts` and `kroger/saved-terms.test.ts` then expect the whole text without its NULs, where today they expect the NULs too. That is the one expectation this move changes, because PostgreSQL cannot meet it, and its pull request says so.

## Places that rely on one writer at a time

Today a function that does not wait runs from its first statement to its last with nothing in between. Once each statement is waited for, that holds only inside a transaction. **Each row below becomes one transaction, which reads again what it decides by.** The pull request that converts it names it.

For every write to a household's rows that includes `checkStillInHousehold`: the member is read by `signedIn`, before the handler, and from then on there is a wait before each write. The refusal is the one there is now, 409 "You left the household before this was saved. Try again.".

| File and function                                           | Read                                                               | Write that follows                                                                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `cookings/routes.ts`, `PATCH /cookings/:id`                 | The cooking                                                        | `updateCooking`, with the fields that were not sent; then the reply's read                                                                   |
| `cookings/routes.ts`, `PUT …/next-time-state`               | The cooking and its state                                          | `updateCooking`; then the reply's read                                                                                                       |
| `cookings/routes.ts`, `DELETE /cookings/:id`                | The member                                                         | The delete                                                                                                                                   |
| `cookings/logging.ts`, `logCooking`                         | The member; the cooking by its id; the version                     | `insertCooking`. A transaction already, without the member. The reply's read at the end goes in one transaction with `checkStillInHousehold` |
| `recipes/routes.ts`, `PUT …/current-version`                | The version                                                        | `setCurrentVersion`; then `getRecipe`                                                                                                        |
| `recipes/routes.ts`, `POST …/versions`                      | The member; the recipe; the version by its id                      | `addCurrentVersion`. A transaction already, without the member                                                                               |
| `recipes/routes.ts`, `DELETE /recipes/:id`                  | The member                                                         | The delete                                                                                                                                   |
| `recipes/recreation-routes.ts`, `POST …/from-recreation`    | `findRecreation`                                                   | `addRecipe`: the read moves into its transaction                                                                                             |
| `recipes/adding.ts`, `importRecipe`                         | `readSource`: that the source is not hidden                        | `addRecipe`, which asks again before it adds a recipe. If the source is hidden by then, the answer is the one for a hidden source            |
| `sources/reading.ts`, `read` in `sourceReader`              | `findKept`                                                         | `insertSource`                                                                                                                               |
| `sources/removal.ts`, `requestRemoval`                      | `findByAddress`                                                    | The request and the hiding. The read moves into the transaction                                                                              |
| `mistake-reports/reporting.ts`, `mistakeReporter`           | `prepare`, `findMisfit`, `isReportedElsewhere`                     | `keepReport` and `writeRight`                                                                                                                |
| `mistake-reports/reporting.ts`, `keepReport` in `readAgain` | The kept report, read before the use is taken                      | `insertReport` and the new version, in the transaction of `useAi`                                                                            |
| `households/routes.ts`, `POST /household/leave`             | `listMembers`                                                      | `moveToFreshHousehold`                                                                                                                       |
| `households/routes.ts`, `DELETE /household/members/:id`     | `listMembers`: who asks, who leaves and who has been there longest | `moveToFreshHousehold`                                                                                                                       |
| `households/invitations.ts`, `acceptInvitation`             | The member's own household, read by `signedIn`                     | `moveMember`. A transaction already, which reads the member again                                                                            |
| `households/invitations.ts`, `sendInvitation`               | The member; `listMembers`                                          | The invitation. The mail goes after the transaction                                                                                          |
| `auth/account.ts`, `deleteAccount`                          | The member's household, read by `signedIn`                         | The deletes, and `deleteHouseholdIfEmpty`. A transaction already, which reads the member's household again                                   |
| `auth/password-reset.ts`, `sendPasswordReset`               | `findCredentials`                                                  | The reset. The mail goes after the transaction                                                                                               |
| `auth/sign-up.ts`, `signUp`                                 | `findCredentials`, after the write                                 | The sign-up. The mail goes after the transaction                                                                                             |
| `kroger/routes.ts`, `POST /kroger/trips`                    | The member; `hasRecipe`                                            | `startTrip`                                                                                                                                  |

**Already one transaction, and stay as they are:** `useAi` (both), `googleSignIn` with `findOrAddGoogleMember`, `resetPassword`, `startSessionIfUnchanged`, `confirmSignUp`, `makeVersion`, `saveTerms`, `takeTrip`, `putRight`, `getOwnCopy`, `versionChecker`, `addRecipe`, `takeWriting` and its `addSearch`, `keepRecreation` and `removeRecreation`. Three things to keep in them:

- `insertVersion` numbers a version one above the last, so it is only ever called inside one.
- `countFinish` in `takeTrip` and `countRewrite` count in memory and do not wait.
- `is_kept` in `readAgain` is set once the transaction has ended, not inside it.

**Reads of several statements that must fit together:** `getRecipe` reads the recipe, then its versions, current version, credit and open notes. A route that only reads it opens a transaction for it, and so do the two reads in `importRecipe` for a link the household has. The last three reads in `mistakeReporter` (the member, the recipe, the outcome) are one transaction as well. The other lists read one statement after `hasRecipe`, and `getVersion` reads its check after it: they need none.

**In memory, beside the database.** The move does not change that one process serves the site, and these stay in memory: `auth/attempts.ts`, `places.ts`, `sources/video-slots.ts`, `kroger/limits.ts` and `kroger/site-day.ts`. Each counts without waiting. Four maps hold work that is under way, so that the same request sent twice is one piece of work, and there the order matters:

| Map                                                              | What to do                                                                                                                          |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `readings` in `readOnceAndAdd` (`recipes/adding.ts`)             | The entry is set before the first wait and taken out after `addRecipe` has ended. It covers `hasRecipe`, the reading and the write. |
| `readings` in `sourceReader` (`sources/reading.ts`)              | `findKept` is asked again by whoever sets the entry, inside the work the entry stands for.                                          |
| `readings` in `mistakeReporter` (`mistake-reports/reporting.ts`) | The report is read inside the work the entry stands for, and the look in the map and the setting have no `await` between them.      |
| `checks_under_way` in `versionChecker` (`recipes/checking.ts`)   | The look in the map and the setting have no `await` between them. The entry already covers the write.                               |

## How a feature becomes async while SQLite stays

**A second port on the same connection.** Slice 2 adds an implementation of the layer's `Database` on top of the open SQLite connection, as `Ports.async_database`, beside today's `Ports.database`. A feature that is converted uses the first, and one that is not uses the second. When none uses the second, it goes and the first takes the name `database`.

**What keeps the two apart.** Each transaction of the async port begins in a turn of the event loop of its own, and must end in that turn. Its statements are answered at once, so `work` needs no other turn unless it waits for something else, and then the port rolls it back and throws. So no other code of the server runs while one is open. A trial of 200 callers at once, mixing both kinds, had no statement of another caller inside a transaction (Node 22.23.5, 2026-12-30); slice 2 makes that a test.

**Callers before what they call.** A sync transaction cannot wait for an async helper, but an async one can call a sync helper: it is the same connection, so the helper's statements are part of the open transaction. So a feature is converted before the features it calls. `kroger/`, `mistake-reports/` and `cookings/` call `recipes/`, which calls `recreations/` and `sources/`; nearly all call `allowance/` and `households/`. `useAi` is async already and always called outside a transaction, so `allowance/` can go early. `signedIn` goes last, once every route reads the member again where it writes.

**The wrappers of a handler.** There are two. `signedIn` returns what its handler gives already, so an async handler can go in it from slice 3 on. `adminOnly` does not: slice 4 lets its handler give a promise and returns it. A handler that is given to the router itself may be async, since Express passes a rejected promise to the error handler.

## The slices

Each is one pull request, says "Part of #142", and passes every test. A member sees no difference, but that the 409 above can also answer a write that does not wait today, and that slice 14 drops NULs, which nobody sees. **Reviews:** a pull request that changes `CLAUDE.md` or a decision record gets two independent reviews, by the owner's decision of 2026-12-30, and so does one in a zone that `CLAUDE.md` names. Every slice but the first is one or the other: the feature slices rewrite statements that filter by household. Until slice 21 is done the live site stays on SQLite.

| #   | Title                                                           | Depends on           | Reviews |
| --- | --------------------------------------------------------------- | -------------------- | ------- |
| 1   | Lint refuses a promise that nobody waits for                    | #143                 | One     |
| 2   | An async database port on SQLite, beside today's                | 1                    | Two     |
| 3   | Kroger and the health route use the async database              | 2                    | Two     |
| 4   | The AI allowance uses the async database                        | 2                    | Two     |
| 5   | Mistake reports use the async database                          | 4                    | Two     |
| 6   | Cookings use the async database                                 | 4                    | Two     |
| 7   | Recipes use the async database                                  | 3, 5, 6              | Two     |
| 8   | Versions and their checks use the async database                | 7                    | Two     |
| 9   | Recreations use the async database                              | 7                    | Two     |
| 10  | Sources use the async database                                  | 5, 7                 | Two     |
| 11  | Accounts and sessions use the async database                    | 2                    | Two     |
| 12  | Households and the signed-in member use the async database      | 3 to 11              | Two     |
| 13  | One database port, and it is async                              | 12                   | Two     |
| 14  | A version's title in a column of its own, and text without NULs | 13                   | Two     |
| 15  | The PostgreSQL schema, proven equal to the SQLite one           | 14                   | Two     |
| 16  | The whole test suite also runs on PostgreSQL                    | 15                   | Two     |
| 17  | Tests of two clients at once on a real PostgreSQL               | 16                   | Two     |
| 18  | A setting chooses PostgreSQL                                    | 17                   | Two     |
| 19  | The health route reports the age of the last nightly dump       | 18                   | Two     |
| 20  | A script that copies the data to PostgreSQL and compares it     | 18                   | Two     |
| 21  | Switch the live site to PostgreSQL                              | 19, 20               | Owner   |
| 22  | Remove SQLite                                                   | 21, the owner's word | Two     |

### Before the features

**1. Lint refuses a promise that nobody waits for.** A forgotten `await` is the likeliest mistake of this whole move, and `hasRecipe` answering a promise is always true. Turn on `@typescript-eslint/no-floating-promises`, `no-misused-promises` and `await-thenable` for `server/src` in `eslint.config.js`, which needs lint to read the types there. Proof: a case for each in `tooling/lint-rules.test.js`.

**2. An async database port on SQLite, beside today's.** New `server/src/ports/sqlite-async-database.ts`, as described above; `Ports.async_database`; `index.ts` and `testing/test-server.ts` make it; `testing/interruptible-database.ts` interrupts both. Like the layer, it refuses a call on the database from inside a transaction, a write through `get` or `all` outside one, and a transaction used after its end. Proof: one set of tests run against this port and against `openTestDatabase`, plus the test of the two ports at once. In CI `openTestDatabase` needs a server. The PostgreSQL 17 service in `ci.yml`, its image pinned by digest, and `TEST_DATABASE_URL` come with #143, because the layer's own tests need them there. This slice depends on them, and adds them only if #143 did not. `CLAUDE.md`, the line on `await`: a transaction waits for nothing but the database.

### The features, a slice each

Each of these changes the folder's files in the first table, turns `?` into `$n` in the statements it touches, gives its helpers a `Reader` or a `Transaction`, and makes one transaction of each of its rows under "one writer". **Proof, for each:** the folder's own tests, `households/isolation.test.ts`, and `households/unfinished-writes.test.ts` with a case for each new transaction of several writes. For each row, a test makes the change at the first read with `interruptibleDatabase` and expects the write to go by what is there then. A test that calls a converted function directly gains an `await` and loses no assertion.

**3. Kroger and the health route.** `kroger/` and `health/routes.ts`. `clearExpiredRows` is waited for before the server listens, and before each snapshot. The saved terms of one search are read one after another or in one statement, never all at once. `start.test.ts` calls `startTrip`.

**4. The AI allowance.** `allowance/`, with `admin-only.ts`: a handler given to `adminOnly` may give a promise, and `adminOnly` returns it, so that a refusal inside one is answered. A test has an async handler that refuses. `writeFirst` in `useAi` is given the transaction, and may still be sync until slice 5.

**5. Mistake reports.** `mistake-reports/`, two rows and the map.

**6. Cookings.** `cookings/`, four rows. `docs/examples/README.md` names this folder as the one to copy, so its shape is the pattern for the rest.

**7. Recipes.** `recipes/recipes.ts`, `adding.ts`, `routes.ts`, `recreation-routes.ts` and `picture-routes.ts`, and the calls to `hasRecipe` and `getRecipe` in the three folders before it. Five rows, the first map and the reads that must fit together.

**8. Versions and their checks.** `recipes/versions.ts`, `checks.ts` and `checking.ts`, and their callers in `recipes/recipes.ts`, `recipes/routes.ts`, `cookings/`, `mistake-reports/` and `kroger/`.

**9. Recreations.** `recreations/`. What `takeWriting` gives (`addSearch`, `endSearch`, `giveSearchBack`, `giveBack`) becomes async, and `writeOnce` waits for each, in its `catch` too. `setSearch` is called inside a transaction and outside one, so it takes which to use.

**10. Sources.** `sources/`, two rows and the map, and the callers in `recipes/` and `mistake-reports/`.

**11. Accounts and sessions.** `auth/` but `signedIn`, three rows. No reply and no timing rule changes: an answer that is given before the work, as for a password reset, still is. `addMember` in `testing/members.ts` becomes async with it, so nearly every test gains an `await`.

**12. Households and the signed-in member.** `households/`, four rows, and `checkStillInHousehold` for every caller; then `signedIn` waits for the database before it calls the handler, and with it `adminOnly`. A handler that reads the request's own stream (`picture-routes.ts`) is tested with a body that arrives meanwhile.

**13. One database port, and it is async.** `Ports.database` becomes the async one. The sync interface stays only inside the SQLite files: `ports/sqlite-database.ts`, `migrations.ts`, `check-references.ts` and `ports/file-snapshots.ts`. Proof: no feature imports it, by a rule in `.dependency-cruiser.js` with a case in `tooling/boundaries.test.js`. `CLAUDE.md`, the lines on I/O and on `await`.

### PostgreSQL behind the same port

**14. A version's title in a column of its own, and text without NULs.** One new entry at the end of `MIGRATIONS` adds `recipe_versions.title`, fills it from `content` and takes the NULs out of stored text, and deletes the saved terms of `kroger/` that hold one; no entry before it changes. `insertVersion` writes the title. The wrapper takes NULs out of what is written. `searchTerms` in `kroger/` takes them out of a name before it makes the terms, so that a saved term is still one of them. The nine `CAST`s and `json_extract` go. Proof: a migration test with NULs at the start, in the middle, at the end and alone, and with null, and with two saved terms that differ only by a NUL; the changed `whole-text` tests.

**15. The PostgreSQL schema, proven equal to the SQLite one.** New `server/src/postgres-migrations.ts`: a list of its own, starting at 1, whose first entry is the whole newest schema by the rules in the table above. It may be edited in place until a live database has run it. The SQLite list stays as it is. Proof: one test reads both schemas and compares tables, columns, types by the rule INTEGER to BIGINT, nulls, defaults, keys, unique rules, references with their actions, indexes and checks. From here until SQLite goes, a change of schema is an entry in each list, and that test fails without the second. Also the test of the longest indexed texts, and `testing/schema-walk.ts` on both. `CLAUDE.md`, the line on `MIGRATIONS`; `docs/examples/README.md`; `docs/hosting.md`: a deploy that changes only the PostgreSQL list waits for no backup.

**16. The whole test suite also runs on PostgreSQL.** `startTestServer`, and each test that opens a database, asks one helper, which gives SQLite or `openTestDatabase` by a variable. `npm test` runs SQLite; a second script runs the same files on PGlite, or on a server where `TEST_DATABASE_URL` names one. `ci.yml` runs both, the second against the PostgreSQL it has since #143. The rest of the table's statements get their common form here. Tests of SQLite itself run on SQLite only and are named in the pull request; nothing else is left out. It changes `ci.yml`, which `docs/hosting.md` keeps for the owner to deploy.

**17. Tests of two clients at once on a real PostgreSQL.** New `*.race.ts` tests, which use `createRealDatabase` and two clients: the use of the allowance, a new version's number, a recreation's name, a source's address, and leaving a household. CI runs them with the layer's own. Proof: each one fails when its transaction is taken away. It changes `ci.yml` too.

**18. A setting chooses PostgreSQL.** `settings.ts` reads the address, the database, the two logins and how each signs in. **While the address is absent the server uses SQLite, exactly as before.** With it, `index.ts` calls `startDatabase`, and a part that is missing stops the start with its name. On PostgreSQL there is no snapshot and no backup by the app, so the expired rows of `kroger/` are cleared by a timer of their own, and `GET /api/ready` is mounted. `deploy.sh` checks the settings of whichever is chosen and waits for `/api/ready` on PostgreSQL. Proof: `settings.test.ts`, `start.test.ts` for both, the deploy tests. `docs/hosting.md`, `.env.example`, `0010-kroger-cart.md`, `CLAUDE.md` ("Stack") and `0001-architecture.md`. It changes files that `docs/hosting.md` keeps for the owner to deploy.

**19. The health route reports the age of the last nightly dump.** A port that gives when the newest dump was made, a stand-in for tests, and a field in `shared/src/health.ts`; absent on SQLite. When the place cannot be read the route still answers, and says that the age is not known. **`needs: josh`:** where the shared server's nightly dumps are kept and how they are named, and read access to that place for the web app's identity.

**20. A script that copies the data to PostgreSQL and compares it.** It opens the SQLite file read-only and refuses one whose schema is not the newest. It writes in one transaction, parents before children, versions by their number. Run again it empties the tables and copies anew, but only when an argument says so. Then it counts every table on both sides and compares every row by its key, and prints counts and table names, never a value. It ends with an error on any difference. Proof: made-up data in all 21 tables, copied twice; a changed, a missing and an extra row are each found; the file is the same byte for byte afterwards. The commands for slice 21 are written in `docs/hosting.md` here, without the server's address or a login.

### The owner's steps

**21. Switch the live site to PostgreSQL. `needs: josh`.** The exact commands come from slice 20. In order:

1. Before: the app's database and its two logins exist, the live build has slices 1 to 20, and `/api/health` answers `ok`. The privacy policy's sentence on how long backups are kept is true of the server's own copies and of the dumps; if not, that is settled first.
2. Stop the app, so that nothing is written. Take a copy of the database file and keep it.
3. Run the copy script on that file. It must end without an error and print equal counts for all 21 tables.
4. Set the settings of slice 18 and start the app.
5. After: `/api/ready` answers `ready` and `/api/health` answers `ok`. Sign in, open a recipe, log a cooking and delete it, and look in the log for errors.
6. To go back: remove the address setting and restart. The site is then as it was at step 2, and what was saved since is only in PostgreSQL. So decide soon.

**22. Remove SQLite,** once the owner says that the switch has held: the SQLite ports, `migrations.ts` and its files, `check-references.ts`, `backups/`, the snapshot, backup-store and last-backup ports, the copy script, the settings `DATA_DIR` (if nothing else uses it: mail without a key is written there), `DATABASE_PATH` and `BACKUP_CONTAINER_URL`, their checks in `deploy.sh`, and the tests of these. PostgreSQL is then required. The start check in `deploy-package.sh` needs a PostgreSQL that the packaged server can open, on the PC that deploys too, and may not become a weaker check. Docs: `CLAUDE.md`, `GOTCHAS.md`, `GLOSSARY.md`, `README.md`, `docs/hosting.md`, `0001-architecture.md` and this plan, which is deleted. Deleting the old file on the host and the old backups is the owner's step.
