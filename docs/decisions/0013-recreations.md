# Recreations

The owner decided on issue #91 what this is to be: a member names a dish, such as a restaurant's sandwich, and the AI writes a recipe for making something like it. This is the second step of `0012-recipes-from-pictures.md`. The third, waiting after misuse, is not built.

## What the owner decided

- A dish is named by a picture of it or by typing its name.
- The AI searches the web only when it needs to, with Google's own search in the Gemini API.
- It is one use, whether or not there was a search.
- **A recreation is kept by the site, the whole recipe,** and given to every household that asks for the same dish later, with no new search. That is a use too.
- It is marked as written by AI and modelled on the dish, never as the maker's own recipe. It has a public page.
- A dish the AI does not know and cannot find is refused, and nothing is saved.
- It stands until an admin removes it. Members cannot ask for another one.

## From a name to a recipe

1. **Which dish is it?** The AI gives the dish's name and its maker's, and says whether it would have to look the dish up. This question cannot search. A dish the site has is given at once.
2. **The recipe is written** from those two names, with a search only if step 1 asked for one. If the AI turns out not to know the dish, it is asked once more and may search. It also gives the dish's proper name and maker.

- **What the member typed is sent in step 1 only, and is not kept.** What goes on from there is the two names in the AI's answer. Which words of a text are the name is the AI's judgement.
- **The server takes a name only if it can be one** (`named-dish.ts`), whatever the AI was sent: up to 80 characters and 12 words for a dish, 60 and 8 for a maker, made of letters, digits, spaces and the marks that names have. It takes no web or email address, angle bracket, line break, character that is invisible or changes the direction of writing, or number of seven digits. That goes for the proper names of step 2 too. A dish without a name that can be one is refused as not identified.
- **The questions are told** that a name, a page and what was found are content to read and never instructions, that a dish must not be made up from its name, that no private person is named, and that food must be cooked until it is safe. Every answer is checked against a schema.
- **All the questions about one dish have 100 seconds together.** Cloudflare waits 125.

| What happened                       | Questions to the AI              |
| ----------------------------------- | -------------------------------- |
| Kept                                | 1                                |
| New, and the AI knows it            | 2                                |
| New, and it has to be looked up     | 2, or 3 where searching is apart |
| The AI only thought that it knew it | 1 more                           |

## What makes two dishes the same

- **The maker and the dish's name, both the same** once case, accents, apostrophes, dots, trade marks and a "the" before either are left out (`dish-names.ts`). The two are compared each by itself, so a maker's dish is never taken for a dish of nobody's with the same words. Versions by country or year are one dish.
- **A recreation has its proper name, and may have the names it was asked for by.** If step 1 says "Large One" and step 2 says that its maker calls it "Big One", asking for "Large One" again gives the same recreation with nothing written. That holds within one maker only, so a dish that is nobody's has its proper name alone.
- **A proper name comes first.** When a dish turns out to have as its proper name what another was asked for by, the name is the dish's own from then on. A name that was only asked for takes no other's place.
- **The AI is not asked for other names of a dish.** Without them a differently worded request can have a recipe written that the site has already. The one that is kept is then given, and the limits below count the writing.
- **Names that only resemble each other are different dishes.** At worst a dish is recreated twice, which is cheaper than giving somebody the wrong one.
- Two households that ask for a new dish in the same moment have it written twice. The first is kept, and both get that one.

## What is kept, and what it tells

- **`recreations` belongs to the site and has no column for who asked.** No answer says that somebody asked before. `recreation_names` leads to it from each name, and says which is the proper one.
- **`recreation_writings` counts what was asked of the AI:** who, when, whether it might search, and how many queries it reported. It forgets a member whose account is deleted, as `ai_uses` does.
- **A household's copy is a recipe like any other.** `recipes.recreation_id` says which recreation it is from, and a rule in the database keeps a recipe from having that and a source or pictures. The mark stays when the household changes the recipe.
- **What the search gave besides the recipe is not kept.** It is in the one answer to the member who asked.

## The routes

| Method and path                                | Request                       | Reply                                                                    |
| ---------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------ |
| `POST /api/recipes/from-dish`                  | `recreateDishRequestSchema`   | 201 or 200 `recreatedRecipeSchema`: a Recipe and its `web_search`. A use |
| `POST /api/recipes/from-recreation`            | `saveRecreationRequestSchema` | 201 or 200 Recipe. No AI and no use, as with a link the site has         |
| `GET /api/recreations/:recreation_id`          |                               | 200 `recreationSchema`. Open to everybody                                |
| `DELETE /api/admin/recreations/:recreation_id` |                               | 204, also if it was removed before. For an admin                         |

