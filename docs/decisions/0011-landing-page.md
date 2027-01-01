# The landing page

Decided by the owner on issue #28: "Decision (Josh, 2026-12-25): build the page as proposed in this issue, and the pictures are the real screens filled with made-up recipes. No real household's or creator's recipe appears on it."

On issue #89 the owner decided on 2026-12-28 to keep the simple layout and update the content only, adding what is new, such as importing from reels and adding ingredients to a Kroger cart.

The rest of this file says how it was built.

## What is at `/`

- **A visitor to the website sees the landing page, and a member their recipe box.** `HomeScreen` in `client/src/landing/` chooses by the session. The iPhone app opens at signing in instead (the owner, 2026-12-30): Metro takes `home-screen.native.tsx` there, and the landing page's screen is not in the app. So `/` is outside both guards in `client/src/app/_layout.tsx`. A screen that needs a member still sends a visitor to sign in, and so does signing out. In the iPhone app that is home itself, so a screen that needs a member sends there and links to signing in go back there (`signInPlace` in `client/src/navigation/`): the app never stacks a second sign-in screen on the first. A test lists every screen that opens without signing in.
- **The page has, from top to bottom,** the pitch, three steps with a picture each, adding ingredients to a Kroger cart, what it costs, "Sign up" and "Sign in", and the links to the privacy policy and the terms. From 900 pixels the steps stand beside each other.
- **Kroger is described in words only, with no picture.** The owner wrote those words on 2026-12-28 and left out that the site is not part of Kroger. The page where a member chooses products says it. Kroger's rules on its logos and product data are in `0010-kroger-cart.md`. The page asks the server nothing, so it names Kroger also while the Kroger settings are not set: take the section out if they are taken away for good.
- **It asks the server for nothing.**
- **The iPhone app shows the same page** to somebody who has not signed in, because it is the same screen. It has not been tried on a phone.

## How its words reach the HTML

- **The words are in one place, `shared/src/landing.ts`.** The screen shows them, and the server writes them into the page it sends for `/` (`server/src/landing/`), once as it starts: the title, the description, the Open Graph tags, the text, and the line read with scripts off, which takes the place of the web export's own. Other screens keep that one.
- **Expo's static rendering was not used.** Its `web.output` is one setting for the whole website and makes a file for each route, and here it stays at `single` (`GOTCHAS.md`). The server also knows the site's own address, `PUBLIC_URL`, which the tags and the sitemap need in full.
- **Every other address is sent the page as it was built,** a source's public page included.
- **Where scripts run, the written words are not drawn.** The app draws the same ones, and a member would see them flash by. React removes them as it first draws the app.
- **The browser keeps the page of `/` as the app shell** (`0005-installed-website.md`) and may open any screen with it. So the app names the page again itself: for the landing page while a visitor is there, "Fork This Recipe" everywhere else.
- **There is no canonical link.** It would stay in the page while somebody goes on to another screen, and a browser's own share button would share the landing page in its place.
- **The server does not start with a web export that has no place for the words.** Packaging a deploy starts the server, so such a build is refused before it is uploaded.

## Search engines

- **`/robots.txt` allows everything and names the sitemap.** `/sitemap.xml` has `/`, `/privacy` and `/terms`. The public recipe pages are left out: whether they should be found is a question of its own.
- **The picture of a link preview is the app's icon,** `/icon-512.png`.

## The pictures

They are in `client/public/landing/`, taken from the app running on a PC with no AI and a made-up household. Each is 390 by 420 pixels of a phone-sized window, at twice the density. The browser keeps them with the app shell, so they are small WebP files, about 20 kB each.

To take one again after a screen has changed: start the server with an empty `DATA_DIR`, sign up with an address at `example.com`, type in a made-up recipe, and take the same part of the window. Leave out how many imports are left, which is a setting and changes.
