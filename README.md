# Fork This Recipe

A recipe box for a household: save a recipe from a video, a blog or your own head, log each time you cook it, and never lose what you changed or whether you liked it. One codebase for the website at forkthisrecipe.com and an iPhone app.

**The website is live at https://forkthisrecipe.com.** What the app does so far:

- Adds a recipe from a YouTube link, a Facebook or Instagram reel, a web page, pictures of a written recipe, pasted text or by hand.
- Keeps every version of it. The household cooks from one, "our version", and can go back to any other.
- Logs each cooking with a verdict, what was changed and what to try next time. With the AI set up, a change becomes a new version. A note for next time stands on top of the recipe until it is done or dismissed.
- Gives each recipe from a link a public page with credit to its creator, which anybody can save from or ask to have removed.
- Counts each member's use of the AI against an allowance. An admin chooses the beta testers, who have a larger one.

Links from TikTok do not work yet.

## Stack

TypeScript throughout, in one npm workspace repository:

- `client/`: Expo (React Native) with Expo Router. Its web export is the website.
- `server/`: Express on Node's built-in SQLite. It serves the API and the website.
- `shared/`: the zod schemas and types both sides use.

## Run it

You need Node 26 (22.13 or later in the 22 line still works), and [gitleaks](https://github.com/gitleaks/gitleaks#installing) on your PATH to commit.

```sh
npm ci
npm run build:web
npm start
```

Then open http://127.0.0.1:3000. No settings are needed; see [Settings](#settings) for the ones there are.

To work on the screens with fast refresh on an iPhone or simulator, run `npm start --workspace client`. The app calls https://forkthisrecipe.com unless `EXPO_PUBLIC_API_URL` says otherwise.

Before a change is done, these must be clean: `npm test`, `npm run typecheck`, `npm run lint` and `npm run build:web`. `npm run format` fixes what the formatter reports.

After `npm run build:web`, `npm run test:browser` opens every screen of the built website in the Chrome, Edge or Chromium of your machine, without a window, and fails on anything the site's content policy refuses.

## Settings

The server reads its settings from the environment, and `npm start` also from `.env`. `server/src/settings.ts` defines them all. These are for mail and the AI:

| Setting               | Default                                               | What it is for                                                                                                                                     |
| --------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RESEND_API_KEY`      | none                                                  | Secret. With it, mail is sent through [Resend](https://resend.com). Without it, each message is written to a file in `outbox-mail/` in `DATA_DIR`. |
| `MAIL_FROM`           | `Fork This Recipe <no-reply@mail.forkthisrecipe.com>` | Who mail is from: an address, alone or as `Name <address>`. Its domain must be verified at Resend.                                                 |
| `GEMINI_API_KEY`      | none                                                  | Secret. With it, recipes are read by Google's Gemini, which is paid for by use. Without it, recipes can only be typed in.                          |
| `GEMINI_MODEL`        | `gemini-3.1-flash-lite`                               | The model that reads them.                                                                                                                         |
| `ADMIN_EMAILS`        | none                                                  | Addresses of members with no limit on the AI, with commas between them. They choose the beta testers.                                              |
| `BETA_USES_PER_DAY`   | `20`                                                  | How often a beta tester can use the AI in a UTC day.                                                                                               |
| `FREE_USES_PER_MONTH` | `5`                                                   | How often anybody else can in a UTC month.                                                                                                         |
| `SITE_USES_PER_DAY`   | `300`                                                 | How often everybody but admins can together in a UTC day.                                                                                          |

The owner puts the mail key on the host with PowerShell 7 and the Azure CLI, signed in:

```sh
pwsh -NoProfile -File scripts/set-key.ps1 Resend
```

The Gemini key goes in the same way, with `Gemini` in place of `Resend`.

It asks for the key at a hidden prompt. Never set a key with a bare `az webapp config appsettings set`: the value lands in the shell's history. Saving the key restarts the app, so do not run it during a deploy or deploy in the 5 minutes after it.

## Where things are

- How it is built and why: [`docs/decisions/0001-architecture.md`](docs/decisions/0001-architecture.md)
- The recipe model and the API: [`docs/decisions/0006-recipe-box.md`](docs/decisions/0006-recipe-box.md)
- The recipe screens: [`docs/decisions/0007-recipe-screens.md`](docs/decisions/0007-recipe-screens.md)
- Rules for working in this repository: [`CLAUDE.md`](CLAUDE.md)
- The words it uses: [`GLOSSARY.md`](GLOSSARY.md)
- Traps already hit: [`GOTCHAS.md`](GOTCHAS.md)
- Where it runs and how it is deployed: [`docs/hosting.md`](docs/hosting.md)
- The slice to copy: [`docs/examples/README.md`](docs/examples/README.md)
- Building the iPhone app and sending it to TestFlight: [`docs/iphone-build.md`](docs/iphone-build.md)

## License

AGPL-3.0. See [`LICENSE`](LICENSE).

The Google logo in `client/public/google-g.png` belongs to Google and is not covered by that licence. Google's terms for using it: https://developers.google.com/identity/branding-guidelines

## Contributions and issues

Pull requests from outside are not taken. To report a bug, open an [issue](https://github.com/kindyj/forkthisrecipe/issues).

## Reporting a security problem

Report it privately, by email to contact@forkthisrecipe.com, the address on the site's privacy page (https://forkthisrecipe.com/privacy). Please do not open a public issue for it.
