# Glossary

One word for each concept, the same in the schema, the API, the code and the screens. Add a word here before using it anywhere else.

| Word                 | Means                                                                                                                                     | Do not say                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **household**        | The people who share one recipe box, and everything saved in it.                                                                          | family, group, account, team |
| **member**           | A person who signs in. Belongs to one household.                                                                                          | user, person, owner          |
| **account**          | A member's email address, with a password, a Google identity or both. Deleting it deletes them too.                                       | login, profile               |
| **Google identity**  | The Google account a member signs in with, by the id Google gives it. A member has one at most.                                           | social login, linked account |
| **trip to Google**   | One sign-in with Google, from the press of the button until the member who started it is back and it is finished. Its secrets serve once. | OAuth flow, handshake        |
| **saved term**       | Which shorter term found products at Kroger for a whole name, kept for 30 days for the whole site. It says nothing of who searched.       | cached search, history       |
| **shorter term**     | Fewer words of an ingredient's name, looked for at Kroger when the whole name finds nothing.                                              | fallback, retry              |
| **trip to Kroger**   | One adding of products to a member's Kroger cart, from the press of the button until the browser is back.                                 | Kroger order, checkout       |
| **product**          | Something Kroger sells, in Kroger's own words. A member chooses one for an ingredient.                                                    | item, match                  |
| **store**            | A Kroger shop a member chose on one device, which alone keeps its id. Prices and stock are from it.                                       | location, shop               |
| **modality**         | How a member gets what is in their Kroger cart. Kroger's word: the screens say "pickup or delivery".                                      | fulfilment, shipping         |
| **sign-up**          | An email address and password waiting for the mailed link. There is no member until it is opened.                                         | registration, pending user   |
| **session**          | One signed-in device. Its bearer token is shown once, at sign-in.                                                                         | login, device                |
| **invitation**       | A mailed link that moves the member with that address into the household.                                                                 | invite, request              |
| **build**            | One finished export of the website, known by when it was made. The screens say "version" of the website.                                  | release, bundle              |
| **backup**           | A copy of the whole database kept away from the host, made once a day.                                                                    | dump, archive, export        |
| **snapshot**         | The database written to a file as it was at one moment, to be sent as a backup and then deleted.                                          | copy, image                  |
| **app shell**        | The website's own page, scripts, fonts and icons, which the browser keeps so that the app opens.                                          | offline copy                 |
| **recipe**           | A dish in a household's box: a line of versions, and the cookings of them.                                                                | dish, card, entry            |
| **source**           | A video or web page a recipe came from, read once for the whole site, with its credit.                                                    | original, import, link       |
| **picture**          | A photo or screenshot a member has a recipe read from. It is sent to the AI and not kept.                                                 | photo, image, scan           |
| **where it is from** | What a member says of the origin of a recipe read from pictures: a book, a person. Text, never a link.                                    | source, credit               |
| **recreation**       | A recipe the AI wrote for making something like a dish, once for the whole site. The first one stands until an admin removes it.          | copy, clone, copycat         |
| **dish**             | What a recreation is modelled on: a name, and a maker where it is somebody's own.                                                         | product, item                |
| **maker**            | The restaurant, chain or brand a dish belongs to.                                                                                         | brand, creator               |
| **writing**          | One question to the AI for a recreation's recipe, as it is counted against the limits.                                                    | generation, attempt          |
| **credit**           | Who a source is by and where it is.                                                                                                       | attribution                  |
| **reel**             | A video on Facebook or Instagram.                                                                                                         | clip, short                  |
| **post**             | What one Facebook or Instagram link leads to: a reel or photos, with a caption.                                                           | entry, story                 |
| **caption**          | The words a creator put with a reel or post.                                                                                              | description, post text       |
| **public page**      | A source's or a recreation's own page, open to everybody. It shows nothing a household saved.                                             | share page                   |
| **landing page**     | The website's page at `/` for a visitor who is not signed in. It says what the site is.                                                   | welcome page, intro          |
| **version**          | What a recipe says at one point, numbered from 1. It never changes; a change makes a new one.                                             | revision, edit, fork         |
| **current version**  | The one version the household cooks from now. The screens may say "our version".                                                          | latest, active, default      |
| **check**            | What the AI last found wrong in a version, when a member asked it to look. One for each version at most.                                  | validation, review, audit    |
| **finding**          | One problem a check names.                                                                                                                | issue, error, warning        |
| **cooking**          | One time the household cooked a version.                                                                                                  | cook, log entry, attempt     |
| **verdict**          | How a cooking went: make again, fine, or never again.                                                                                     | rating, score, stars         |
| **change note**      | What was done differently in a cooking. The AI makes a version of it.                                                                     | tweak, feedback              |
| **next-time note**   | What to try at a later cooking. Open until it is done or dismissed.                                                                       | suggestion, reminder, to-do  |
| **use**              | One thing the AI is asked to do for a member, in one paid question or several. The screens say "import".                                  | credit, request, call        |
| **allowance**        | How many uses a member has in a day or month, by their tier: admin, beta or free.                                                         | quota, plan, balance         |
| **beta tester**      | An email address an admin has given the larger allowance.                                                                                 | tester, early user           |
| **admin**            | A member whose address the server's settings name. No limit on uses; chooses beta testers, removes recreations, restores sources.         | owner, superuser, staff      |
| **mistake report**   | A member saying that a source was read wrong: an ingredient was missed, or an amount is wrong.                                            | correction, complaint, flag  |
| **removal request**  | Somebody asking for a source to be taken off the site. It is hidden at once.                                                              | takedown, report             |
