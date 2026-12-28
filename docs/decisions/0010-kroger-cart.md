# Adding a recipe's ingredients to a Kroger cart

Asked for by the owner on 2026-12-25 (issue #56). The code is in `kroger/` on both sides, behind the port `server/src/ports/kroger.ts`. **None of it had been tried against Kroger itself when it was built:** it is tested with stand-ins.

On 2026-12-27 the owner decided that a member may choose a Kroger store, once on each device, and chooses pickup or delivery; that only the store's id is kept, on the device, and never on the server, in a log or in a backup; that the ZIP code typed to find a store is used for that one search and kept nowhere; and that the products show their pictures.

On 2026-12-28 the owner decided that an ingredient whose whole name finds nothing is looked for again with fewer words, dropped from the front (issue #118).

## What happens

1. A recipe has the button "Add ingredients to a Kroger cart", for the version it shows. It is there only while the server has both Kroger settings (see `docs/hosting.md`).
2. The button opens `/recipes/<recipe_id>/versions/<version_id>/kroger`. The server looks for each ingredient at Kroger by its name alone, and answers with up to three products for each, or twenty at a store, with Kroger's picture. One is chosen to begin with: without a store the first, and with one the first that is available the chosen way and in stock, or none (see Choices). The member picks another or leaves the ingredient out. An ingredient whose whole name finds nothing is looked for again with fewer words, and the page says which words found the products. One with no match even so is named as not found.
   - **Without a store on the device** this is all, as it was before there were stores. "Choose a store" asks for a ZIP code and lists the stores near it. Choosing one searches again.
   - **With a store** its id goes with the search, and each product has its price, its stock and whether it is available for pickup or delivery. Three are shown for each ingredient, and "Show N more" shows the rest. The page offers "Change store" and "Forget this store".
   - **Pickup or delivery** is chosen on the same page, with a store or without. It is pickup at first, as at Kroger, and the device keeps the last choice.
3. "Add N items to my Kroger cart" starts a **trip to Kroger**: the server keeps the choice and answers with Kroger's page, and the browser goes there. The member signs in at Kroger and agrees.
4. Kroger sends the browser to `GET /api/kroger/callback`, which passes on what it brought to our own page, `/kroger-return`, on the website or in the app.
5. That page takes it out of the address at once and sends it to `POST /api/kroger/trips/finish` as the signed-in member. The server trades the code for the customer's token, adds the items, forgets the token, and answers how the trip ended. The page stays and says it as its title, with the way back to the recipe, or to the recipe box when the recipe is unknown or has been removed meanwhile. Where there may be something in the cart, it also has "Open my Kroger cart".

## Routes

| Method and path                                                     | Request                                       | Reply                                                          |
| ------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------- |
| `GET /api/kroger/setup`                                             |                                               | 200 `krogerSetupSchema`                                        |
| `POST /api/kroger/stores`                                           | `findKrogerStoresRequestSchema`               | 200 `krogerStoresSchema`                                       |
| `POST /api/recipes/:recipe_id/versions/:version_id/kroger-products` | `findKrogerProductsRequestSchema`, or no body | 200 `krogerProductsSchema`                                     |
| `POST /api/kroger/trips`                                            | `startKrogerTripRequestSchema`                | 201 `krogerTripSchema`                                         |
| `GET /api/kroger/callback`                                          | What Kroger puts in the query                 | 302 to `/kroger-return`, with only `code`, `state` and `error` |
| `POST /api/kroger/trips/finish`                                     | `finishKrogerTripRequestSchema`               | 200 `krogerTripEndSchema`                                      |

All but `GET /api/kroger/callback` need a member. While Kroger is not set up only the first is there.

| Status | Message                                                                                | When                                                                                                          |
| ------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 400    | Names `items`                                                                          | More than 40 of one product, once the same product chosen twice is added up                                   |
| 400    | Names `zip_code` or `store_id`                                                         | Not five digits, or not eight letters and digits                                                              |
| 404    | `That recipe is not in your recipe box.`                                               | A trip for a recipe the household has not                                                                     |
| 404    | `That version is not in your recipe box.`                                              | A search for a version it has not                                                                             |
| 429    | `Too many attempts. Wait a while and try again.`                                       | Over 10 searches, 410 terms, 10 searches for stores, 10 trips started or 20 finished in an hour by one member |
| 429    | `This site has searched Kroger as often as it can today. Try again tomorrow.`          | The site's 4,500 terms of a UTC day                                                                           |
| 429    | `This site has looked for Kroger stores as often as it can today. Try again tomorrow.` | The site's 700 searches for stores of a UTC day                                                               |
| 429    | `This site has added to Kroger carts as often as it can today. Try again tomorrow.`    | The site's 2,000 adds of a UTC day, before leaving for Kroger and again on return                             |
| 503    | `Kroger could not be searched just now. Try again later.`                              | Kroger failed or took more than 45 seconds                                                                    |
| 503    | `Kroger's stores could not be looked for just now. Try again later.`                   | The same for the stores, after 10 seconds                                                                     |

How a trip ended is in the answer to `POST /api/kroger/trips/finish` and never in an address. The page holds it in memory only while it is in front. Opened again, by a reload or by coming back to it, it sends nothing and says that the trip is over, and not what was added. A return for which nobody was signed in still says that nothing was added when the member signs in and comes back to the page. After a reload it says that the trip is over, as after any other: telling the two apart would need a mark kept on the device, for a page that adds nothing either way.

| `outcome`        | What happened                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `added`          | The items were added. `items_count` says how many, and `modality` what for                            |
| `declined`       | The member did not agree at Kroger                                                                    |
| `expired`        | The trip took over ten minutes, was used already, or is not one this member started in this household |
| `sign_in_failed` | Kroger sent no code, or did not take it                                                               |
| `not_added`      | Kroger refused the items                                                                              |
| `unsure`         | Kroger failed or did not answer in time while adding, so the cart has to be looked at                 |

## Choices

- **The member sees every product before anything is added, and presses a button that says how many.** Kroger allows adding only what the customer explicitly asks for.
- **Products are shown in Kroger's own words,** never trimmed or shortened. A product with no number or no description is left out whole.
- **A picture is shown whole, with nothing over it and no round corners,** because Kroger's branding rules forbid cropping and overlays. It is the featured one or the front, in a small size. The member's device loads it from Kroger itself: the server keeps and passes on none, and the service worker answers no request to another site. Only an address that starts with `https://www.kroger.com/` is let through, the one host seen in answers of Kroger's (below). The site sends no Content-Security-Policy, so none had to be widened. The browser tells Kroger which site the picture is shown on, but not which page.
- **The store's id is kept on the device alone,** in the browser's storage or the iPhone's keychain. It is taken off the device, with the choice of pickup or delivery, whenever the session there ends: on signing out, on deleting the account, and when the server refuses the session. It is sent in the body of the search, since an address ends up in logs, passed to Kroger, and kept nowhere. It is no part of a trip. The device does not keep the store's name, so the page names the store only until it is left.
- **The ZIP code goes in a body too,** and is in no log line or error. The stores are the 20 nearest within 25 miles.
- **A store Kroger does not know is found out by asking for milk.** Kroger's answer for such a store could not be read beforehand, and it refuses an odd name in the same way. So when every name is refused at a store, the server asks that store for one thing every shop has. If that is refused too, the page says that Kroger does not know the store, and offers to choose again or go without. This one more term is counted with every search at a store.
- **When a search at a store fails, the page also offers to change or forget the store,** since the store may be the reason and the search works without one.
- **Products are not filtered by `filter.fulfillment`.** That would hide a product the member would rather see as not available for delivery, and an ingredient would seem not to be sold. Each product says it instead.
- **At a store Kroger is asked for twenty products for each ingredient, in the one request there was before,** so nothing more is counted. On 2026-12-28 the first three kinds of eggs at a real store were all sold out, and with three asked for the member saw no others. Twenty is enough to get past those, and keeps the answer short: Kroger allows 50, but the later ones fit the name less and less. Without a store nothing is known of stock, so three are asked for as before.
- **The page picks the three to show, because the member may turn between pickup and delivery with no new search.** First come those available the chosen way and in stock, then those of which Kroger does not say, then the rest, each in Kroger's order. One the member chose stays in sight. A picture is loaded only for a product that is shown.
- **The product chosen at first is the first available the chosen way and not out of stock,** else the first of which Kroger does not say. If there is none, the ingredient is left out and the page says why. What the member pressed stays when they turn to the other way, and the page says so when it is not available that way.
- **Prices are the numbers Kroger gives, never rounded.** A price of 0 is taken as none, which is how Kroger writes that there is no promotion. A promotion is shown as a sale only when it is below the regular price. The sum of what is chosen is shown as an estimate, only when each has a price, and is compared with nothing.
- **Pickup or delivery goes with the trip,** in the row of the trip, and to Kroger with each item. A trip whose page sent neither is added as before, which Kroger takes as pickup. Kroger's cart takes no store, so the page says to check the store and the prices there.
- **A name is cut to its first eight words, and one of fewer than three characters is not sent,** as Kroger takes no others. The page names those that were too short.
- **A name that finds nothing is looked for by at most two shorter terms, until one finds something:** the name without its first word, then its last two words. So "crispy puffed rice cereal" becomes "puffed rice cereal", then "rice cereal". What a thing is comes last in an English name, so words go from the front. A name of five words or more goes straight to its last two in the second step, because stopping at three or more words would leave many of them unfound. No shorter term has fewer than two words, since one alone finds too much that has nothing to do with the ingredient.
- **A shorter term leaves out what is in parentheses or after a comma,** which is how the thing is prepared or what may take its place: "fresh basil, finely chopped" becomes "fresh basil". Where only one word is left, as in "onion, finely chopped", there is no shorter term. A name of more than eight words is shortened from its own end and not from where it was cut. A script without spaces has one word, so such a name is looked for once.
- **Only an empty answer is followed by a shorter term.** A term that Kroger refuses is not, and neither is a failure. When Kroger fails or the 45 seconds end during the shorter terms, that is logged, no more are sent, and the page shows what was found until then. Every whole name is looked for before the first shorter term.
- **Every shorter term is counted before it is sent, for the member and for the site.** How many there will be is not known when a search begins, so they are not counted ahead: that would refuse recipes for terms never sent. A member has 410 terms an hour, which is what ten searches of 40 ingredients at a store came to before there were shorter terms, so one member can send no more than before. When the member or the site has no room left, the shorter terms are not sent and the recipe is still answered. A recipe is refused only when its whole names do not fit, which for a member takes several long recipes that were mostly not found.
- **The page says when products were found by a shorter term, and by which,** above the products of that ingredient, since they fit its name less well.
- **The first 40 ingredients are looked for, four at a time.** The screen names the others. The rest of the ingredient, its amount and its note, is not sent.
- **One of each product is added.** What a recipe measures and what a shop packs do not convert, so the screen says to check. A product chosen for two ingredients is added as two.
- **Nothing found is kept,** on the server or the device. The log has counts and Kroger's error codes, never a term, a product, a code or a token. A term that Kroger refuses with a 400 counts as not found, so that one odd name does not stop the rest.
- **The screen searches once,** when it opens, and does not read again every 30 seconds as others do.
- **The member signs in at Kroger on every trip.** No customer token is stored. The app's own token, which only reads products, is kept in memory until a minute before it ends.
- **The return is finished by the signed-in member who started it,** in the household they started it in. Anybody else is told that the link has expired, and the trip stays open. A visitor who is not signed in is asked to sign in and told that nothing was added.
- **A trip is a row in `kroger_trips`:** the member, the household, the hash of its state, the PKCE verifier, the items, pickup or delivery, the recipe to return to, whether to return to the website or the app, and when it expires. It goes with the account and with the household. A member has one at most, so an earlier page of Kroger's left open adds nothing. The row is deleted as the trip is finished, before Kroger is asked anything, so a trip serves once. An expired row is deleted when the next trip starts or ends, when the server starts, and just before the daily backup's snapshot. So a backup holds no expired trip, though it may hold one that is still open. If deleting them fails, that is logged, and the server starts or the backup is made all the same.
- **The page Kroger's answer is passed to is one of ours,** and only the row says whether it is the website's or the app's. Which recipe to lead back to is in the answer to the member.
- **A member starts 10 trips an hour and finishes 20,** so that the codes traded with Kroger for one member are bounded. A code is traded only for a trip that was started, so the starts are the bound. A finish is counted only when it names one of the member's own trips, and one that is refused leaves the trip open.
- **All the searches for a recipe share one limit of 45 seconds,** the wait for the app's token included.
- **The searches and trips of a member, and the site's searches and adds, are counted in memory,** so a restart starts them again. The site stops at 4,500 because Kroger does not say when its day starts: two days' worth still fits in its 10,000. It stops at 700 searches for stores for the same reason, of Kroger's 1,600. It stops at 2,000 adds for the same reason, of Kroger's 5,000. An add is counted once Kroger has taken the member's sign-in.
- **The page Kroger's answer is brought to is where the ending is said.** At first it went on to the recipe, which said it in one line of plain text below its title. On 2026-12-28 the owner added items to a real cart and saw no confirmation. In a copy of the built website the line was there and stayed, at both widths, but it looked like the rest of the recipe. A page of its own has nothing else to look at, and needs nothing carried from one page to the next. The way back leaves the page out of the history.
- **The cart is opened by a link the member presses,** to `https://www.kroger.com/cart`. The website opens it in a new tab with `noopener noreferrer`, so that Kroger is not told which page it was opened from, and the iPhone app opens it with `Linking.openURL`. No tab is opened by script when the trip ends: browsers block one that does not come from a press. The link is there when the items were added, when Kroger did not say, and when the link from Kroger had expired. It is not there when nothing was added.
- **The iPhone app opens Kroger with `Linking.openURL`,** in the phone's own browser, and comes back to `forkthisrecipe://kroger-return`, which opens the app. Expo describes an in-app browser as better for signing in, but it needs the package `expo-web-browser`, which the app does not have. This has not been tried on an iPhone. Read 2026-12-25: [linking into other apps](https://docs.expo.dev/linking/into-other-apps/), [linking into your app](https://docs.expo.dev/linking/into-your-app/), [URL parameters](https://docs.expo.dev/router/reference/url-parameters/).
- **No Kroger logo, and the screen says whose cart it is and that this site is not part of Kroger.**

## What Kroger's pages say

Read on https://developer.kroger.com on 2026-12-25 in a browser, which the pages need.

- **API Basics:** the base address `https://api.kroger.com/v1/`, and the two forms of an error: `{ error, error_description }` for signing in, `{ errors: { timestamp, code, reason } }` for the rest.
- **Customer Authentication:** `/connect/oauth2/authorize` and `/connect/oauth2/token`, the client id and secret as `Basic`, PKCE with `S256`, and tokens of 1,800 seconds. The app's own token has the scope `product.compact`, the customer's `cart.basic:write`.
- **Products overview:** `filter.term` and `filter.limit`; the search is fuzzy, and its order can change between requests; price and stock need a store; 10,000 calls a day.
- **Cart overview:** `PUT /cart/add` with `{ items: [{ upc, quantity }] }`, no body in a success, 5,000 calls a day. The public API can only add.
- **Acceptable Use:** adding without the customer's knowledge is prohibited, and so is tracking, sharing or storing what is derived from items added; product data is displayed exactly as returned, though fields may be omitted; no storing of searches or of a customer's location; no comparing of prices with other shops.
- **Branding Guidelines and Terms of Service:** no suggestion of partnership; a privacy policy says what is shared with Kroger; credentials are kept out of the repository.

Read there on 2026-12-27:

- **Locations API 1.2.3:** `GET /locations` with `filter.zipCode.near`, `filter.radiusInMiles` (1 to 100) and `filter.limit` (1 to 200), with the app's own token; a store has `locationId` (8 characters), `name`, `chain` and `address`; 1,600 calls a day. Store data is shown as returned, though fields may be omitted, and an app does not track, share or store a customer's location.
- **Products API 1.3.0:** `filter.term` has at least 3 characters and at most 8 words; `filter.locationId` limits the products to a store and adds prices, stock (`HIGH`, `LOW`, `TEMPORARILY_OUT_OF_STOCK`, or nothing) and how each can be had.
- **Cart API 1.2.3:** an item may have a `modality`, `PICKUP` or `DELIVERY`; without one it is `PICKUP`.

Read there on 2026-12-28:

- **[Products API 1.3.0](https://developer.kroger.com/api-products/api/product-api-public):** with `filter.term` "the API performs a fuzzy search based on the term provided in the string. Search results are based on how relevant the term is to the product description." "Search terms are limited to a maximum of 8 words. Each new space in the search term denotes a new word."
- **[Product Search](https://developer.kroger.com/documentation/api-products/public/products/product-search):** "The relevance of the results is determined by how closely the term matches the item description."

No page read says how many of the words a product must match, or when a search finds nothing. So it was tried on the live site at a real store on 2026-12-28, before there were shorter terms. "crispy puffed rice cereal" and "puffed rice cereal" found nothing, and "rice cereal" found products. "freshly grated sharp cheddar cheese" found nothing, and "sharp cheddar cheese" found products. So a name finds nothing when it holds a word that the products do not.

Where these are in the JSON is not from those pages but from answers of Kroger's kept in another project, [products](https://github.com/jtbricker/python-kroger-client/blob/master/docs/api_responses/products.json) and [locations](https://github.com/jtbricker/python-kroger-client/blob/master/docs/api_responses/locations.json), read 2026-12-27: `items[].price`, `items[].fulfillment`, `images[].sizes[].url` and `address`. The stock level is at `items[].inventory.stockLevel`. The live site showed prices, stock, availability and pictures from a real store on 2026-12-28, so these hold, and the app's token serves for the stores with no other scope. Whatever is missing or of another shape is left out by itself, and the product stays.

One thing is from the owner's older project and not from those pages: Kroger refuses the scope when its colon is written `%3A`, so that parameter is written as it is, and a test holds it there.

**Assumed, to be checked with real credentials:** that the names that found nothing on 2026-12-28 got an empty answer and not a refusal, which the page does not tell apart; that declining sends back `error=access_denied`, that a refused code is `invalid_grant`, that a product's number is at most 14 digits, what Kroger answers for a store it does not know, and what Kroger does with `DELIVERY` in a cart whose own store does not deliver.

## Not built

- Amounts other than one.
- Remembering which product a household prefers.
