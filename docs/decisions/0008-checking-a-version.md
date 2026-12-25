# Checking a version

A member can press "Check this version" to have the AI look for problems in it. Decided by the owner on 2026-12-25 in issue #27, except where this says otherwise. The route is in `0006-recipe-box.md` and the screens in `0007-recipe-screens.md`.

## Decided by the owner

- **What is checked is the recipe as it stands,** above all what a change may have upset: amounts out of proportion, a step that names an ingredient no longer listed, an ingredient no step uses, times and temperatures that no longer fit, and food safety. Whether a rewrite followed its change note is not checked.
- **It runs only on a press,** never when a version is made or opened.

## Chosen while building, and open to change

- **A check costs one use,** like every other question to the AI.
- **The latest check is kept with the version.** A version never changes, so its check does not go out of date. Opening the version again shows it to the whole household at no cost. Checking again replaces it, and a check that fails leaves the last one.
- **A check is a row of its own, in `version_checks`,** and not a column of `recipe_versions`, whose rows are never changed. Its key is `(household_id, version_id)`, so a version has one at most, and it goes when its version does. It does not say who asked: the use in `ai_uses` does.
- **A check is kept only if the version still says what the AI read.** If it was deleted while the AI worked, or put back under its id with other content, the answer is the 404 of a version that is gone. The earlier version is not compared: where it was not recorded it can change when a cooking is deleted, and the check is still of a version that is there.
- **A stored check that can no longer be read counts as none,** as when a kind of finding has been taken out since. The version stays readable, and a new check replaces it.
- **The route answers with the whole version,** in the same shape as reading it, so there is one place where a check is found.
- **The AI is also given an earlier version, to see what changed.** That is the version it was made from, which `recipe_versions.made_from_version_id` records: the one the "Fork it" screen started from, or the one that was cooked. It is null for a recipe's first version, for versions made before it was recorded (issue #32), and for one sent by an app too old to say. For those it is a guess: the version that was cooked, when a cooking made this one and is still there, or else the one numbered before it. So the prompt calls it an earlier version and no more.
- **A finding has a kind from a fixed list,** `findingKindSchema`, and may name a step by its number and an ingredient. A step number that the recipe does not have is dropped and the finding kept.
- **The same member's second request while the AI works waits for the first answer.** A second member's is a check of its own, because it is their allowance.
- **The screens say beside every check that it is a suggestion from an AI and not advice,** also when nothing was found.

## Not tried yet

The request has been tested against a stand-in only, never the live API. How good the findings are is not known.
