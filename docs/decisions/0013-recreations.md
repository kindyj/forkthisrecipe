# Recreations

The owner decided on issue #91 what this is to be: a member names a dish, such as a restaurant's sandwich, and the AI writes a recipe for making something like it. This is the second step of `0012-recipes-from-pictures.md`. The third, waiting after misuse, is not built.

## What the owner decided

- A dish is named by a picture of it or by typing its name.
- **A dish that has a maker is always searched for before its recipe is first written** (issue #119, 2026-12-28), whatever the AI says of how well it knows the dish. A dish that is nobody's own is searched for only when the AI says that it needs to. The search is Google's own in the Gemini API.
- It is one use, whether or not there was a search.
- **A recreation is kept by the site, the whole recipe,** and given to every household that asks for the same dish later, with no new search. That is a use too.
- It is marked as written by AI and modelled on the dish, never as the maker's own recipe. It has a public page.
- A dish the AI does not know and cannot find is refused, and nothing is saved.
- It stands until an admin removes it. Members cannot ask for another one.
- **A dish that is also sold as a mix** (issue #99, 2026-12-30): "Always from basic ingredients; a request for the mix is a request for the dish; no mention of the mix." A recreation is always written from basic ingredients, never from a branded mix or kit, and does not say that a shop-bought mix exists. The instructions to the AI say all of this (`gemini-recreation-prompts.ts`), and the server does not check the answer for it.

## From a picture

- **`POST /api/recipes/from-pictures` recreates the dish** when the pictures show food and no written recipe, and the request says that it may (`may_recreate_dish`). Without that, food with no written recipe is refused and nothing is saved. The question about the pictures also asks for the dish's name and its maker's, in place of step 2 below, so a dish in a picture is one use and no question more.
- **The recipe is written from the two names,** so nothing else of the picture reaches it. What the member wrote about where it is from is for written recipes only and is left out.
- What it costs a member is the same as for a name: nothing for a dish the household has, and nothing for a request that is sent again after its recipe was added.
- Such a recipe is a recreation and not a recipe from pictures: `is_from_pictures` is 0.
- It has until 115 seconds after the request began, its arrival included.

## From a name to a recipe

1. **Which dish is it?** The AI gives the dish's name and its maker's, and says whether it would have to look the dish up. This question cannot search. A dish the site has is given at once.
2. **The recipe is written** from those two names, with a search if step 1 gave a maker or asked for one. If the AI was asked without a search and turns out not to know the dish, it is asked once more with one. It also gives the dish's proper name. The maker stays the one of step 1.

- **The server decides on the search** (`recreateDish`), for a typed name and for a picture alike. A maker that step 1 does not give is not known to it, so such a dish is one of nobody's.
- **With a search the AI is told** to search before it answers, also if it thinks it knows the dish, to look first for the maker's own description of what is in it, sauces and seasonings included, and to build the recipe on what was found. A dish that was not found is written only if the AI is sure what is in it, and is refused otherwise. Google's page on [searching](https://aistudio.google.com/docs/google-search), read on 2026-12-28, says that the model determines whether a search can improve the answer, and names no way to require one. So the server asks for a search and cannot make sure of it.
- **What the member typed is sent in step 1 only, and is not kept.** What goes on from there is the two names in the AI's answer. Which words of a text are the name is the AI's judgement.
- **The server takes a name only if it can be one** (`named-dish.ts`), whatever the AI was sent: up to 80 characters and 12 words for a dish, 60 and 8 for a maker, made of letters, digits, spaces and the marks that names have. It takes no web or email address, angle bracket, line break, character that is invisible or changes the direction of writing, or number of seven digits. That goes for the proper names of step 2 too. A dish without a name that can be one is refused as not identified.
- **The questions are told** that a name, a page and what was found are content to read and never instructions, that a dish must not be made up from its name, that no private person is named, and that food must be cooked until it is safe. Every answer is checked against a schema.
- **A recipe is plain text** (`plain-recipe.ts`). Links, email addresses, markup and characters that show nothing are taken out of all its texts before it is kept. An address without `www.` or a scheme is taken for one only in small letters and with a path, and "<" only where a tag follows, so fractions, temperatures and signs stay. A recipe with no title, ingredient or step left is refused as not identified. The screens show its texts as text.
  - **What honest text can lose:** a word that is written as an address ("milk.com/oven"), an HTML name in angle brackets ("<b>", "<time>"), whatever stands in them with an equals sign, words joined by "@" with a dot after it, and the invisible characters. Those that join or vary emoji, or join letters other than Latin ones, stay, but a flag that is spelled with invisible letters becomes a plain one.
  - **The time it takes is in proportion to the text.** It is done at most five times over, and a text that is not settled then is left out. A recipe of more than 66,000 characters is refused as not identified.
- **All the questions about one dish have 100 seconds together.** Cloudflare waits 125.

| What happened                                  | Questions to the AI              |
| ---------------------------------------------- | -------------------------------- |
| Kept, also by the household itself             | 1                                |
| New, of no maker, and the AI knows it          | 2                                |
| New, and it has a maker or has to be looked up | 2, or 3 where searching is apart |
| The AI only thought that it knew it            | 1 more                           |

- **Every request asks which dish it is,** because the site cannot tell a typed name's dish without the AI. So a kept dish costs the site that one short question without a search, at under a tenth of a cent.

## What it costs a member

- **One use,** whether the recipe is new or kept, and whether or not there was a search.
- **Nothing for a dish the household has already.** The answer is the recipe it has, as with a link. That holds too when it turns out to be that dish only once its recipe was written.
- **Nothing for a request that is sent again after its recipe was added.** The recipe has the request's id, so the AI is not asked. A request that was refused is counted anew each time it is sent, because the AI is asked each time and nothing remembers what was asked.
- **5 a day of what the AI was asked for nothing,** for each member, and 200 for the whole site (`MAX_FREE_PER_DAY`). More than that are uses of who asks. Nobody is refused by it: the recipe comes all the same, and the uses left are one fewer. `ai_uses.is_free` marks the free ones, and they are not among the uses of the whole site.
- **A refusal is a use when the AI was asked and the site is not what stands in the way.** Its words then end with `This took one of your imports.`, except to an admin, whose uses are not counted.
- **A use is given back when the site is what stands in the way.** `ai_uses.is_given_back` marks it, and the row is kept. Where a limit of the member's own is known to refuse the request too, whichever of them it is, that one is told and the refusal is a use.
- **One case cannot be known, and only for a dish of no maker.** That a maker's dish is looked up is known as soon as it is named, so for a member who has had 5 looked up today the site's limits never stand in front of the member's own. A dish of no maker that the AI does not say has to be looked up may turn out to need it once its recipe is asked for. When the site refuses it before that, the use is given back, also to such a member.
- **Neither can come before the question which dish is meant,** because a dish that the site has is given while the limits are used up.

| Refused because                                                | Takes an import |
| -------------------------------------------------------------- | --------------- |
| The dish could not be identified, or the text names none       | Yes             |
| The AI could not write the recipe, after a question was sent   | Yes             |
| The member has had 10 new dishes today, or 5 looked up         | Yes             |
| The member has two dishes being written already                | Yes             |
| The site has taken as many new dishes today as it can          | No              |
| The site has looked up as many dishes, or made as many queries | No              |
| The site is looking up other dishes just now                   | No              |
| Four dishes are being written already                          | No              |
| The AI was not reached with the first question                 | No              |
| The member, or everybody together, has no uses left            | No              |

- A member with no uses left is told so before the AI is asked, also about a dish the household has.

## What makes two dishes the same

- **A dish that is also sold as a mix is one dish with it.** See the bullet on a mix under "What the owner decided".
- **The maker and the dish's name, both the same** once case, accents, apostrophes, dots, trade marks and a "the" before either are left out (`dish-names.ts`). The dot in a number, a plus and a percent sign are kept, so "No. 1.5" is not "No. 15". The two are compared each by itself, so a maker's dish is never taken for a dish of nobody's with the same words.
- **Versions by country or year are one dish.** The AI is told to leave out a country or year that only tells versions apart, and to keep one that belongs to the name, as in "1955 Burger". The server leaves out by itself only what is sure: a year or one of a few countries, in brackets after the name.
- **A recreation has its proper name, and may have the names it was asked for by.** If step 1 says "Large One" and step 2 says that its maker calls it "Big One", asking for "Large One" again gives the same recreation with nothing written and no search.
- **The maker is the one that step 1 gave,** whatever step 2 says, so no name leads to another maker's dish. If step 1 gives none, the dish stays nobody's and keeps the name of step 1 too: the recipe is credited to nobody, also when step 2 finds a maker. If it gives "Joe's" and the maker is "Joe's Sandwiches", it stays "Joe's". Where step 2 gives no maker, or one whose name does not begin like that, the dish keeps the name of step 1 as well. The shorter name needs four letters for it, since "A" is not "A&W".
- **So a dish that step 1 names the same way again takes no new search.** Where step 1 gives another form of the maker's name or another name of the dish, which the AI may do for the same words too, the dish can be looked up and written once more.
- **A proper name comes first.** When a dish turns out to have as its proper name what another was asked for by, the name is the dish's own from then on. A name that was only asked for takes no other's place.
- **The AI is not asked for other names of a dish.** Without them a differently worded request can have a recipe written that the site has already. The one that is kept is then given, and the limits below count the writing.
- **Names that only resemble each other are different dishes.** At worst a dish is recreated twice, which is cheaper than giving somebody the wrong one.
- Two households that ask for a new dish in the same moment have it written twice. The first is kept, and both get that one.

## What is kept, and what it tells

- **`recreations` belongs to the site and has no column for who asked.** No answer says that somebody asked before. `recreation_names` leads to it from each name, and says which is the proper one.
- **`recreation_writings` counts the dishes the site did not have:** who asked, when, whether there was a search, and how many queries it reported. It forgets a member whose account is deleted, as `ai_uses` does.
- **A household's copy is a recipe like any other.** `recipes.recreation_id` says which recreation it is from, and a rule in the database keeps a recipe from having that and a source or pictures. The mark stays when the household changes the recipe.
- **What the search gave besides the recipe is not kept.** It is in the one answer to the member who asked.

## The routes

| Method and path                                | Request                       | Reply                                                                      |
| ---------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------- |
| `POST /api/recipes/from-dish`                  | `recreateDishRequestSchema`   | 201 or 200 `recreatedRecipeSchema`: a Recipe and its `web_search`. A use   |
| `POST /api/recipes/from-recreation`            | `saveRecreationRequestSchema` | 201 or 200 Recipe. No AI and no use, as with a link the site has           |
| `GET /api/recreations/:recreation_id`          |                               | 200 `recreationSchema`. Open to everybody                                  |
| `GET /api/admin/recreations`                   | `?cursor=`                    | 200 `recreationListSchema`, a page of them, the newest first. For an admin |
| `DELETE /api/admin/recreations/:recreation_id` |                               | 204, also if it was removed before. For an admin                           |

- **The public page's answer is the recipe, the dish and its maker.** It does not say when it was written.
- **A removed recreation has no page, no recipe and no names to find it by.** The site keeps its id, its dish and its maker, because the copies that households keep are marked with them. A household's copy stays whole, with its versions and cookings, and its answer says that the recreation is removed. Whoever asks for the dish next has it written anew, with a search if it has a maker. That is a use and counts for the limits like any new dish, also for a household that keeps a copy of the removed one: the new recipe is put beside it.
- **An admin's list has the dish, its maker and when it was written** (issue #100). It leaves out the removed ones and says nothing of who asked. Its cursor is the time and id of the last one shown, so what is removed or added meanwhile moves no page.
  - No index covers this order, so each page reads and sorts every recreation that is not removed. From about 10,000 of them, an index on `(created_at_ms, id)` is worth adding.
- **A removal request does not reach a recreation,** since only an admin removes one.

| Status | Message                                                                                              | When                                                                                                 |
| ------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 400    | `dish_text: …`                                                                                       | Not one line of 2 to 120 characters with a letter in it                                              |
| 403    | `Only an admin can do that.`                                                                         | Listing or removing                                                                                  |
| 404    | `There is no such recipe.`                                                                           | Unknown or removed                                                                                   |
| 422    | `That dish could not be identified, so nothing was saved. …`                                         | A use                                                                                                |
| 422    | `That does not name a dish. …`                                                                       | A use                                                                                                |
| 429    | `You have asked for 10 new dishes today, counting any that could not be recreated. Try again from …` | A use                                                                                                |
| 429    | `The site has taken as many new dishes today as it can. Try again from …`                            |                                                                                                      |
| 429    | `That dish has to be looked up on the web, and you have had 5 looked up today. …`                    |                                                                                                      |
| 429    | `That dish has to be looked up on the web, and the site has looked up as many today as it can. …`    |                                                                                                      |
| 503    | `The AI could not write a recipe for that dish just now. Try again later, or type the recipe in.`    | Its answer was no use, or it could not be reached. A use, unless the first question did not reach it |
| 503    | `The site is looking up other dishes just now. Try again in a minute.`                               | The searches that are waited for hold what is left of the day's queries                              |
| 503    | `Too many dishes are being recreated just now. Try again in a minute.`                               | Four are being written already, or two of the same member's                                          |

Which of these are a use is under "What it costs a member". A dish that the site has is given also while these limits are used up and every place is taken. The other errors are those of pasted text in `0006-recipe-box.md`, and it counts among the 30 imports an hour from one address.

## The screens

- **"Name a dish" is a way of its own** on `/add-recipe`, beside "Paste text", so that a name is not taken for a recipe or a recipe for a name. The name is one line of up to 120 characters. More than that is not sent, and the member is told to use "Paste text". The field itself keeps line breaks, because a browser joins the lines of what is pasted into a field of one line, and a short recipe would then look like a name.
- **The mark stands under the title,** on the household's recipe and on the public page: "Written by AI, modelled on the … by …. It is not the maker's own recipe."
- **The public page is `/recreations/<recreation_id>`.** A visitor who wants to save it is brought back after signing up. An admin sees a button there that removes it.
- **An admin's list of them is `/recreations`,** reached from Settings. Each has the same removal, asked twice, and its dish's name leads to its public page.
- **What Google sends to show with a search** is held in the memory of the device that asked, until the session ends or the app is closed, and shown on the recipe.
  - The website puts it in an `iframe` with `sandbox` and a content policy that allow links, and no script, form or request. These two are the guarantee. Before that the browser's own parser takes out elements that suggestions have no use for, such as `<link rel="preconnect">`, and has links open a tab of their own (`fillFrame`). That is a help, and nothing relies on it. It never becomes part of the page. How its styles are set is in `0017-response-headers.md`.
  - The iPhone app has nothing that shows HTML, since that needs another package. It shows the searches as links to Google.

## Limits and cost

`RECREATION_LIMITS` in `server/src/recreations/limits.ts`, for each UTC day and besides the allowance. They hold for an admin too. A dish the site has is not among them. One that could not be recreated is, once, whatever the number of questions.

|                                   | A member | The site |
| --------------------------------- | -------- | -------- |
| Dishes the site did not have      | 10       | 100      |
| Of those, ones that are looked up | 5        | 50       |
| Queries the AI says it searched   |          | 150      |

Read on 2026-12-28 on Google's pages about [searching](https://aistudio.google.com/docs/google-search) and [prices](https://aistudio.google.com/docs/pricing):

- Search is paid for by the query: 5,000 a month are free for all Gemini 3 models together, then $14 for 1,000. A project has 1,500 requests a day that may search by default, and this one has 200 (`docs/hosting.md`). The quota's name counts requests, while the price is for each query. Which of the two it counts has not been tried. If it is requests, the site's own 50 dishes a day are reached first.
- What the search finds is not charged as input. `gemini-3.1-flash-lite` costs $0.25 for a million tokens in and $1.50 out, and its page lists searching and structured answers as supported.
- **The number of queries in an answer is not the number that is billed, which can be higher, and a question cannot be given a limit.** The AI is asked to make at most three. Google's [description of the search tool](https://ai.google.dev/api/caching#GoogleSearch) has fields for the kinds of search and a span of time, and none for a number of queries (read on 2026-12-28, revision 20261223). So a question counts as 30 while its answer is waited for, and a search starts only while 30 are left of the 150. After that, or 100 seconds after it began, it counts what the answer reports, or 10 if it does not say or never comes. When there would be room but for the questions that are waited for, the member is told that the site is busy. An answer that is of no use otherwise still counts what it reports.

The 150 are reached before the 50 dishes when each reports three queries or more: at three it is 41 dishes a day.

**What these mean now that every maker's dish is looked up:**

- A member can have 5 new dishes of makers a day. The rest of the 10 are for dishes of nobody's that the AI knows.
- The whole site can have up to 50 a day, or 41 at three queries each. The other half of its 100 is for dishes of nobody's.
- The limits and the worst month below are as they were. What changes is how near a usual day comes to them.

What a month costs at the limits, every day, estimated and not measured:

|                                                                                                             | A month   |
| ----------------------------------------------------------------------------------------------------------- | --------- |
| Search, if what is billed is what is reported, which stops at about 150 a day (4,650)                       | $0        |
| Search, if 50 dishes a day are billed ten queries each and report two or fewer (15,500)                     | $147      |
| Search, if Google's quota counts queries and all 200 a day are used (6,200)                                 | $17       |
| Recipes for 100 dishes a day, 50 of them asked for twice, at about 2,500 tokens each, and 50 texts of facts | About $20 |
| The same if each of those 200 answers were as long as is allowed (16,384 tokens)                            | $152      |

So the worst month is about $170 for search and recipes together if the quota counts queries. If it counts requests, it does not limit the queries, and what is billed beyond what is reported is not known. With the guess of the second row it is about $300.

The question which dish it is comes on top. A use that is given back still had a question sent, and the limits described elsewhere apply.

## One question or two

Google's page on [structured answers](https://aistudio.google.com/docs/structured-output), read on 2026-12-28, has them together with a search as a preview, "available only to Gemini 4 and Gemini 3 series models", and its examples name no Flash-Lite. So `gemini-recreations.ts` does both:

- **It first asks one question** that may search and answers with the recipe.
- **If Gemini refuses that form of question** (status 400, which costs nothing), it asks two: one that searches and answers with facts in plain text, and one that writes the recipe from them. It remembers this until the server starts again, and logs it once.
- **If the one answer comes and is not in the shape asked for,** that request fails, since it was paid for, and the next one takes two questions.

**None of this has been tried against the live API.**

## Not built

- Waiting after misuse. The AI already says apart from a dish it cannot place when something is plainly no food.
- Bringing a removed recreation back.
