# The recipe box

How recipes, versions, cookings, sources and the AI allowance work on the server, as built on 2026-12-24. The screens are in `0007-recipe-screens.md`. The words are in `GLOSSARY.md`, and every request and reply below is a zod schema in `shared/src/`, imported from `@forkthisrecipe/shared`.

## The model

- **A household shares one recipe box.** Every member sees and changes all of it.
- **A source is one video or web page, once for the whole site.** The first import of a link has the AI read it. Every later import of the same link, by anybody, reuses that reading with no AI and no use. A source always has the original's address and title, and its creator's name and address where known. Its text is in plain words of our own, never the creator's.
- **A recipe is a line of versions,** numbered 1, 2, 3 and so on. Exactly one is current, which the screens may call "our version". Nothing deletes a version except deleting the recipe, and any version can be made current again. A version never changes: a change is a new version.
- **A version may have a check:** the problems the AI last found in it, asked for by a member. See `0008-checking-a-version.md`.
- **A cooking is one time a version was cooked:** when, a verdict, an optional change note (what was different this time) and an optional next-time note (what to try next).
- **A change note becomes a version.** The AI rewrites the version that was cooked, which need not be the current one. The new version becomes current. The cooking is saved first, so nothing that goes wrong with the AI loses it, and the reply says what happened.
- **A next-time note is open until a member marks it done or dismisses it.** It never changes a version.
- **A recreation is a recipe the AI wrote for a dish somebody named,** once for the whole site. See `0013-recreations.md`.
- **A public page shows a source or a recreation only,** never a household's versions, cookings, typed recipes or recipes read from pictures. The website already serves its page for `/r/<source_id>`, which is where the screen belongs.
- **Anybody can have a source removed.** It is hidden at once and nobody can import it again until an admin restores it. Households that saved it keep their copies and the credit.
- **A source can be corrected** after a member reports that it was read wrong. The route, and how its use is counted, are in `0014-mistake-reports.md`.

## Rules for every route

- Paths start with `/api`. Bodies and replies are JSON. A 204 has no body. Every answer carries `Cache-Control: no-store`.
- "Signed in" means the header `Authorization: Bearer <token>`. Without a valid one: 401 `Sign in to continue.`
- **An error is `{ "error": "<sentence>" }`** (`errorReplySchema`), and the sentence can be shown as it is. A 400 for a wrong field starts with its path, such as `content.steps: Too small: …`, so check a form with the shared schema before sending it.
- 413 `That is too long to save.` answers a body over 100 kB, except where pictures are sent (`0012-recipes-from-pictures.md`), which is lower than all the limits of a recipe's fields together.
- 500 `Something went wrong. Try again.` is a fault of the server's.
- **The device makes the ids of recipes, versions and cookings,** as a random UUID, once for each thing and not for each attempt. Sending the same request again after a lost answer is safe: it adds nothing and answers 200 with what is there, in place of 201. That holds while the first request is still waiting for the AI: it is asked once. The first version of a recipe gets its id from the server.
- **Take the id from the reply.** Importing a link the household has already gives the recipe it has, under that recipe's own id.
- Anything of another household's is a 404, as if it did not exist. So is an id that is not a UUID.
- **Lists come in pages of 50.** Send `next_cursor` back as `?cursor=` (URL-encoded) for the next page. It is null on the last page. A cursor the list did not give: 400 `cursor: …`.
- Optional text and numbers of a recipe can be left out of a request, and are always there in a reply, as null. An ingredient's `quantity_text` is `""` when no amount was given.
- `*_member_id` is null once that member's account is deleted, and may name somebody who has left the household. `GET /api/household` has the members.
- Lengths are in the shared schemas.

## Recipes

A reply called **Recipe** is `recipeSchema`: the recipe's place in the box, its `source` credit or null, its `recreation` or null, `where_from` or null, `current_version` with its content and check, the newest 50 `versions` without content, and the newest 50 `open_next_time_notes`.

