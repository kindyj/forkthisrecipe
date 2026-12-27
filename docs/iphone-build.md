# Building the iPhone app

EAS builds the app in the cloud from `client/`, with the profiles in `client/eas.json`. The app has no `ios/` directory here: EAS generates it for each build. These commands are for the owner of the Expo project; the builds are signed with the owner's Apple account.

## Before the first build

- The EAS project is `@kindyj/forkthisrecipe`, created 2026-12-25; `client/app.json` carries its id. After any `eas` command that edits that file, read the diff (see `GOTCHAS.md`).
- A paid [Apple Developer Program](https://developer.apple.com/programs/) membership.
- A sign-in to the Expo account that owns the project: `npx eas-cli@latest whoami` should list it.
- Builds use the build allowance of that account's EAS plan: <https://expo.dev/pricing>.

## First build

From the repository root, on an up to date `main`:

```sh
cd client
npx eas-cli@latest build --platform ios --profile production
```

Run it in a terminal you can type in. It asks for:

1. The Apple ID and password, then the two-factor code.
2. The Apple team, if the account belongs to more than one.
3. Permission to create the distribution certificate and the provisioning profile. Say yes: EAS creates and keeps them.

Nothing you type is written to a file in this repository.

## TestFlight

When the build has finished:

```sh
npx eas-cli@latest submit --platform ios --profile production
```

Pick the build you just made. It asks you to sign in to Apple again if needed, and offers to create an App Store Connect API key for uploads: say yes. It can also create the app's record in App Store Connect.

Apple then processes the upload. When the build shows under **TestFlight** in [App Store Connect](https://appstoreconnect.apple.com), add yourself to an [internal testing group](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/) and install it with the TestFlight app.

Later releases can do both steps at once: `npx eas-cli@latest build --platform ios --profile production --auto-submit`.

## The preview profile

`--profile preview` makes a build that installs from a link, without TestFlight. Each iPhone must first be registered with `npx eas-cli@latest device:create`.

## Versions

EAS keeps the build number and raises it on every production build. The version people see is `expo.version` in `client/app.json`.

## Not verified yet

No build has finished, so these are unproven. A build started without prompts on 2026-12-25 stopped at "Credentials are not set up. Run this command again in interactive mode": the first build has to be run by the owner in a terminal, to sign in to Apple.

- That EAS installs the workspaces on its build machine without extra settings. The iPhone JavaScript bundle, `shared/` included, does export on a PC.
- The exact questions and their order.
- That Apple accepts the upload.

The icon and the launch screen's picture are `client/assets/images/icon.png`, which `npm run icons --workspace client` draws from `client/assets/app-icon.svg`. No build has shown them on a phone.
