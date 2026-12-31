# No hold list

Issues #139 and #38. The rule itself is in [`hosting.md`](../hosting.md#unattended-deploys), "Unattended deploys".

## Decided by the owner

As the body of issue #139 records it:

> **Decision (Josh, 2026-12-29).** "No hold list period, we're building too many apps for me to babysit these each. AI is leading the charge." The rule is the one Did She Eat adopted on 2026-12-28 (kindyj/didsheeat pull request 161 and its `docs/decisions/0018-no-hold-list.md`).

> - No changed file and no kind of change makes a build wait for the owner. A merged change is deployed by the manager once the section's conditions pass.
> - The conditions that protect the deploy itself stay: checks green on the commit, the plan's memory under its limit, a recent backup before a database change, the site healthy afterwards.
> - After a failed deploy the manager pages the owner, reads the deploy log, may retry once when the host did not answer, then fixes the cause through a normal reviewed pull request and deploys again. It never restarts the app, rolls back or changes a setting.

As the body of issue #38 records it:

> Decision (Josh, 2026-12-25), made for every project manager agent at once: [...]
>
> - After a failed deploy the manager pages Josh, reads the deploy logs, fixes the cause through a normal reviewed pull request and deploys again. It may retry once when the host did not answer. It never restarts the app, rolls back or changes a setting.
> - What is live is read from the deployed commit and its ancestry, never from timestamps.

From his comment of 2026-12-28 on issue #38, after nine merges had waited on a deploy:

> "Why are we not doing unattended deploys. That is critical." and "As far as the manager goes. It should now be using a shared rule set. I want to remove the hold conditions."

From his comment of 2026-12-30 on issue #38:

> So the part still open here, the hold that only the owner lifts after a failed deploy, goes

## What follows from it

- **Nothing about a change makes its deploy wait for the owner:** not its files, not its kind, not whose pull request it came from. That includes the deploy scripts, `azure/`, `server/src/settings.ts`, `ci.yml` and the "Unattended deploys" section itself. Whether a change is right is settled in review, before it merges.
- **A database change waits for a recent backup,** which waits on no one.
- **The section is read at the commit that is live.** A change to it counts from the deploy that carries it, and that deploy, this one included, is judged by the section as it was.
- **The owner sets a new or changed setting on the host before the code that needs it merges.** A merge that needs one the host lacks is deployed all the same, and if the deploy then fails, "After a failed deploy" applies.
- **Every other deploy still needs the owner's word,** and so does every change to Azure, DNS or a setting.

## How it was built, and open to change

- **A deploy is still once in a day's run, as its last act.** Neither issue changes that. The one retry is the only second deploy in a run.
- **"The host did not answer" is one exact last line of the script:** Azure did not report the deploy's end in time. When Azure did report success and the site does not show the build, the script ends with another line, and the cause is fixed and not sent again.
- **The agent keeps the state of a deploy in its own notes,** written before each step, so that a run that was cut short is seen by the next one and the retry is used once.
- **A stop before the upload is a refusal and not a failure,** so a failed test run inside the script holds nothing.
