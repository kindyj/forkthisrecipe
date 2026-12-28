# Recipes from pictures

The owner decided on issue #91 what this is to be. It is built in three steps:

1. **A written recipe is read from pictures of it,** such as a cookbook page or a recipe card. This is built, and the rest of this file is about it.
2. **A dish is recreated from a picture of it or from its name.** See `0013-recreations.md`.
3. **A member who sends pictures that are plainly not food waits before sending more,** an hour the first time and longer each time after. Not built.

The AI says which of four things it sees: a written recipe, food without one, plainly no food, or something it cannot read. Food it can name is recreated for the same use, and the rest is refused. Nothing records what was seen.

## What the owner decided for this step

- Up to 4 pictures make one recipe, for one use.
- The site does not keep the pictures, only the recipe.
- The member may say where the recipe is from. It is shown as a note with no link.
- A written recipe read from pictures has no public page, out of respect for whoever wrote the book.
- The iPhone app uses `expo-image-picker`, and `expo-file-system` to delete the copies it leaves.

## No public page, by construction

- **A public page belongs to a source, and a recipe from pictures cannot have one.** `recipes.is_from_pictures` has a rule in the database: it is 0, or `source_id` is null. Nothing is written to `sources`, so there is no address to open and nothing another household could be given.
- **`where_from` can be set only on a recipe from pictures,** by another rule. It cannot be changed afterwards.
- Reading the same pictures in another household asks the AI again.

## The request

`POST /api/recipes/from-pictures` takes `readPicturesRequestSchema`: the recipe's `id`, one to four `pictures` as JPEG in Base64, in order, `where_from` or nothing, and `may_recreate_dish`, which is false unless it is sent. It answers with `recreatedRecipeSchema`, whose `web_search` is null for a written recipe. JSON needs no package to parse, and the iPhone's picker gives Base64 anyway. The price is a third more to send.

| Status | Message                                                                                        | When                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 400    | `A recipe can be read from 1 to 4 pictures.`                                                   |                                                                                            |
| 400    | `Where it is from can have 200 characters at most.`                                            |                                                                                            |
| 400    | `That request does not hold pictures as they are sent here.`                                   | Anything else the schema refuses, or more between its values than a valid request can have |
| 400    | `The pictures did not arrive.`                                                                 | The request ended early, or was not read to its end                                        |
| 400    | `The pictures took too long to arrive. Try again on a better connection.`                      | Over 60 seconds                                                                            |
| 413    | `One of those pictures is too large. Each can have 5 MB.`                                      |                                                                                            |
| 413    | `Those pictures are too large together. Send fewer, or smaller ones.`                          | Over 12 MB                                                                                 |
| 415    | `One of those is not a JPEG picture, so it cannot be read.`                                    | By its first bytes, not by a name                                                          |
| 422    | `Those pictures show food, but no written recipe. …`                                           | Without `may_recreate_dish`. A use                                                         |
| 422    | `Those pictures show food, but it could not be told which dish it is, so nothing was saved. …` | A use                                                                                      |
| 422    | `No recipe was found in those pictures. …`                                                     | Plainly not food. A use                                                                    |
| 422    | `Those pictures could not be read. Take them again from closer or in better light. …`          | A use                                                                                      |
| 503    | `Too many pictures are being read just now. Try again in a minute.`                            | Three requests are held already, or two of the same member's. With `Retry-After`           |

- **A use counts as it does for a link or pasted text:** also when no recipe is found, because the AI was asked. Refusals before that cost nothing.
- **Every refusal is written for a member,** since the app shows it as it is. That is why this route does not use `parseBody`, which answers with the schema's own words.
- **The route reads its own body** (`picture-request.ts`) and is mounted before the reader of JSON that all other routes share, whose limit is 100 kB. The member is known, the attempt is counted and a place is taken before anything of it is read.
- **A request is read into one buffer** that grows to at most what the largest valid request needs.
- **What else a request holds is bounded too, before it is parsed:** the marks that JSON puts between values are counted as they come, and more than the largest valid request can have, its note included, are refused. A new field in `readPicturesRequestSchema` needs `MAX_MARKS` in `picture-request.ts` raised.
- **12 MB in all is 16 MB as Base64,** below the 20 MB that Google's [page on pictures](https://ai.google.dev/gemini-api/docs/image-understanding) gives for a question with pictures in it. Another of its pages says 100 MB.
- **A request of 12 MB took about 65 MB of the server's memory** when measured on a PC, so the site holds three at once. What the website sends is far smaller.
- **Time:** 60 seconds for the pictures to arrive and 60 for the AI, together below the 125 that Cloudflare waits. A dish that is then recreated has until 115 seconds after the request began.
- **Nothing of a picture is written** to the disk, the database or the log. A test looks for one in all three after a recipe, a refusal and a failure.

