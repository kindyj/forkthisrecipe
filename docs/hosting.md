# Hosting

**The site has been live since its first deploy on 2026-12-25.** This page describes the setup that `scripts/deploy.sh` and `azure/origin-access.json` are written for. What is still missing is listed under [Not in place yet](#not-in-place-yet).

**Every change to Azure or DNS needs the owner's approval first. So does a deploy, except the daily manager agent's unattended one** (see [Unattended deploys](#unattended-deploys) for when that is allowed).

## The app and Cloudflare

- Web app **`forkthisrecipe`** in resource group **`forkthisrecipe`** (Central US), Linux. The code is built for Node 26, and the host runs Node 22 until the owner changes its runtime, so CI runs the checks on both. The app runs on a plan shared with the owner's other apps, so it shares that plan's CPU and memory. HTTPS only, minimum TLS 1.2, HTTP/2, always on, FTPS disabled.
- **https://forkthisrecipe.com** reaches the app through Cloudflare's proxy. Visitors get Cloudflare's certificate.
- **Session affinity is off.** The app runs as one copy, so no visitor needs routing to a particular one, and with it off Azure sets no routing cookie. Read 2026-12-25: `clientAffinityEnabled` is false and the home page answers with no `Set-Cookie`.

| Record  | Name                     | Points to                                                                            | Proxied |
| ------- | ------------------------ | ------------------------------------------------------------------------------------ | ------- |
| TXT     | `asuid`                  | the app's domain verification id, which proves ownership to Azure                    | no      |
| CNAME   | `forkthisrecipe.com`     | `forkthisrecipe.azurewebsites.net`                                                   | yes     |
| CNAME   | `www`                    | `forkthisrecipe.com`; a redirect rule answers `https://www.*` with a 301 to the root | yes     |
| TXT     | `resend._domainkey.mail` | DKIM for the sending domain `mail.forkthisrecipe.com` at Resend                      | no      |
| MX, TXT | `send.mail`              | Resend's bounce address and SPF                                                      | no      |
| CNAME   | `rsend.mail`             | Resend                                                                               | no      |
| MX, TXT | `forkthisrecipe.com`     | Cloudflare Email Routing's three mail servers and its SPF                            | no      |
| TXT     | `cf2024-1._domainkey`    | DKIM for Cloudflare Email Routing                                                    | no      |

- **Mail to `contact@forkthisrecipe.com` is forwarded to the owner's mailbox by Cloudflare Email Routing.** It is the address the legal screens and the Google join notice give. Cloudflare added and locked the two Email Routing rows above, and no other address at the domain has a rule. Set up 2026-12-25.
- **Every answer under `/api` carries `Cache-Control: no-store`,** set in one place in `server/src/app.ts`. Of the website's own files only the service worker gets it (`server/src/web-export.ts`).
- **Every answer carries the security headers set in `server/src/app.ts`.** `Strict-Transport-Security` is among them only while `PUBLIC_URL` is https.
- **Never give Cloudflare a rule that caches `/api`.**
- **Only Cloudflare can reach the app.** The access restrictions in `azure/origin-access.json` allow Cloudflare's published ranges and deny everything else. Test the live site through https://forkthisrecipe.com.
- **After any change to the app's networking**, this must print 403: `curl -s -o /dev/null -w "%{http_code}" https://forkthisrecipe.azurewebsites.net/`
- The ranges match cloudflare.com/ips as of 2026-12-22. When Cloudflare changes its list, change the file, then apply it from Git Bash at the repository's root:

```sh
export MSYS_NO_PATHCONV=1
az rest --method patch --output none \
  --url "https://management.azure.com/subscriptions/$(az account show --query id -o tsv | tr -d '\r')/resourceGroups/forkthisrecipe/providers/Microsoft.Web/sites/forkthisrecipe/config/web?api-version=2023-12-01" \
  --body @azure/origin-access.json
```

## Settings

Configuration lives in the app's settings on Azure, not in the repository. `server/src/settings.ts` defines what the server reads; a setting it does not read yet does no harm.

**The owner sets a new or changed setting on the host before the code that needs it merges.** A merge is deployed unattended, and the daily manager agent never changes a setting.

`scripts/deploy.sh` refuses to run while one of these is wrong:

| Setting                          | Value                          | Why                                                                                                                                 |
| -------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                           | `0.0.0.0`                      | The default accepts connections only from inside the container.                                                                     |
| `DATA_DIR`                       | `/home/data`                   | The folder for everything the server writes. A deploy empties the app's own folder, `/home/site/wwwroot`, so it must be outside it. |
| `DATABASE_PATH`                  | `/home/data/forkthisrecipe.db` | The database file. It overrides the one in `DATA_DIR`.                                                                              |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `false`                        | The zip is already built.                                                                                                           |
| `PUBLIC_URL`                     | `https://forkthisrecipe.com`   | Where people open the site. Links in mail start with it.                                                                            |
| `VISITOR_HEADER`                 | set, to one header's name      | The header in which Cloudflare names the visitor's address. The script checks only that it is set.                                  |

Planned, and neither set on the host nor read by the server yet:

| Setting          | What it is for                          |
| ---------------- | --------------------------------------- |
| `SQLITE_JOURNAL` | The journal mode the database must use. |

Sending mail needs `RESEND_API_KEY`. It is set (setting names read 2026-12-25), and `scripts/deploy.sh` does not check it.

| Setting          | What it is                                                                    |
| ---------------- | ----------------------------------------------------------------------------- |
| `RESEND_API_KEY` | Secret. The key for Resend. Set it with `scripts/set-key.ps1 Resend`.         |
| `MAIL_FROM`      | The sender. `Fork This Recipe <no-reply@mail.forkthisrecipe.com>` unless set. |

Signing in with Google needs these two. Both are set (setting names read 2026-12-25), and `scripts/deploy.sh` does not check them.

| Setting                | What it is                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_CLIENT_SECRET` | Secret. The client secret of the website's client at Google. Set it with `scripts/set-key.ps1 Google`.        |
| `GOOGLE_CLIENT_ID`     | The website's client id at Google, a public value. It turns signing in with Google on; without it, it is off. |

- **Set `GOOGLE_CLIENT_SECRET` first, then `GOOGLE_CLIENT_ID`.** Each change restarts the app, and the server does not start with the id alone. Remove the id to turn it off again.
- **The owner enters the secret:** `pwsh -NoProfile -File scripts/set-key.ps1 Google`, which asks for it at a hidden prompt. How Google shows and replaces a secret: https://support.google.com/cloud/answer/15549257, read 2026-12-22.
- **Before the id is set, the website's client at Google must have `https://forkthisrecipe.com/google-sign-in` as an authorised redirect URI.** The server names that address from `PUBLIC_URL`, and it must match exactly.

Adding ingredients to a Kroger cart needs these two. **Both are set** (setting names read 2026-12-27), and `scripts/deploy.sh` does not check them. The first add to a real cart was done on 2026-12-28 (#56). With either one missing the feature is hidden, and with only one missing the server names it in the log as it starts.

| Setting                | What it is                                                                        |
| ---------------------- | --------------------------------------------------------------------------------- |
| `KROGER_CLIENT_ID`     | The client id of the site's production application at Kroger, "Fork This Recipe". |
| `KROGER_CLIENT_SECRET` | Secret. Belongs to that id. Set it with `scripts/set-key.ps1 Kroger`.             |

- **The application at Kroger must have `https://forkthisrecipe.com/api/kroger/callback` as its redirect URI,** and the Products, Cart and Locations APIs. Without Locations, choosing a store answers that the stores could not be looked for, and the rest works. The server names that address from `PUBLIC_URL`, and it must match exactly.
- **The owner enters the secret:** `pwsh -NoProfile -File scripts/set-key.ps1 Kroger`, which asks for it at a hidden prompt.

Reading recipes with AI needs these. `GEMINI_API_KEY` and `ADMIN_EMAILS` are set (setting names read 2026-12-25) and the others are left at their defaults; `scripts/deploy.sh` does not check them.

| Setting               | What it is                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GEMINI_API_KEY`      | Secret. The key for Google's Gemini API. It turns the AI on; without it, recipes can only be typed in. Set it with `scripts/set-key.ps1 Gemini`. |
| `GEMINI_MODEL`        | The model's id. `gemini-3.1-flash-lite` unless set.                                                                                              |
| `ADMIN_EMAILS`        | The admins' addresses, with commas between them. Personal data: never write the value in this repository.                                        |
| `BETA_USES_PER_DAY`   | 20 unless set.                                                                                                                                   |
| `FREE_USES_PER_MONTH` | 5 unless set.                                                                                                                                    |
| `SITE_USES_PER_DAY`   | 300 unless set. For everybody but admins together.                                                                                               |

**Google allows the site 200 searches a day.** In the Google Cloud console, project "ForkThisRecipe", Quotas & System Limits, "GenerateContent requests per day with Search functionality enabled (paid tier)" is 200 for the model gemini-3, where the default is 1,500. The owner had it lowered on 2026-12-28, and it was read on the page that day. The quota's name counts requests with search enabled, while Google bills for each search query, and one request can make several. The two are not the same count, and which of them the quota counts has not been tried.

**The owner enters the key:** `pwsh -NoProfile -File scripts/set-key.ps1 Gemini`, which asks for it at a hidden prompt.

Backing up the database needs this one. `scripts/deploy.sh` does not check it.

| Setting                | What it is                                                                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_CONTAINER_URL` | `https://forkthisrecipebackups.blob.core.windows.net/backups`, a public value. It turns the daily backup on; without it, there is none. See [Backing up](#backing-up-the-database). |

Azure sets `PORT` itself, and `IDENTITY_ENDPOINT` and `IDENTITY_HEADER` because the web app has a managed identity. Never set those by hand.

- **Never turn on SQLite's WAL mode here.** `/home` is a network disk, and WAL needs shared memory that a network disk cannot give. The server sets no journal mode, so SQLite uses its default, a rollback journal. That has not been observed on the host yet.
- **List setting names only, never values:** `az webapp config appsettings list -g forkthisrecipe -n forkthisrecipe --query "[].name"`
- **Pass `--output none` to `az webapp config appsettings set`,** so it never prints settings back.
- **Never pass a key on a command line.** It lands in shell history. Read it from a hidden prompt or a file outside any repository.

## Deploying

`bash scripts/deploy.sh` from Git Bash on Windows, signed in to `az`. Add `--dry-run` for everything except the upload; it lists every reason a real deploy would be refused and exits non-zero if there is one. `--dry-run <branch>` does the same for another branch on GitHub, such as a pull request's, and always ends in a refusal because the branch is not `main`.

**What is uploaded is built from the commit that `refs/heads/main` of `https://github.com/kindyj/forkthisrecipe.git` is at.** The script fetches that commit from that address into a new temporary folder and builds only there. The checkout it is run from supplies the script and nothing else: its branch, its files, its commits and its `origin` play no part. Git runs without the settings of the shell, the user or the PC.

1. Fetches the commit and prints its id, date and subject. Refuses if its own file differs from `scripts/deploy.sh` in that commit.
2. Reads the subscription `az` is signed in to and names it in every later `az` call. Refuses unless the web app `forkthisrecipe` there has the address `forkthisrecipe.azurewebsites.net` and serves `forkthisrecipe.com`.
3. Refuses while the five-minute average `MemoryPercentage` of the web app's plan is 85% or more, a setting above is wrong, the web app has a startup command, or the direct address does not answer 403.
4. In the temporary folder: `npm ci`, then the four checks, the last of which builds the website for the zip. Fails if a committed file has changed or a new file is not ignored. The folder is deleted when the script ends, except the zip of a finished dry run.
5. Builds the zip with `scripts/deploy-package.sh`, unpacks it, and starts the server from it on this PC. CI does this step too, on Linux.
6. Fetches `main` from GitHub again and refuses if it is no longer at that commit. Then it uploads the zip and waits for `https://forkthisrecipe.scm.azurewebsites.net/api/deployments` to report status 4, which is success.
7. Waits for https://forkthisrecipe.com to show the new build in its `<meta name="build">` tag, which is the commit and the time it was packaged, then checks `/api/health` and that the direct address still answers 403.

**Do not deploy within 5 minutes of changing a setting.** The change restarts the app and its deploy service, which cuts off a deploy sent meanwhile.

### Unattended deploys

The daily manager agent deploys `main` with nobody asked: once in a day's run, as the last act of the run, when a merge is waiting and every condition below is met. It does not matter who merged it, or whether that run or an earlier one did. Everything else on this page still applies to it, the script's own refusals included.

**No changed file and no kind of change makes a build wait for the owner** ([`0016-no-hold-list.md`](decisions/0016-no-hold-list.md)). When the conditions are met, the deploy sends all of `main`.

**This section is read at the commit that is live,** with `git show <live>:docs/hosting.md`, its commands included, so that a change still waiting cannot alter the rules that judge it.

**The conditions.** Each is decided by its command. One that is not met, or that cannot be decided, means no deploy in this run: the agent's report names it, and the merge waits for a later run.

- **The live commit is read from the site, never worked out from a time.** The command prints one line, and `<live>` is the 40 characters before the first `-` in its `content`:

  ```sh
  curl -s --compressed --max-time 20 https://forkthisrecipe.com/ | grep -oE '<meta name="build" content="[0-9a-f]{40}-[^"]*">'
  ```

- **The live commit is an ancestor of `origin/main`, and a merge is waiting.** The comparison below prints `COMPARED <live> <tip>`, and the two differ. `<tip>` is the commit at the tip of `origin/main`, the one the other conditions are checked for.
- **CI passed on exactly that commit.** This prints `<tip> completed success`:

  ```sh
  gh run list --repo kindyj/forkthisrecipe --workflow ci.yml --branch main --event push --commit <tip> --limit 1 \
    --json headSha,status,conclusion --jq '.[] | [.headSha, .status, .conclusion] | join(" ")'
  ```

- **A database change has a recent backup.** The comparison prints `DATABASE SAME`, or the backup read below prints `RECENT`.
- **The newest deployment in Azure's record is complete and succeeded.** This prints `4` and `true`. While a failed deploy is open, `3` may stand in place of `4`, but never anything in place of `true`:

  ```sh
  az rest --url https://forkthisrecipe.scm.azurewebsites.net/api/deployments --resource https://management.azure.com/ \
    --query "[0].[to_string(status), to_string(complete)]" --output tsv --only-show-errors
  ```

- **No failed deploy is open,** or this deploy is one of the two that "After a failed deploy" allows.
- **At least 25 minutes of the agent's run are left.**

The plan's memory is a condition too, and the script decides it: it refuses at the limit.

**The comparison.** In Git Bash, in a checkout, after `git fetch origin`, with the live commit written out in the first line:

```sh
bash -s -- "<live commit>" <<'CHECK'
export LC_ALL=C
live="$1"
stop() { echo "NOT DECIDED: $1"; exit 1; }
[[ "$live" =~ ^[0-9a-f]{40}$ ]] || stop "the live commit is not 40 characters"
git rev-parse --verify --quiet "$live^{commit}" >/dev/null || stop "the live commit is not in this checkout"
tip="$(git rev-parse --verify --quiet 'origin/main^{commit}')" || stop "origin/main cannot be read"
git merge-base --is-ancestor "$live" "$tip" || stop "the live commit is not an ancestor of origin/main"
changed="$(git diff --no-renames --name-only "$live" "$tip")" || stop "the changed paths cannot be read"

migration_imports() { git show "$1:server/src/migrations.ts" | sed -nE "s#.*(from|import) '\./([^']+)'.*#server/src/\2#p"; }

echo "COMPARED $live $tip"
before="$(migration_imports "$live")"
after="$(migration_imports "$tip")"
database_files="$(printf '%s\n' server/src/migrations.ts server/src/ports/sqlite-database.ts "$before" "$after" | sed '/^$/d')"
database="$(grep -Fx -e "$database_files" <<<"$changed")"
if [[ -n "$before" && -n "$after" && -z "$database" ]]; then echo "DATABASE SAME"; else echo "DATABASE DIFFERS $database"; fi
CHECK
```

- **Only the exact words `DATABASE SAME` say that the database did not change.** After `DATABASE DIFFERS`, the deploy needs the backup read. `NOT DECIDED`, an error or a missing line means no deploy.
- `DATABASE` looks at `migrations.ts`, every file it imports and `sqlite-database.ts`. When a migration's own file imports another that changed, the agent counts that as a database change too.

**The backup read, before a database change.** Backup names carry their UTC time, so the names alone answer this. It opens no backup and reads no setting:

```sh
names="$(az storage blob list --account-name forkthisrecipebackups --container-name backups --auth-mode login \
  --num-results "*" --query "[].name" --output tsv --only-show-errors)" || names=""
newest="$(tr -d '\r' <<<"$names" | grep -E '^forkthisrecipe-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}-[0-9]{3}Z\.db$' | sort | tail -n 1)"
now="$(date -u +forkthisrecipe-%Y-%m-%dT%H-%M-%S)"
oldest_allowed="$(date -u -d '26 hours ago' +forkthisrecipe-%Y-%m-%dT%H-%M-%S)"
if [[ -n "$newest" && -n "$now" && -n "$oldest_allowed" && "$newest" > "$oldest_allowed" && "$newest" < "$now" ]]; then
  echo "RECENT $newest"
else
  echo "NOT RECENT $newest"
fi
```

After anything but `RECENT`, an error included, the build waits for a later run, when there is a newer backup. A time in the future is not recent. Two daily backups can be about 25 hours apart, since the server looks once an hour whether one is due, so 26 hours leaves room for that and no more.

**How it deploys.** `bash scripts/deploy.sh`, from a checkout at `origin/main`, with its whole output written to a file beside the agent's notes, which are kept outside this repository.

- Before the script starts, the agent writes `<tip>` and the time in its notes. Once the script and the checks afterwards have ended, it writes the result beside them.
- The script prints a `Commit` line for what it fetched before it builds. The agent reads that line while the script runs. If it is missing or names another commit than `<tip>`, the agent stops the script before `== Upload`.
- `== Upload`, on a line of its own, marks the start of the upload.

**A refusal is not a failure.** When the script is confirmed to be no longer running and its complete output has no `== Upload` line, nothing was uploaded and the site is as it was. That holds however it ended: with `REFUSED:`, with `DEPLOY FAILED` in a check or the build, stopped by the agent, or cut short with the run. The build waits for the next run, and a cause in the code is fixed through a normal reviewed pull request. An output file that is missing or cannot be read means a failed deploy, not a refusal. When the refusal is that the direct address did not answer 403, the agent also pages the owner.

**Afterwards** the agent reads the live commit again, which must be `<tip>`, and checks that:

- `curl -s --max-time 20 https://forkthisrecipe.com/api/health` prints JSON whose `status` is `ok`;
- `curl -s -o /dev/null --max-time 20 -w '%{http_code}' https://forkthisrecipe.com/api/ai-allowance`, which is signed out, prints 401;
- `curl -s -o /dev/null --max-time 20 -w '%{http_code}' https://forkthisrecipe.azurewebsites.net/` prints 403.

**After a failed deploy.** A deploy has failed when its output has the `== Upload` line and the script then ended with any exit code but 0 or was cut off, or when a check afterwards gives a wrong answer or none. A note without a result is a failed deploy as well, unless it is a refusal as described above. The agent pages the owner, reads the deploy's output and Azure's log of the deployment, and finds the cause. The failed deploy is then open, and `<failed>` is the commit in its note. While it is open the agent deploys in two ways only, and every condition above applies to both:

1. **One retry, when the host did not answer.** It is a second deploy in the same run, of the same commit: `<tip>` is still `<failed>`. The last line of the script's output must be exactly this:

   ```text
   DEPLOY FAILED: Azure did not report success within 600 seconds: https://forkthisrecipe.scm.azurewebsites.net/api/deployments
   ```

   The agent writes in its notes that the retry is used before it starts it. A retry that fails does not earn another.

2. **The fix, in a later run.** The cause is fixed through a normal reviewed pull request. When that merges, the agent writes the merge in its notes as `<fix>`. Both of these must exit 0, and `<fix>` must not be `<failed>`:

   ```sh
   git merge-base --is-ancestor <failed> <fix>
   git merge-base --is-ancestor <fix> <tip>
   ```

   If this deploy fails too, the agent pages the owner again, `<failed>` becomes its commit, and the old `<fix>` is struck from the notes. It is a failed deploy like any other: at most the one retry of point 1, under exactly its conditions, and after that only a new fix.

- **A failed deploy is closed by a deploy that succeeds:** the script exits 0 and every check under "Afterwards" is right. It is also closed when a later run finds that the site runs it after all: `git merge-base --is-ancestor <failed> <live>` exits 0, Azure's record prints `4` and `true`, and the checks of `/api/health`, `/api/ai-allowance` and the direct address are right. Nothing else closes it, and nothing written on GitHub does.
- **Notes that cannot be read decide nothing,** so there is no deploy in that run, and the agent pages the owner.
- **While the site shows no build, the live commit cannot be read,** and so there is no deploy, of a fix either. The page to the owner says so.
- **The agent never restarts the app, never rolls back and never changes a setting.** Rolling back includes putting an older build back and restoring a backup. When the cause lies in Azure, DNS or a setting, the page says what it found.

### Why the zip is already built

The zip holds the server compiled to JavaScript, its production packages, and `client/dist`. Azure unpacks it and runs `npm start`, which the zip's own `package.json` defines as `node server/src/index.js`, so the web app needs no startup command.

- Azure's build would run `npm install` for the whole workspace, Expo's build tools included, on a plan shared with other sites.
- npm links `shared/` into `node_modules`, and a zip cannot carry a link. The packaging puts a compiled copy there instead.
- What was started from the zip on this PC and in CI is what runs on the host. That holds only while every server package is plain JavaScript, so packaging fails on a compiled one.

A package the running server imports belongs in `dependencies` in `server/package.json` or `shared/package.json`. Anything else is left out of the zip.

## Backing up the database

While `BACKUP_CONTAINER_URL` is set, the server sends a copy of the whole database to that container once in each UTC day. The code is `server/src/backups/`.

- **Where:** the container `backups` in the storage account `forkthisrecipebackups` (East US 2; the web app is in Central US). The server signs in with the web app's managed identity, which has the role Storage Blob Data Contributor on that container only. There is no key: shared-key access is off.
- **When:** the server checks as it starts and every hour after. It makes a backup unless `/home/data/last-backup.txt` holds a time in the same UTC day, so a restart does not skip a day. A second backup in one day is possible, and harmless: when that time could not be written, or when two copies of the server overlap during a restart. A failed backup is logged and tried again an hour later. To have one made at the next check, delete that file.
- **What:** the server first asks the container about the new backup's name, so a missing role or an unreachable account fails there. Then SQLite's `VACUUM INTO` writes a consistent snapshot to `/home/data/backup-snapshot.db`, which is uploaded and deleted. The server answers nothing while the snapshot is written: on the owner's PC (2026-12-25) 1.5 seconds for 50 MB, but anything from 0.05 to 12 seconds for less than 1 MB while the PC was busy. It has not been measured on the host.
- **Names:** `forkthisrecipe-2026-12-25T03-04-05-678Z.db`, with the UTC time. A backup never replaces another.
- **How long:** 90 days, plus 30 days after deletion: the account deletes a backup 90 days after it was made and can still bring it back for 30 days. The privacy policy says about 120 days, so change both together.
- **Did it work:** the app's log says `The database was backed up as <name>.` or the error, and the container lists the backups:

```sh
az storage blob list --account-name forkthisrecipebackups --container-name backups --auth-mode login \
  --query "[].{name:name, bytes:properties.contentLength}" --output table
```

### Restoring a backup

**Try it only with the owner's approval: it replaces the live database.** Everything saved since the backup is lost, and what was deleted since comes back. Opening a restored snapshot is tested (`server/src/ports/file-snapshots.test.ts`). Step 1 was tried on 2026-12-25; the steps after it have not been tried on the host. Run them from Git Bash, signed in to `az` as somebody with a role that reads blobs in the container, such as Storage Blob Data Reader; owning the subscription is not enough.

1. Download the backup to a folder outside any repository, and check it. It must print `ok`:

   ```sh
   export MSYS_NO_PATHCONV=1
   az storage blob download --account-name forkthisrecipebackups --container-name backups --auth-mode login \
     --name <backup> --file restore.db --output none
   node -e "const { DatabaseSync } = require('node:sqlite'); console.log(new DatabaseSync('restore.db').prepare('PRAGMA integrity_check').get().integrity_check)"
   ```

2. Stop the app: `az webapp stop -g forkthisrecipe -n forkthisrecipe`
3. Set the old database aside. In the app's Advanced Tools (Kudu, at `https://forkthisrecipe.scm.azurewebsites.net`), open a shell and rename `/home/data/forkthisrecipe.db` to `before-restore.db`. If there is a `forkthisrecipe.db-journal`, rename it to `before-restore.db-journal`: SQLite would otherwise apply the old database's journal to the restored one.
4. Put the backup at `DATABASE_PATH`. **`--clean false` matters:** cleaning would empty the folder the file goes to, which holds everything the server has written. `--track-status false` is there because the app is stopped: the command would otherwise wait for it to start, and can report a failure although the file arrived. A target outside `/home/site/wwwroot` has not been tried on this host.

   ```sh
   az webapp deploy -g forkthisrecipe -n forkthisrecipe --src-path restore.db --type static \
     --target-path /home/data/forkthisrecipe.db --clean false --restart false --track-status false
   ```

   If the upload is refused, delete any partial `forkthisrecipe.db`, rename `before-restore.db` back to `forkthisrecipe.db` (and its journal, if there was one), and start the app as in step 5. The site is then as it was.

5. Start the app: `az webapp start -g forkthisrecipe -n forkthisrecipe`. The server brings an older schema up to date as it starts.
6. Check https://forkthisrecipe.com/api/health, sign in and open a recipe. Then delete `restore.db` from the PC, and `before-restore.db` from the host once it is not needed: both hold personal data.

The individual-file deploy: [Microsoft](https://learn.microsoft.com/en-us/azure/app-service/deploy-zip), read 2026-12-25.

## Not in place yet

- The app at Google was in Testing status when signing in with Google was set up. That does not limit who can sign in: the app asks only for `openid email`, and Google exempts such requests from the test-user list ([Google](https://support.google.com/cloud/answer/15549945), read 2026-12-25).
- `SQLITE_JOURNAL`: the setting on the host, and the server reading it.
- [Restoring a backup](#restoring-a-backup) onto the host (#6). The daily backup works: the first arrived on 2026-12-25, about 5 seconds after it was begun for a database of 240 KB. Downloaded to a PC, it passed `integrity_check` and the server started from it. Steps 2 to 6, which replace the live database, have not been tried. Azure also keeps its own snapshots of `/home` on this plan for 30 days in the same datacentre ([Microsoft](https://learn.microsoft.com/en-us/azure/app-service/manage-backup), read 2026-12-24). A restore from one has not been tried.
- An iPhone build (#20).
