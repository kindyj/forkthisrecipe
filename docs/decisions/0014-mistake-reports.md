# Reporting a mistake in an imported recipe

A member can report that the site read a source wrong: it missed an ingredient, or gave a wrong amount. Issue #11. The words are in `GLOSSARY.md`, the recipe model in `0006-recipe-box.md` and the screens in `0007-recipe-screens.md`. The code is in `mistake-reports/` on both sides, and `rereadSource` in `server/src/sources/rereading.ts`.

## Decided by the owner

From the product grilling of 2026-12-24, as issue #11 records it:

> When a member reports a mistake in a source's extraction (a missed ingredient, a wrong amount): their own copy is fixed at once, the model re-reads the source to confirm, and the shared source changes only if the model agrees or a second member independently reports the same mistake. No human review.

On whose allowance the new reading is counted against, a comment on issue #11, 2026-12-25:

> Decision (Josh, 2026-12-25), in his words: "if the ai finds a mistake, the site, if no mistake is found, the members". So: when the re-read confirms the reported mistake, the question is counted against the site's daily total only and the reporter's allowance is untouched; when it finds no mistake, it is counted against the reporter's allowance as one use. A reporter with no uses left can therefore not file a report that needs a re-read.

## The route

`POST /api/recipes/:recipe_id/mistake-reports`, signed in, takes `reportMistakeRequestSchema` and answers 201 or 200 with `reportMistakeReplySchema`: the `outcome`, a `message` to show as it is, and the Recipe. It can take as long as an import.

| `outcome`       | What happened                                                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `confirmed`     | The new reading bore the report out, or a second member had reported the same. The source is corrected                                                                                           |
| `not_confirmed` | The original was read again and did not bear the report out. Only the household's own recipe has changed                                                                                         |
| `not_read`      | The original could not be read again, or it bore the report out and the source could not take the correction by then. Only the household's own recipe has changed. Sent again, it is tried again |

| Status | When                                                                                                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | A field is wrong, or the right amount is the one the source gives                                                                                                                                            |
| 404    | The recipe is not in the household's box                                                                                                                                                                     |
| 409    | The recipe came from no link; the source lists the "missed" ingredient or no longer gives the "wrong" amount; the id is another report's; a recipe is full; or the member left the household during the wait |
| 410    | The source was taken off the site                                                                                                                                                                            |
| 429    | No uses left, when a reading is needed: nothing is changed, the own copy neither. Also over 30 reports an hour from one address                                                                              |

## How it was built, and open to change

- **Two kinds of mistake, the two the owner named.** Anything else is changed with "Fork it", in the household's own recipe only.
- **The own copy is put right by a new version,** made from the current one, in the same transaction that takes the use, before the AI is asked. If the copy has it right already, no version is made.
- **The AI is not told what was reported.** It reads the original as at an import, and the server compares. So its answer is its own, and nothing a member typed is sent to it.
- **Only a recipe from a link can be reported.** One that was typed or pasted, read from pictures (`0012-recipes-from-pictures.md`) or recreated (`0013-recreations.md`) has no source to read again: the screens do not offer it, and the route answers 409.
- **A web page is read again only at the source's own address.** If that leads elsewhere by now, the outcome is `not_read`.
- **A reading bears a report out** when it gives the ingredient with the reported amount, and, for a wrong amount, no longer the old one. A missed ingredient reported without an amount needs only to be there. Letter case, spacing and how a fraction is typed do not count. If the reading has no ingredient of exactly that name, one counts whose name has all the words of the other, such as "unsalted butter" for "butter", unless the source lists it already as another ingredient.
- **Only the reported line of the source changes,** and in the words of the new reading, whatever else that reading says differently. When a second report confirms it, it is the ingredient and amount as the member typed them.
- **The source's limits and the report's fit are checked again when the correction is written,** in the same transaction, against the source as it is then. If it cannot take the line, or was taken off the site meanwhile, it stays as it is and the report is `not_read`, with a message that says so. That one of the three outcomes leaves the report open: sent again, it is checked against the source first, and refused in words or read. The use still goes by what the reading found, so it is the site's.
- **A post whose video could not be watched** has not been read again, so the report is `not_read`. Its words were paid for, so it is the reporter's use.
- **"The same mistake"** is the same kind, ingredient, wrong amount and right amount, compared as above but with no allowance for a longer name.
- **"A second member independently"** is somebody else, in another household, whose account is still there. Members of one household share the copy, so their reports are one. Such a second report needs no reading and is nobody's use.
- **A household has one report for each mistake in a recipe.** Sent again, it gives the outcome it has, and asks the AI again only after `not_read`.
- **Once a mistake is put right, no earlier report of it counts again,** so that the same mistake made anew needs new reports.
- **Copies that other households saved do not change.** Later imports get the corrected source.

## How it is counted

- The use is taken as the reporter's before the AI is asked, so that requests sent together cannot pass the limit. When the reading bears the report out, `ai_uses.is_site_only` is set, and the use is left out of the member's count and stays in the site's.
- **Any other answer is the reporter's use,** also that the original holds no recipe any more. A question that failed follows the rule for every question in `0006-recipe-box.md`: given back if the AI did no work, and otherwise counted for the member.
- An admin's uses are in neither count, as before.

- **A confirmed report is neither free nor given back.** `ai_uses.is_free` and `is_given_back` (`0013-recreations.md`) take a use out of the site's day as well, and the decision keeps this one in it.

## Whose the rows are

- **A report is the household's,** in `mistake_reports`, with the key `(household_id, id)`. It goes with its recipe, and so with the household. It holds what was reported, as it is compared, the outcome, when and by whom.
- **Deleting an account** leaves the report with the household and takes the member's id off it. From then on it does not count as a member's report.
- **The corrected line is the source's,** which is the site's. It says nothing of who reported it, and it stays when the report, the account or the household is deleted.
- **Two queries look across households,** both in `reports.ts`: whether a second member reported the same, and closing all reports of a mistake that was put right. Neither tells a household anything about another, except that the source changed.

## Not tried yet

Tested against a stand-in for the AI only. How often a real second reading names an ingredient and its amount alike, and so how often a true report is confirmed, is not known.