## The question to the AI

Read on 2026-12-27: Google's pages on [pictures](https://ai.google.dev/gemini-api/docs/image-understanding), [ways to send a file](https://ai.google.dev/gemini-api/docs/file-input-methods), [media resolution](https://ai.google.dev/gemini-api/docs/media-resolution) and [prices](https://ai.google.dev/gemini-api/docs/pricing).

- **The pictures go inside the question, not through the Files API,** so there is no copy at Google to delete.
- **They are looked at in high resolution,** which is 1,120 tokens a picture whatever its size. It is the default too, and is named so that a change of the default changes nothing here.
- **Cost, estimated and not measured:** four pictures and the instructions are about 5,100 tokens in, at $0.25 a million, and a recipe is 1,500 to 2,500 tokens out with the model's thinking, at $1.50 a million. That is 0.35 to 0.5 cents.
- **None of this has been tried against the live API.**

## The device

- **`client/src/pictures/` is the interface to the camera and the pictures,** with one implementation for the website and one for the iPhone app.
- **The website makes a picture smaller before it is sent:** at most 2,048 pixels on its longer side, as JPEG. The AI's cost does not depend on the size, so this saves only sending, and 8-point print on a page 10 inches high is still about 23 pixels tall. Whether the AI reads real small print at that size is untried. Drawing it again also turns it upright, and leaves behind what the file said besides, such as where it was taken. It takes JPEG, PNG and WebP. Safari turns an iPhone's HEIC pictures into JPEG by itself.
- **The iPhone app sends every pixel at a low JPEG quality.** `expo-image-picker` cannot make a picture smaller, and doing so would need another package, `expo-image-manipulator`. With `base64: true` it gives a JPEG also for a HEIC picture. How large those are on a real phone is not known: if four are refused as too large, that package is the answer.
- **"Take a picture" is offered in the app and where a finger is the main pointer.** On a computer it would only open the files.
- **The camera asks for permission. Choosing does not,** because the system's own chooser gives the app only what was picked. The sentences are in `client/app.json`.
- **On the iPhone the picker also writes a copy of each picture to a folder of its own in the app's cache,** for a HEIC picture from the library the original file. It has no way to turn this off. The app has the pictures as Base64 when the picker is done and never opens the files, so it deletes that whole folder then, with `expo-file-system`: before a picture is shown, and also when the picker failed at one of them after writing others, since it does not say where those are. Copies stay behind only if the app is closed while the picker is still at work, or a deletion fails. The next time pictures are picked they go too, and iOS clears the cache when it needs room. The folder's name is from the source of `expo-image-picker` 58.0.10, and a test in `tooling/` fails if a later version names another. The website writes no copy.
- **An iPhone gives all the pictures chosen or none.** The picker opens them one after another and stops at the first it cannot, without saying which. The member is told that none was added and to try one at a time. The website adds the ones it can open and says that a file could not be.
- **The recipe cannot be read while pictures are opening,** or a page would be missing without a word. The screen keeps the pictures, not the field that shows them, so this and the limit of four hold also after a look at another way to add a recipe. While the recipe is being read, the pictures and the note cannot be changed.
- **An old browser that does not say when its chooser is closed without a choice stays at "Opening…"** until the page is opened again: Chrome before 113, Firefox before 91 and Safari before 16.4 ([MDN's browser data](https://github.com/mdn/browser-compat-data), `HTMLInputElement.cancel_event`, read 2026-12-28). The usual way around it takes the window's focus coming back for a cancel, which could drop pictures that the browser hands over a moment later, so it is not used.
- **None of it has been tried on an iPhone.**

## Not built

- Changing where a recipe is from after it was added.
- Changing the order of the pictures. The AI is told that they may be out of order.