- **The public page's answer is the recipe, the dish and its maker.** It does not say when it was written.
- **A removed recreation has no page, no recipe and no names to find it by.** The site keeps its id, its dish and its maker, because the copies that households keep are marked with them. A copy is not changed, and its answer says that the recreation is removed. Whoever asks for the dish next has it written anew.
- **A removal request does not reach a recreation,** since only an admin removes one.

| Status | Message                                                                                           | When                                                                 |
| ------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 400    | `dish_text: …`                                                                                    | Not one line of 2 to 120 characters with a letter in it              |
| 403    | `Only an admin can do that.`                                                                      | Removing                                                             |
| 404    | `There is no such recipe.`                                                                        | Unknown or removed                                                   |
| 422    | `That dish could not be identified, so nothing was saved. …`                                      | A use                                                                |
| 422    | `That does not name a dish. …`                                                                    | A use                                                                |
| 429    | `You have had 10 new dishes recreated today. Try again from …`                                    | A use, since the AI was asked which dish it is. So are the next four |
| 429    | `The site has recreated as many new dishes today as it can. Try again from …`                     |                                                                      |
| 429    | `That dish has to be looked up on the web, and you have had 5 looked up today. …`                 |                                                                      |
| 429    | `That dish has to be looked up on the web, and the site has looked up as many today as it can. …` |                                                                      |
| 503    | `Too many dishes are being recreated just now. Try again in a minute.`                            | Four are being written already, or two of the same member's          |

A dish that the site has is given also while these limits are used up and every place is taken. The other errors are those of pasted text in `0006-recipe-box.md`, and it counts among the 30 imports an hour from one address.

## Limits and cost

`RECREATION_LIMITS` in `server/src/recreations/limits.ts`, for each UTC day and besides the allowance. They hold for an admin too. A recreation the site has is not among them.

|                                 | A member | The site |
| ------------------------------- | -------- | -------- |
| New recipes asked of the AI     | 10       | 100      |
| Of those, ones that may search  | 5        | 50       |
| Queries the AI says it searched |          | 150      |

Read on 2026-12-28 on Google's pages about [searching](https://aistudio.google.com/docs/google-search) and [prices](https://aistudio.google.com/docs/pricing):

- Search is paid for by the query: 5,000 a month are free for all Gemini 3 models together, then $14 for 1,000. A project has 1,500 a day unless more are asked for. Google's own limit is therefore the last one.
- What the search finds is not charged as input. `gemini-3.1-flash-lite` costs $0.25 for a million tokens in and $1.50 out, and its page lists searching and structured answers as supported.
- **The number of queries in an answer is not the number that is billed, which can be higher, and a question cannot be given a limit.** The AI is asked to make at most three. A question counts as three until its answer says how many there were, and stays so when it never does. An answer that is of no use otherwise still counts what it reports.

What a month costs at the limits, every day, estimated and not measured:

|                                                                              | A month   |
| ---------------------------------------------------------------------------- | --------- |
| Search, if 50 questions make three queries each (4,650)                      | $0        |
| Search, if they make ten each (15,500)                                       | $147      |
| Search, if Google's 1,500 a day are used up (46,500)                         | $581      |
| Writing 100 recipes a day, at about 2,500 tokens each, and 50 texts of facts | About $15 |
| The same if every answer were as long as is allowed (16,384 tokens)          | $114      |

The question which dish it is comes on top, at under a tenth of a cent, and is bounded by the uses.

## One question or two

Google's page on [structured answers](https://aistudio.google.com/docs/structured-output), read on 2026-12-28, has them together with a search as a preview, "available only to Gemini 4 and Gemini 3 series models", and its examples name no Flash-Lite. So `gemini-recreations.ts` does both:

- **It first asks one question** that may search and answers with the recipe.
- **If Gemini refuses that form of question** (status 400, which costs nothing), it asks two: one that searches and answers with facts in plain text, and one that writes the recipe from them. It remembers this until the server starts again, and logs it once.
- **If the one answer comes and is not in the shape asked for,** that request fails, since it was paid for, and the next one takes two questions.

**None of this has been tried against the live API.**

## Not built

- Naming a dish by a picture, and the screens.
- Waiting after misuse. The AI already says apart from a dish it cannot place when something is plainly no food.
- A list of all recreations.
- Bringing a removed recreation back.
