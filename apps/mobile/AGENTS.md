# The iOS app

A shell in React, drawn by SwiftUI through `@expo/ui`. Its logic lives in
`packages/`. `app.config.ts` declares the native project, and nothing under
`ios/` is committed. Run every command from here.

| Command | What it does |
| --- | --- |
| `pnpm ios -- --device "iPhone 18 Pro"` | Build a Debug app, install it, and start Metro |
| `xcrun simctl launch booted dev.vespin.ios -fixture inbox` | Open it on fixtures, reading no server. `-agent <id>`, `-refuseWrites true`, and `-offline true` go after it |
| `xcrun simctl launch booted dev.vespin.ios -authServer stub` | Open it signed out |
| `scripts/simulator-build.sh` | Build a Release app for the simulator, named on its last line |
| `scripts/simulator-bundle.sh <base .app> <output .app>` | Put this checkout's JavaScript into an app already built: a minute, not thirty |
| `scripts/simulator-screenshots.sh [--flows a,b \| --tags a,b] <app> <output> <simulator>...` | Run the Maestro flows, light and dark |
| `scripts/navigation-lane.sh <simulator udid> <output>` | Open a chat, thread, transcript, and task on fixtures, and hold tap to push under 50 ms and tap to content under 100 ms |
| `grep '^tags:' maestro/*.yaml maestro/notification/*.yaml` | List each flow's tags |
| `pnpm export:ios` | Bundle as CI does, catching a module Hermes cannot resolve |

## Where it runs

- A cloud sandbox has no Xcode. Ask the workspace's Mac queue agent for
  screenshots and recordings. Never use another cloud device service.
- On the developer's Mac: one build at a time, `rm -rf ios` once it is shot,
  `xcrun simctl shutdown all` when done, and touch nothing outside the checkout.
- The Mac needs CocoaPods, which refuses a shell whose locale is not UTF-8, and
  Maestro (`brew trust mobile-dev-inc/tap` first).
- Build against the iPhone 18 Pro, the iPhone Duo, and the iPad Pro 11-inch
  (M5). Nothing unfolds the Duo from a command, so check that layout on the iPad.
- A pull request merges on Linux checks alone.

## Building a screen

- Build from the platform's own components: SwiftUI through `@expo/ui`, then the
  Expo SDK, then a widely used library. React Native draws only what SwiftUI has
  no piece for. Where nothing standard does what was asked, ask before building
  a lookalike.
- Layout follows the window, never the device.
- Session replay masks all text and media. Unmask only fixed app words, never a
  member's content, a name, or a secret.
- Index an account's content in Spotlight only while it is signed in, and empty
  the index on sign-out.
- Clear what belongs to an account with `onAccountEnd`, called beside the state
  and loaded by `src/account-stores.ts`. It runs on sign-out and on a switch.
- Every write goes through `useWrite`. What went is silent. What did not says
  why, in place where it can.
- Rows, menus, and words match the desktop panel's.
- Add no hover highlight: iPadOS draws its own, and a second doubles the glass.
- React here is 19.3 and the web's is 19.2, so nothing from `@repo/panel` or
  `@repo/ui` can be drawn. Move a shared view model to a package both import.
- Polyfill what Hermes lacks in `src/host/polyfills.ts` alone.
- Import a module for its effect in `index.ts` when its top level must run at
  launch. Any other waits until its name is first read.

## The share extension

- iOS ends it past a small memory limit. It takes `polyfills-core.ts` alone and
  draws through `@repo/ui-native/share-sheet`. After changing what the page
  loads, measure it with `footprint -p <pid>` beside
  `log stream --predicate 'subsystem == "dev.vespin.ios.share"'`.
- A module it loads that `EXCLUDED_EXPO_MODULES` leaves out kills it.
- It shares the app's token pair. Reread the pair before renewing: presenting a
  rotated refresh token signs the member out.
- Both tokens stay in the shared Keychain items, never in a snapshot, a draft, a
  log, or a notification.

## Maestro flows

Screens have no unit tests. A new one adds steps to a flow, whose `tags` name
the features it covers. Run the flows tagged with what you changed, and `smoke`
for shared UI, navigation, or launch.

- Find a control by its id, and a row or line by its words.
- Branch on the device, never on what is on screen for a moment.
- Close a swiped row, by its action or a tap across from it, before the next
  press. An open row takes that press.
- Never wait or retry around a flake. Wait only where the simulator is slow.
- Maestro reads a swipe's points as it parses the flow, so they cannot come from
  a subflow's `env`.
- No flow can drag, hover, search Spotlight, or hand off between devices. Check
  those, and pasting a rich copy, by hand.
