# The response headers

Asked for by the owner on issue #137: one standard for every app, set on 2026-12-29. The issue names the headers and their values. This file says how they are made, and what each source in the policy is for.

## What is sent

`server/src/app.ts` sets these before anything else answers, so a page, a file, an API answer, a refusal and an error all have them, each header once:

| Header                      | Value                                                                       |
| --------------------------- | --------------------------------------------------------------------------- |
| `Content-Security-Policy`   | The policy below, the same on every answer. `server/src/content-policy.ts`. |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains`, only while `PUBLIC_URL` is https     |
| `X-Content-Type-Options`    | `nosniff`                                                                   |
| `X-Frame-Options`           | `DENY`                                                                      |
| `Referrer-Policy`           | `no-referrer`                                                               |

Some answers are not made by the app and have none: those Node gives by itself, to a request that is not HTTP, whose headers are too long or that expects something Node does not know, and whatever Cloudflare or the host answers in the server's place.

## The policy

| Directive         | Sources                            | What needs it                                                                                                             |
| ----------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `default-src`     | `'self'`                           | Scripts, calls to the API, the service worker, the manifest and the icons, all from the site itself                       |
| `style-src`       | Hashes alone                       | The `<style>` elements of the page and the landing page, and the empty one that react-native-web adds                     |
| `img-src`         | `'self'`                           | The landing page's pictures, Google's logo on the sign-in button, and icons                                               |
|                   | `data:`                            | The pictures a member has chosen to add a recipe from, shown before they are sent                                         |
|                   | `https://www.kroger.com`           | Product pictures, where a member chooses what goes in their Kroger cart                                                   |
| `frame-src`       | `https://www.youtube-nocookie.com` | The player on a recipe from YouTube. Links to Facebook and Instagram open their own sites, so nothing of theirs is framed |
| `object-src`      | `'none'`                           |                                                                                                                           |
| `base-uri`        | `'none'`                           |                                                                                                                           |
| `frame-ancestors` | `'none'`                           |                                                                                                                           |

- **There is no `script-src`,** so `default-src` decides: a script comes from a file of the site, and neither a script written in a page nor code made from text runs.
- **The trips to Google and Kroger need no source.** They leave the page, and a policy says only what a page loads.

## Styles

- **The hashes are worked out as the server starts, from the two pages it will send,** so a build with other styles brings its own. The text is hashed with line feeds, as a browser reads it.
- **react-native-web adds a `<style>` without text and fills it by script.** A browser counts the element as an inline style with empty text, so the hash of nothing is in the policy. What a script sets through the style sheet, or on an element's `style`, no policy refuses.
- **The build has no style sheet of its own as a file,** so `style-src` has no `'self'`. A build that gets one is refused it, and `npm run test:browser` shows that: add `'self'` then.
- **The `style` attribute in HTML is always refused.** React sets styles by script, so no screen is affected.

## Google's search suggestions

`0013-recreations.md` has them in a frame with a policy of its own. A frame whose page is written by this one (`srcdoc`) is also under this page's policy, which refuses the styles in Google's HTML, and their hashes cannot be known before they arrive.

- **So the frame starts as an empty page, and the website fills it by script** (`client/src/browser/fill-frame.ts`): it parses the HTML, takes the styles out, gives them to the frame as constructed style sheets, and moves the elements in.
- **For that the frame's `sandbox` has `allow-same-origin`,** or the page could not reach into it. It still has no `allow-scripts`, so nothing in the frame can run and use that origin.
- **The frame's own policy no longer allows styles written in HTML,** because none are.

## Schemas

Zod writes code as it runs to check objects faster, and first tries whether it may. The policy refuses, and a browser reports the try. `shared/src/no-made-code.ts` turns that off for the client and the server.

## What no referrer changes

- **The YouTube player sets `referrerPolicy` on its own frame,** which wins over the header, because YouTube refuses to play for a page that does not say where it is.
- **Kroger is not told which site a product picture is shown on.**

## To change it

- **Add a source only for a screen that needs it, by scheme and host, with a row in the table above.** Never `'unsafe-inline'`, `'unsafe-eval'` or a wildcard.
- **Run `npm run build:web` and then `npm run test:browser`.** It opens every screen of the built website in a real browser, with stand-ins for Google, Kroger, YouTube and the AI, and fails on anything the policy refuses. It also fails when a file in `client/src/app` is not opened: add a step for a new screen to `server/src/testing/website.browser.ts`.
- **A package that adds a `<style>` with text as it runs is refused,** and the test shows it. Look for a way to have it use a style sheet before adding a hash.

## Sources

- OWASP ASVS 5.0, 3.4: https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x12-V3-Web-Frontend-Security.md
- MDN, Content Security Policy: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
