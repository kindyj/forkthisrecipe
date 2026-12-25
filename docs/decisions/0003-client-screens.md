# How the screens look and save

Carried over with the base of this repository.

- **"All apps we dev should be dark mode by default with a light mode in the settings/options."** Decided by Josh, 2026-12-22. The app is dark on the website and the iPhone whatever the device is set to, until the member chooses light in Settings.
- **The app is online-only.** Something is saved when the server answers, and a form keeps what was typed until then.
- **A screen reads again every 30 seconds while it is looked at,** and when it is opened or returned to. That is how what one member did shows on another's device. The code is `client/src/ui/use-loaded.ts`.
- **Every colour comes from `client/src/theme/palettes.ts`,** and a test checks that its words can be read in both themes. Three places outside React hold the dark ground too: `client/public/index.html`, and the launch screen and `userInterfaceStyle` in `client/app.json`. A test compares them with the palette.
- **The theme is kept on the device,** not in the household.