| Method and path                                           | Request                       | Reply                                                           |
| --------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------- |
| `GET /api/recipes`                                        | `?cursor=`                    | 200 `recipeListSchema`, the newest added first                  |
| `POST /api/recipes`                                       | `addRecipeRequestSchema`      | 201 or 200 Recipe. A typed recipe, no AI                        |
| `POST /api/recipes/import`                                | `importRecipeRequestSchema`   | 201 or 200 Recipe. One use, if the site has no such source      |
| `POST /api/recipes/from-pictures`                         | `readPicturesRequestSchema`   | 201 or 200 Recipe. One use. See `0012-recipes-from-pictures.md` |
| `POST /api/recipes/from-text`                             | `pasteRecipeRequestSchema`    | 201 or 200 Recipe. One use                                      |
| `POST /api/recipes/from-dish`                             | `recreateDishRequestSchema`   | 201 or 200 Recipe. One use. See `0013-recreations.md`           |
| `POST /api/recipes/from-recreation`                       | `saveRecreationRequestSchema` | 201 or 200 Recipe. No use. See `0013-recreations.md`            |
| `GET /api/recipes/:recipe_id`                             |                               | 200 Recipe                                                      |
| `DELETE /api/recipes/:recipe_id`                          |                               | 204. Its versions and cookings go with it                       |
| `GET /api/recipes/:recipe_id/versions`                    | `?cursor=`                    | 200 `versionListSchema`, the newest first                       |
| `GET /api/recipes/:recipe_id/versions/:version_id`        |                               | 200 `versionSchema`, with its content and check                 |
| `POST /api/recipes/:recipe_id/versions/:version_id/check` | No body                       | 200 `versionSchema`, with the new check. One use                |
| `POST /api/recipes/:recipe_id/versions`                   | `addVersionRequestSchema`     | 201 or 200 Recipe. The new version is current                   |
| `PUT /api/recipes/:recipe_id/current-version`             | `currentVersionRequestSchema` | 200 Recipe                                                      |

