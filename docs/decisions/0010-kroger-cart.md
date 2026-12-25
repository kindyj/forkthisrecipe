# Adding a recipe's ingredients to a Kroger cart

Asked for by the owner on 2026-12-25 (issue #56). The code is in `kroger/` on both sides, behind the port `server/src/ports/kroger.ts`. **None of it has been tried against Kroger itself:** there were no credentials when it was built. It is tested with stand-ins.

## What happens

1. A recipe has the button "Add ingredients to a Kroger cart", for the version it shows. It is there only while the server has both Kroger settings (see `docs/hosting.md`).
2. The button opens `/recipes/<recipe_id>/versions/<version_id>/kroger`. The server looks for each ingredient at Kroger by its name alone, and answers with up to three products for each. The first is chosen. The member picks another or leaves the ingredient out. An ingredient with no match is named as not found.
3. "Add N items to my Kroger cart" starts a **trip to Kroger**: the server keeps the choice and answers with Kroger's page, and the browser goes there. The member signs in at Kroger and agrees.
4. Kroger sends the browser to `GET /api/kroger/callback`. The server trades the code for the customer's token, adds the items, forgets the token, and sends the browser to the recipe, which says how it ended.

## Routes

| Method and path                                                     | Request                        | Reply                                                            |
| ------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------- |
| `GET /api/kroger/setup`                                             |                                | 200 `krogerSetupSchema`                                          |
| `POST /api/recipes/:recipe_id/versions/:version_id/kroger-products` | No body                        | 200 `krogerProductsSchema`                                       |
| `POST /api/kroger/trips`                                            | `startKrogerTripRequestSchema` | 201 `krogerTripSchema`                                           |
| `GET /api/kroger/callback`                                          | What Kroger puts in the query  | 302 to the recipe, or to the recipe box when the trip is unknown |

All but the last need a member. While Kroger is not set up only the first is there.

| Status | Message                                                                       | When                                       |
| ------ | ----------------------------------------------------------------------------- | ------------------------------------------ |
| 404    | `That recipe is not in your recipe box.`                                      | A trip for a recipe the household has not  |
| 404    | `That version is not in your recipe box.`                                     | A search for a version it has not          |
| 429    | `Too many attempts. Wait a while and try again.`                              | Over 10 searches an hour by one member     |
| 429    | `This site has searched Kroger as often as it can today. Try again tomorrow.` | The site's 4,500 terms of a UTC day        |
| 503    | `Kroger could not be searched just now. Try again later.`                     | Kroger failed or took more than 45 seconds |

The address a trip ends at has `?kroger_outcome=`, read by `krogerReturnSchema`. The screen says it in words and takes it out of the address.

| `kroger_outcome` | What happened                                                                         |
| ---------------- | ------------------------------------------------------------------------------------- |
| `added`          | The items were added. `kroger_items` says how many                                    |
| `declined`       | The member did not agree at Kroger                                                    |
| `expired`        | The trip took over ten minutes, was used already, or is unknown                       |
| `sign_in_failed` | Kroger sent no code, or did not take it                                               |
| `not_added`      | Kroger refused the items                                                              |
| `unsure`         | Kroger failed or did not answer in time while adding, so the cart has to be looked at |

## Choices

- **The member sees every product before anything is added, and presses a button that says how many.** Kroger allows adding only what the customer explicitly asks for.
- **Products are shown in Kroger's own words,** never trimmed, shortened or joined. Pictures are left out. A product with no number or no description is left out whole.
- **The first 40 ingredients are looked for, four at a time.** The screen names the others. The rest of the ingredient, its amount and its note, is not sent.
- **One of each product is added.** What a recipe measures and what a shop packs do not convert, so the screen says to check. A product chosen for two ingredients is added as two.
- **Nothing found is kept,** on the server or the device. The log has counts and Kroger's error codes, never a term, a product, a code or a token. A term that Kroger refuses with a 400 counts as not found, so that one odd name does not stop the rest.
- **The screen searches once,** when it opens, and does not read again every 30 seconds as others do.
- **The member signs in at Kroger on every trip.** No customer token is stored. The app's own token, which only reads products, is kept in memory until a minute before it ends.
- **A trip is a row in `kroger_trips`:** the hash of its state, the PKCE verifier, the items, the recipe to return to, whether to return to the website or the app, and when it expires. It is the member's and goes with the account. A member has one at most, so an earlier page of Kroger's left open adds nothing. The row is deleted as the browser comes back, before Kroger is asked anything, so a trip serves once. An expired row is deleted when the next trip starts or ends.
- **The address a trip ends at is made from that row,** and never from the request.
- **The searches of a member and of the site are counted in memory,** so a restart starts them again. The site stops at 4,500 because Kroger does not say when its day starts: two days' worth still fits in its 10,000.
- **The iPhone app opens Kroger with `Linking.openURL`,** in the phone's own browser, and the trip ends at `forkthisrecipe://recipes/<recipe_id>`, which opens the app. Expo describes an in-app browser as better for signing in, but it needs the package `expo-web-browser`, which the app does not have. This has not been tried on an iPhone. Read 2026-12-25: [linking into other apps](https://docs.expo.dev/linking/into-other-apps/), [linking into your app](https://docs.expo.dev/linking/into-your-app/), [URL parameters](https://docs.expo.dev/router/reference/url-parameters/).
- **No Kroger logo, and the screen says whose cart it is and that this site is not part of Kroger.**

## What Kroger's pages say

Read on https://developer.kroger.com on 2026-12-25 in a browser, which the pages need.

- **API Basics:** the base address `https://api.kroger.com/v1/`, and the two forms of an error: `{ error, error_description }` for signing in, `{ errors: { timestamp, code, reason } }` for the rest.
- **Customer Authentication:** `/connect/oauth2/authorize` and `/connect/oauth2/token`, the client id and secret as `Basic`, PKCE with `S256`, and tokens of 1,800 seconds. The app's own token has the scope `product.compact`, the customer's `cart.basic:write`.
- **Products overview:** `filter.term` and `filter.limit`; the search is fuzzy, and its order can change between requests; price and stock need a store, which is not asked for; 10,000 calls a day.
- **Cart overview:** `PUT /cart/add` with `{ items: [{ upc, quantity }] }`, no body in a success, 5,000 calls a day. The public API can only add.
- **Acceptable Use:** adding without the customer's knowledge is prohibited, and so is tracking, sharing or storing what is derived from items added; product data is displayed exactly as returned, though fields may be omitted; no storing of searches or of a customer's location; no comparing of prices with other shops.
- **Branding Guidelines and Terms of Service:** no suggestion of partnership; a privacy policy says what is shared with Kroger; credentials are kept out of the repository.

One thing is from the owner's older project and not from those pages: Kroger refuses the scope when its colon is written `%3A`, so that parameter is written as it is, and a test holds it there.

**Assumed, to be checked with real credentials:** that declining sends back `error=access_denied`, that a refused code is `invalid_grant`, that a product's number is at most 14 digits, and what Kroger does with a term it finds too short or too long.

## Not built

- Prices, stock, a chosen store, pictures, and amounts other than one.
- Remembering which product a household prefers.
- Counting calls to the cart. Each one needs a member to sign in at Kroger.
