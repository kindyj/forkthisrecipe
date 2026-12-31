# Architecture

The base of this repository, accounts and households included, was carried over from an earlier project of the same owner. The decisions below came with it, unless one says otherwise. The recipe box is in `0006-recipe-box.md`.

## Shape

- One npm workspace repo, TypeScript strict everywhere: `client/` (Expo, Expo Router; its web export is the website), `server/` (Node 26, Express and built-in SQLite), `shared/` (zod schemas and types both sides import).
- The server serves the API and the web export from one web app.
- Feature folders on both sides: `households/` and `auth/` so far. Each owns its routes, queries, tests and screens.
- All I/O behind interfaces: database, clock, mail, Google, and the client's one `api` module. Business logic never touches them directly.

## Accounts and privacy

- A household has members, and a member belongs to one household. What is saved belongs to the household.
- Email and password, bearer token (same routes for site and app), email confirmation through Resend, in-app account deletion that cascades (Apple requires it).
- A member invites another into the household by email.
- No analytics and no third-party SDKs, a privacy policy page, and App Store privacy labels to match.
- Sign-up is open to anyone.

## Checks

- A 400-line cap and banned placeholder names are lint errors. `GLOSSARY.md` holds one word per concept, from schema to screen.
- Tests are written before the implementation, one slice per change. A new dependency needs the owner's approval, with the exception and its conditions in `CLAUDE.md`, "Prohibited".
- CI: tests, types, lint, dependency-cruiser boundaries, the web build, gitleaks (also before each commit), CodeQL and dependency review. Every action is pinned by SHA.
- `CLAUDE.md` names the parts that need a second review: auth, personal data and infrastructure. Test and seed data is synthetic only.

## Risk register

- A private repository, `kindyj/forkthisrecipe-private`, checked out at `../forkthisrecipe-private`, holds `risk-register.md`.
- Every risk found while building becomes a row there, never a public issue. Ordinary bugs and features go on the board.

## Hosting and iPhone

- The plan is one Azure web app behind Cloudflare, described in `docs/hosting.md`, which says what is not in place yet.
- iPhone: EAS cloud builds, bundle id `com.forkthisrecipe.app`, TestFlight first. Android is left for later.

## License

AGPL-3.0.