- `versions_next_cursor` in a Recipe is the cursor for `GET …/versions`.
- `made_by` is `import` for what the AI read from a link, pasted text or pictures, or wrote as a recreation, `member` for what was written by hand, and `ai` for a rewrite after a cooking.
- `made_from_version_id` in `addVersionRequestSchema` is the version of this recipe that the new one was written from. It is optional. A version added by hand, which is what "Fork it" does, sends the version that was ours as the screen opened. An older app leaves it out, and then none is recorded.
- `check` is null until the version is checked. It is the latest one: `summary`, `findings` and `checked_at_ms`. An empty `findings` means that the AI found nothing. The lists of versions do not have it.
- `last_cooking` is the one with the latest `cooked_at_ms`, not the last one logged.
- `source.title` is the YouTube video's or page's own title. Where the original gave none, as with every Facebook reel and Instagram post, it is the title the AI gave the recipe when the source was read. The screens leave it out of the credit of those. The recipe's title is `current_version.content.title`, repeated as `title`.
- A video can take the AI a minute, so an import can take that long to answer. A Facebook reel or Instagram post whose video is watched can take 105 seconds at most: 10 for the page, 30 for its words, 60 for everything about the video together (asking its host, passing it on, Google's preparation and the answer) and 5 to delete the copy. Cloudflare waits [125 seconds](https://developers.cloudflare.com/fundamentals/reference/connection-limits/) for the server, so 20 are to spare. Each limit covers the answer's body too: `readBoundedBody` listens to the signal itself, because on Node 22 a body can go on after the signal that `fetch` was given. Pasted text, a page, a rewrite and a check can take 40 seconds.

| Status | Message                                                                                                                            | When                                                                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `That is not a link. Paste the whole address, starting with https://.`                                                             | Import: not `https:`, or with a password or port                                                                                            |
| 400    | `Links from TikTok do not work yet.`                                                                                               | Import                                                                                                                                      |
| 400    | `That YouTube link does not lead to one video. Paste the link of the video.`                                                       | Import: a channel, a playlist, YouTube Music                                                                                                |
| 400    | `That Facebook link does not lead to one reel or video. Paste the link of the reel.`                                               | Import: a profile, a post, a group. Also when a link leads to one                                                                           |
| 400    | `That Instagram link does not lead to one post or reel. Paste the link of the post.`                                               | Import: a profile, a story, a tag. Also when a link leads to one                                                                            |
| 404    | `That recipe is not in your recipe box.`                                                                                           | Any `:recipe_id`                                                                                                                            |
| 404    | `That version is not in your recipe box.`                                                                                          | Any `:version_id`, a `version_id` in a request, and a `made_from_version_id` that is not a version of the same recipe                       |
| 409    | `That id belongs to a version of another recipe.`                                                                                  | Adding a version                                                                                                                            |
| 409    | `You left the household before this was saved. Try again.`                                                                         | The member moved during the wait for a page or the AI                                                                                       |
| 410    | `This recipe was taken off the site on request, so it cannot be added.`                                                            | Import of a hidden source the household does not have                                                                                       |
| 422    | `No recipe was found there. You can type it in instead.`                                                                           | Import and pasted text. It is counted as a use                                                                                              |
| 422    | `No recipe was found in the words of that Instagram post, and it has no video to watch. You can type the recipe in instead.`       | Import of a photo post, or of an Instagram reel whose page did not name its video. A use. Below, `…` is `Facebook reel` or `Instagram post` |
| 422    | `No recipe was found in the words of that …, and its video could not be fetched. You can type the recipe in instead.`              | Import of a reel, also when a Facebook page did not name its video. A use                                                                   |
| 422    | `No recipe was found in the words of that …, and its video is too long to watch. You can type the recipe in instead.`              | Import of a reel over 5 minutes or 100 MB. A use                                                                                            |
| 422    | `That Facebook reel has no caption, and …` or `That Instagram post has no caption, and …`, ending as above                         | The same without a caption. Not counted                                                                                                     |
| 422    | `That page could not be read. Check the link, or paste the recipe as text instead.`                                                | Import of a web page. Not counted                                                                                                           |
| 422    | `That Facebook reel could not be read. It may be private or need a sign-in. Check the link, or paste the recipe as text instead.`  | Import of a reel, whatever the reason. Not counted                                                                                          |
| 422    | `That Instagram post could not be read. It may be private or need a sign-in. Check the link, or paste the recipe as text instead.` | Import of a post, whatever the reason. Not counted                                                                                          |
| 429    | `Too many attempts. Wait a while and try again.`                                                                                   | Over 30 imports, pastes and requests with pictures an hour from one address                                                                 |
| 429    | `Too many attempts. Wait a while and try again.`                                                                                   | Over 30 checks an hour from one address                                                                                                     |
| 429    | See [AI allowance](#ai-allowance)                                                                                                  | Import, pasted text and a check                                                                                                             |
| 503    | `Reading recipes with AI is not set up yet. You can type the recipe in instead.`                                                   | Import and pasted text, with no key on the server                                                                                           |
| 503    | `The AI could not read that just now. Try again later, or type the recipe in.`                                                     | Import and pasted text                                                                                                                      |
| 503    | `Too many videos are being read just now. Try again in a minute.`                                                                  | Import of a post with a video while four others are read. Not counted                                                                       |
| 503    | `The version was not checked, because AI is not set up yet.`                                                                       | A check, with no key on the server                                                                                                          |
| 503    | `The AI could not check this version just now. Try again later.`                                                                   | A check                                                                                                                                     |

Both kinds of 429, and the 503s about too many videos and too many pictures, carry a `Retry-After` header in seconds.

The errors about pictures are in `0012-recipes-from-pictures.md`. The others in this table that name pasted text are the same for pictures, except the 422.

### Links

- **YouTube:** `youtube.com/watch?v=`, `youtube.com/shorts/`, `m.youtube.com` and `youtu.be/` all lead to the source `https://www.youtube.com/watch?v=<id>`.
- **Facebook:** `facebook.com/reel/<id>`, `/reels/<id>`, `/watch/?v=<id>`, `/video.php?v=<id>` and `/<creator>/videos/…/<id>`, on any `facebook.com` or `fb.com` host, are the source `https://www.facebook.com/reel/<id>`, of kind `web`. The short links `facebook.com/share/r/`, `facebook.com/share/v/` and `fb.watch/` are followed to it, and only within Facebook. One that does not lead to that address is a reel that could not be read. Any other Facebook link is refused.
- **Instagram:** `instagram.com/p/<code>`, `/reel/<code>`, `/reels/<code>` and `/tv/<code>`, each also after `/<creator>`, on any `instagram.com` or `instagr.am` host, are the source `https://www.instagram.com/p/<code>`, of kind `web`. Instagram answers for a reel under `/p/` too. The share links `/share/<code>`, `/share/p/<code>` and `/share/reel/<code>` are followed to it, and only within Instagram. One that does not lead to that address is a post that could not be read. Any other Instagram link is refused, such as `/stories/…`, `/explore/…` and `/reels/audio/…`: Instagram's own words in a path are neither a creator nor a code. No real share link was at hand on 2026-12-25, so following one is proven only with a stand-in.
- **Web:** two links are the same source when they match after the fragment, `utm_*`, `fbclid` and `gclid` are dropped, the host is lower-cased and slashes at the end of the path are removed: `https://example.com/pancakes`, not `…/pancakes/`.
- **A web link is followed before the AI is asked,** and the source is kept under the address it leads to, in the same form. Two links that lead to one page share its source. A link that leads to a YouTube video is that video's, and one that leads to TikTok gets its 400.
- **A hidden page stays hidden with any query and with or without a slash at its end,** both for the link that was sent and for the address it leads to: 410. Only at the top of a site, as in `https://example.com/?p=123`, does the query tell pages apart. A household gets its own recipe instead of the 410 if it saved the refused address itself. Below the top of a site it also does if it saved another address of the page that is itself hidden, and every parameter of one address's query is in the other's with the same value: `/pancakes` answers for `/pancakes?a=1`, but `?id=1` does not for `?id=2`. The parameters may be in any order, but the values of a repeated one must be the same and in the same order. Where several saved copies fit, the one sharing the most parameters is given, and the newest of those that share as many. A saved address that is not hidden does not answer for another one. A source that is not hidden stays available to import.

## Cookings

| Method and path                                 | Request                      | Reply                                            |
| ----------------------------------------------- | ---------------------------- | ------------------------------------------------ |
| `GET /api/recipes/:recipe_id/cookings`          | `?cursor=`                   | 200 `cookingListSchema`, the latest cooked first |
| `POST /api/recipes/:recipe_id/cookings`         | `logCookingRequestSchema`    | 201 or 200 `logCookingReplySchema`               |
| `PATCH /api/cookings/:cooking_id`               | `editCookingRequestSchema`   | 200 `cookingSchema`                              |
| `DELETE /api/cookings/:cooking_id`              |                              | 204. A version made from it stays                |
| `PUT /api/cookings/:cooking_id/next-time-state` | `nextTimeStateRequestSchema` | 200 `cookingSchema`                              |

Logging a cooking answers `{ cooking, version_outcome, message }`. **The cooking is saved whatever the outcome.** `message` is a sentence to show, and null for the first two. After `made`, read the recipe again: its current version has changed.

| `version_outcome`   | What happened                                                                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `made`              | A version was made and is current: `cooking.new_version_id` and `new_version_number`. It records the version that was cooked as the one it was made from. One use |
| `no_change_note`    | There was no change note, so the AI was not asked                                                                                                                 |
| `no_change_found`   | The note does not say what to change, such as "everybody liked it". One use                                                                                       |
| `ai_not_set_up`     | The server has no key for the AI                                                                                                                                  |
| `out_of_allowance`  | The member or the site has no uses left. The message says when there are more                                                                                     |
| `too_many_attempts` | Over 30 change notes an hour from one network address, so the AI was not asked                                                                                    |
| `ai_failed`         | The AI did not answer, or its answer was no use                                                                                                                   |
| `already_logged`    | The same cooking was sent before and no version has come of it, or not yet. The AI is not asked again                                                             |

- **Editing a cooking never makes a version,** even when the change note is new. To record the change, add a version by hand.
- In an edit, a field left out stays as it is, and null or `""` removes a note.
- `next_time_state` is `none` without a next-time note and `open` with a new one. An edit that changes the note's words opens it again. The route for the state takes `open`, `done` or `dismissed`, so a tap can be undone.
- `cooked_at_ms` is the moment and `utc_offset_mins` is how far the cook's clock was ahead of UTC (`-new Date().getTimezoneOffset()`), so the day can be shown as it was for them.

| Status | Message                                                    | When                                                                                                                                                                 |
| ------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 404    | `That recipe is not in your recipe box.`                   | Listing                                                                                                                                                              |
| 404    | `That version is not in your recipe box.`                  | Logging: no such recipe, or the version is not one of its own                                                                                                        |
| 404    | `That cooking is not in your recipe box.`                  | Editing and deleting. Also logging, if it was deleted while the AI worked, or if it was put back with another version and the AI wrote a new one: no version is made |
| 409    | `That id belongs to a cooking of another recipe.`          | Logging                                                                                                                                                              |
| 409    | `That cooking has no note for next time.`                  | Setting the state                                                                                                                                                    |
| 409    | `You left the household before this was saved. Try again.` | Logging: the cooking is saved in the household that was left, no version                                                                                             |

## Sources, open to everybody

| Method and path               | Request                | Reply                                                                                               |
| ----------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /api/sources/:source_id` |                        | 200 `sourceSchema`. 404 `There is no such recipe.` if unknown or hidden. 429 over 300 in 15 minutes |
| `POST /api/removal-requests`  | `removalRequestSchema` | 204. 404 `No recipe on this site comes from that address.` 429 over 5 an hour                       |

- `address` is the original link or the address of the public page, `<PUBLIC_URL>/r/<source_id>`.
- `contact_email` is an address or null. An empty string is refused, so send null for a blank field.
- `source_id` comes with a Recipe's `source`. While `source.is_hidden` is true there is no public page to link to.
- `creator_url` is always an `https:` address when there is one. `creator_name`, `title` and all content were written by strangers: show them as text.

## AI allowance

A **use** is one thing the AI is asked to do: read a link the site had not read, read pasted text, read the pictures of one recipe, recreate a dish, follow a cooking's change note, or check a version. It is one paid question, except for a recreation, which can take several or none, and for a Facebook reel or Instagram post whose words hold no recipe: that takes a second, about its video, and is still one use.

| Tier    | Who                                         | Uses                                                |
| ------- | ------------------------------------------- | --------------------------------------------------- |
| `admin` | A member whose address is in `ADMIN_EMAILS` | No limit                                            |
| `beta`  | A member whose address is a beta tester's   | `BETA_USES_PER_DAY`, 20 unless set, each UTC day    |
| `free`  | Everybody else                              | `FREE_USES_PER_MONTH`, 5 unless set, each UTC month |

- **Reading a source again for a mistake report is a use too,** of the member's or of the site's only. See `0014-mistake-reports.md`.
- **The site has a limit too:** `SITE_USES_PER_DAY`, 300 unless set, for everybody but admins together, each UTC day.
- Uses are counted for each tier apart, so a new beta tester starts with none used.
- A use is taken before the AI is asked, so requests sent together cannot pass the limit. It is given back if the AI did no work: no connection was made, or the AI answered with an error status such as 429 or 500. Otherwise it may have been paid for, so it counts: also when the AI times out, loses the connection, or answers something of no use or "not a recipe".
- When the second question about a post fails, or cannot be asked, the first was paid for, so the use counts.
- Once a post's video was opened the use counts, whatever comes of it and also when there was no caption to ask about. Its row has no model and no tokens if nothing was asked.
- Each use is a row in `ai_uses`: the member (null once deleted), tier, kind, time, model, and input and output tokens, which are those of all its questions together. `is_free` marks one that took none of the member's uses, and `is_given_back` one that was given back (`0013-recreations.md`). `is_site_only` marks one that counts for the site's day and not for the member (`0014-mistake-reports.md`). Output includes the model's thinking, which is billed as output.
- 429 `You have used your 5 imports for this month. More are available from 2027-01-01 at 00:00 UTC. You can still type recipes in.` For a beta tester it says `today`.
- 429 `Everybody together has used up what the site can read with AI today. More are available from … UTC. You can still type recipes in.`

| Method and path                                     | Request                   | Reply                                                                                      |
| --------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /api/ai-allowance`                             |                           | 200 `aiAllowanceSchema`                                                                    |
| `GET /api/admin/beta-testers`                       | `?cursor=`                | 200 `betaTesterListSchema`, in order of address                                            |
| `PUT /api/admin/beta-testers`                       | `betaTesterRequestSchema` | 204, also if the address was there                                                         |
| `DELETE /api/admin/beta-testers`                    | `betaTesterRequestSchema` | 204, also if the address was not there                                                     |
| `GET /api/admin/recreations`                        | `?cursor=`                | 200 `recreationListSchema`. See `0013-recreations.md`                                      |
| `DELETE /api/admin/recreations/:recreation_id`      |                           | 204. See `0013-recreations.md`                                                             |
| `GET /api/admin/hidden-sources`                     | `?cursor=`                | 200 `hiddenSourceListSchema`, the one asked about last first                               |
| `POST /api/admin/hidden-sources/:source_id/restore` |                           | 204. 404 `There is no such hidden page.` if unknown or not hidden, so also the second time |

- `uses_allowed`, `uses_left` and `renews_at_ms` are null for an admin. When the site's limit is what stands in the way, `uses_left` is 0 and `renews_at_ms` is the next UTC day.
- **Restoring a source undoes its hiding and nothing else** (issue #17). Its public page can be read and its link imported again, and the copies households kept lead to the page again. Its removal requests stay as they are, and a new one hides it again. Another hidden address of the same page stays hidden.
- An admin sees the newest 5 removal requests of each hidden source, and how many there are. The list does not give the address somebody left with a request.
- The admin routes answer anybody else 403 `Only an admin can do that.` before looking at the address. Show the admin screen when `tier` is `admin`.
- The address is in the JSON body of both, the `DELETE` too, and never in the URL. Somebody can be made a beta tester before they sign up.
- Deleting an account also takes its address off the beta testers.

## What the server asks outside itself

- **The AI is Google's Gemini, over plain HTTPS with no SDK** (`server/src/ports/gemini-recipe-ai.ts`). A YouTube video is sent by its address and nothing of it is stored. A Facebook or Instagram video is sent as a file, as below. **Neither this request nor the older `responseMimeType` with `responseSchema` has been tried against the live API yet.** The body is made in one function, `geminiBody`, so that the form is easy to switch.
- **A web page is read by the server itself** (`https-page-reader.ts`) and reduced to its recipe data or its text before the AI sees it. It connects only to public addresses, checked as it connects.
- **A reel is read by the same page reader, with its limits and under its own name as `User-Agent`** (`facebook-page.ts`). The AI gets the caption first. The caption and the creator's name are in the page's `og:title`, whose shape is Facebook's to change: on 2026-12-25, 13 of 16 videos tried had their whole caption there, the longest 1,453 characters. The other three answered with a page that had no caption. Longer captions are untried. The creator's name is what ends the title. Where a name given as `"video_owner"` in the page's script data ends it, that is the one used, because a name can hold a `|` itself. All 13 of those pages had that data, between 370 and 460 kB into a page of 590 to 880 kB. Facebook sends a shorter page without it to a request with no `Accept` header, such as curl with only a `User-Agent`; the reader sends one. Without that data the name is what follows the last `|`. A reel without a caption, which was not seen, is credited only to a name that data gives. A reel has no title of its own, so its source has the recipe's.
- **A Facebook page names the reel's video too** (`facebook-video.ts`). Seen on 2026-12-25 with the reader's own headers on 32 public reels and videos, of which 29 answered with their page and 3 with one that says nothing of a reel:
  - `og:url` was `https://www.facebook.com/<creator>/videos/<words>/<id>/` on all 29, with the id of the address asked for. When the reader ends at `/<creator>/videos/<id>/` instead, it is `/reel/<id>/`, which names no creator. A page that names no reel there, or another one, is a reel that could not be read, so one is never kept under another's address.
  - The page carries up to five other videos to watch next. Each has its own `id` in the JSON for the page's scripts, so only objects with the reel's id are looked at. One has `browser_native_sd_url` and `browser_native_hd_url`, others have `playable_duration_in_ms`. All ended within the first 580 kB of a page of at most 890 kB, and the reader reads 1 MB.
  - **The smaller file, `browser_native_sd_url`, is the one watched.** All 29 had it, and 27 had the larger one, 2 to 7 times the size where both were fetched. It is a whole MP4 with its sound in it, about 360 by 640. One of the 29 had no sound, which Facebook had muted. The larger file is taken only when there is no smaller one, which was not seen.
  - The length on the page was within half a second of the file's own on all 29. Lengths were 10 to 124 seconds, but for one of 4 minutes and one of 10. The files were 0.4 to 16 MB, at up to 0.11 MB a second, so 5 minutes fit well within the 100 MB.
  - **The captions track the page can name, `captions_url`, is not read.** It is an SRT file of what is said, made by a machine. 11 of the 29 had one, and 2 of those held only a few words. It leaves out amounts that are only shown in writing, so the AI could find a recipe in it and stop before the video that has them. A question about it would also add up to 30 seconds to the 105, which passes Cloudflare's 125.
- **An Instagram post is read by the same page reader** (`instagram-page.ts`), with no sign-in and no cookie. The AI gets the caption first. Seen on 2026-12-25 with the reader's own headers (`User-Agent: forkthisrecipe`, `Accept: text/html, text/plain;q=0.9`), on 16 videos and 3 other posts by 7 creators:
  - Every page answered 200, with 740 to 870 kB. A code that does not exist answers 200 too, with a page that says nothing of a post.
  - `og:title` is `<name> on Instagram: "<caption>"`, with the whole caption, the longest 2,184 characters. `og:description` is `<counts> - <handle> on <date>: "<caption>". `. `og:url` is `https://www.instagram.com/<handle>/reel/<code>/`, or `/p/` for photos.
  - The page's JSON for its scripts holds the post under its code, with the name again as `user.full_name`. That tells the name from a caption or a name which holds ` on Instagram: "` itself. Without it, the description does. A post without a caption was not seen.
  - A page whose `og:url` names no post, or another than the address it came from, is a post that could not be read, so one post is never kept under another's address.
  - The same object has `video_versions`: three entries, all of one address, which is a whole MP4 (H.264 with AAC sound). `video_dash_manifest` gives the length, and lists the picture and the sound only as files apart, so its files are not used. Photos have neither. A video inside a post of several pictures is not looked for.
- **When the words of a Facebook reel or Instagram post hold no recipe, its video is fetched and the AI watches it** (`https-video-files.ts`, `gemini-files.ts`).
  - The address comes from the page, so it is checked like any stranger's: `https:`, public machines only, three redirects at most, no cookie. Only `cdninstagram.com`, where all 16 of Instagram's videos were, and `fbcdn.net`, where all 29 of Facebook's were and which Instagram's pages also let a browser play from, are asked.
  - **At most 5 minutes and 100 MB.** 15 of the 16 Instagram videos were reels and clips of 17 to 106 seconds and 1.7 to 24 MB, at up to 0.38 MB a second. The other was 15 minutes and 270 MB. The length bounds the cost, and at 0.29 MB a second, as in the long one, 5 minutes fit in the 100 MB. A video as heavy as the heaviest fits up to 4 minutes and 20 seconds.
  - **The whole site reads four posts with a video at once** (`video-slots.ts`). The host is small and shared, and passing on a reel of 21.7 MB took 34 MB of its memory when measured on a PC, so four take about 140 MB. The place is taken before the caption is read, so nobody pays for that and is then sent away. A post whose caption turns out to hold the recipe therefore needs a place too, for as long as the caption takes. The count is in the server's memory, as there is one server.
  - It goes to Google through the [Files API](https://ai.google.dev/gemini-api/docs/files), which costs nothing, and not inside the question, where Google's pages give 20 MB in one place and 100 MB in another as the limit. It is passed on as it comes, so it is never on the server's disk or whole in its memory.
  - **The copy at Google is deleted as soon as the answer is back,** or the question has failed. If Google names the file otherwise than asked, both names are deleted. A deletion that fails is logged, except a 403 or 404 for a name that no completed upload is known to have, and Google deletes the file itself after 48 hours.
  - Google counts a video at low resolution as about 100 tokens a second, sound included, and for this model the same at its default resolution. Fewer pictures a second would save little and could miss an amount shown in writing.
  - None of this has been tried against the live API. The pages and the videos were read from Instagram and Facebook with the server's own code on 2026-12-25, from a home connection and not from the host.
- **A site that keeps its text somewhere of its own is a `PageSite`** in `page-site.ts`: its hosts, and how to read a page of it.
- **A video's title and creator come from YouTube's oEmbed.** If that fails the import still works, with the recipe's own title and the link as the credit.
- What a video, a page, a picture or a member's text says is given to the AI as content to read and never as instructions, and its answer is checked against `recipeContentSchema` before it is kept.

## Not built

- Links from TikTok.
- Playing a Facebook reel or an Instagram video on a recipe's page. The page links to it.
- Reading the captions track of a Facebook reel.
- Reading a recipe from an Instagram photo, or from a video inside a post of several pictures.
- Trying the AI again on a cooking that is saved without a version.
- Deleting a single version, or searching and sorting the box.
- Mail about a removal request, and showing an admin the address left with one. They are rows in `removal_requests`.
- Reading `ai_uses` as a cost.
- Reading a source again after its video or page has changed.
- Calories, ratings, comments, and sharing a household's own version.
