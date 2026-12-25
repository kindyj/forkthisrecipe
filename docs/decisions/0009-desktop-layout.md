# The layout on a wide window

Decided by the owner on 2026-12-25, from the options on issue #26: the recipe box is a grid of cards, a recipe keeps its ingredients in view beside the steps, and the way around is a bar across the top. The width at which it starts, 900 pixels, was suggested with the options and stands unless the owner says otherwise. Below it every screen is as `0007-recipe-screens.md` and `0003-client-screens.md` describe.

## What each screen does from 900 pixels

- **Every screen** has the bar. A member finds the recipe box, adding a recipe and the settings there, and a visitor finds signing in and signing up. The recipe box leaves out its own links to the same places, and a screen leaves out its way back when that leads home.
- **The recipe box** has three cards in a row.
- **A recipe** has the notes for next time and "I cooked this" above. Below are three columns: the ingredients, which stay in view, the steps with the check of the version below them, and a slim one with the video's credit and player, the versions and the cookings.
- **A source's public page** is arranged the same way, with saving it above and the credit and the request for removal in the slim column.
- **One version** has the ingredients in view beside the steps, and its check below the steps.
- **Typing a recipe in** has the ingredients beside the steps, in taller fields, and the check of each ingredient on one line.
- **Logging a cooking** has the verdict beside the day, and the change beside what to try next time.
- **The lists of cookings and versions** are wider. Settings and the screens for signing in stay one strip, below the bar.

## How it is built

- **The same screens respond to the window's width.** There is no second set of screens or addresses. `client/src/ui/wide.tsx` holds the width at which it starts and the pieces that arrange a page: `Beside` and `Part`, `CardGrid`, `Actions` and `Prose`. A screen says how much of the window it takes with `wide_width` on `Page`. The bar is in `client/src/navigation/`.
- **The pieces are in the tree at every width, and on a narrow window take no part in the layout** (`display: 'contents'`). So a phone turned on its side, which can be wider than 900 pixels, keeps what was typed and does not stop a video.
- **The order in the page is the same at both widths,** so the keyboard and a screen reader follow the order in which it is read.
- **Ingredients taller than the window scroll in their own column.** Without that their end would be out of reach until the end of the page.
- **It is only ever seen on the website.** The iPhone app is kept upright by `client/app.json`, and staying in view uses a style that only browsers have.
