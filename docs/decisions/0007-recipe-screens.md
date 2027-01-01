# The recipe screens

How the client shows the recipe box, as built on 2026-12-24. The routes they call are in `0006-recipe-box.md`, and how every screen looks and saves is in `0003-client-screens.md`, and how they are arranged on a wide window in `0009-desktop-layout.md`.

| Address                                             | Screen                                                                                                                       | Folder                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `/`                                                 | The recipe box for a member. A visitor sees the landing page, or on the iPhone signing in (`0011-landing-page.md`)           | `landing/`, `recipes/` |
| `/add-recipe`                                       | Paste a link, paste text, use pictures (`0012-recipes-from-pictures.md`), name a dish (`0013-recreations.md`), or type it in | `recipes/`             |
| `/recipes/<recipe_id>`                              | The recipe: open notes for next time, then our version and its check                                                         | `recipes/`             |
| `/recipes/<recipe_id>/cook`                         | "I cooked this", and what came of it                                                                                         | `cookings/`            |
| `/recipes/<recipe_id>/cookings`                     | The recipe's cookings, to read, edit and delete                                                                              | `cookings/`            |
| `/recipes/<recipe_id>/edit`                         | "Fork it": a version by hand                                                                                                 | `versions/`            |
| `/recipes/<recipe_id>/report-mistake`               | Reporting that a source was read wrong. See `0014-mistake-reports.md`                                                        | `mistake-reports/`     |
| `/recipes/<recipe_id>/versions`                     | The line of versions                                                                                                         | `versions/`            |
| `/recipes/<recipe_id>/versions/<version_id>`        | One version in full, its check, and "Make this our version"                                                                  | `versions/`            |
| `/recipes/<recipe_id>/versions/<version_id>/kroger` | Choosing products, a store, and pickup or delivery for a Kroger cart. See `0010-kroger-cart.md`                              | `kroger/`              |
| `/kroger-return`                                    | Where Kroger's answer is brought to. It finishes the trip, says how it ended, and leads back to the recipe                   | `kroger/`              |
| `/hidden-sources`                                   | For an admin: every hidden source with its removal requests, the one asked about last first, each with its restore           | `sources/`             |
| `/recreations`                                      | For an admin: every recreation on the site, the newest first, each with its removal                                          | `recreations/`         |
| `/recreations/<recreation_id>`                      | A recreation's public page, open to everybody. An admin can remove it there                                                  | `recreations/`         |
| `/r/<source_id>`                                    | A source's public page, open to everybody                                                                                    | `sources/`             |

Settings has the allowance and, for an admin, the beta testers and the ways to `/recreations` and `/hidden-sources` (`allowance/`). What a recipe says is drawn and typed in one place, `recipe-content/`, for all of these.

## Choices

- **A typed recipe is checked before it is saved.** Ingredients are typed one on each line. The number a line starts with, and a unit right after it, is the quantity; the rest is the name; words in brackets at the end are a note. A line that starts with no number is all name. The next page shows how each line was split, to be put right. A line that did not change keeps how it was split before.
- **An id belongs to what is sent.** The same words sent again keep their id, so a lost answer adds nothing twice. Changed words get a new id: under the old one the server would answer with what it kept, and the change would be lost.
- **Text that is too long is refused with words, never cut,** so that nothing pasted disappears.
- **The version logged with a cooking is the one the screen opened with,** even if another member makes another one current meanwhile.
- **"Fork it" names the version it starts from,** which is the one that was ours as the screen opened, also if another becomes ours before it is saved.
- **A cooking is logged now unless the day is changed.** Another day is taken at noon.
- **No request has a time limit in the client.** A video can take the AI over a minute. The screen says so in words and shows no percentage, because it knows none.
- **The video player is loaded only on a press.** Until then YouTube is not told which recipe a household looks at. It plays from `youtube-nocookie.com`, on the website only.
- **What a source or a recipe says is shown only as text.** The two addresses of a credit are links only when they are plain `https:` ones.
- **Sharing copies the public page's address on the website, and opens the share sheet on the iPhone.** That page shows the original recipe and not the household's version, and the button says so.
- **A visitor who presses "Save to my recipe box" is sent to sign up.** The device keeps which source it was, because the mailed link opens another tab. The recipe box takes them back to the page once they have signed in.
- **The screens call a use an "import".** One is spent by reading a link the site did not have, by pasted text, by the pictures of one recipe, by naming a dish, by a change note, and by checking a version.
- **"Check this version" is below what a version says,** on its own screen and on the recipe's, by the same `CheckSection` in `versions/`. The last check stays on the screen while a new one is made, and if that fails.
