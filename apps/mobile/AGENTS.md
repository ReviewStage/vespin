# The iOS app

`apps/mobile` is Vespin's iPhone and iPad app: Expo SDK 58 on React Native
0.88, TypeScript, iOS only in v1. It is a shell, as root `AGENTS.md`'s Layout
says: it holds what is specific to iOS and nothing else, its logic lives in
`packages/`, and its screens are written in React but drawn by SwiftUI through
`@expo/ui`. Nothing under `ios/` is committed: `app.config.ts` declares the
whole native project (the bundle identifier `dev.vespin.ios`, the iOS 26
deployment target, the `vespin.dev` associated domain, the `vespin://` scheme),
and `expo prebuild` generates it on every build.

## On the developer's Mac

The app's agents run on the developer's own Mac, which has Xcode 27 and the
simulators; the cloud sandboxes have no Xcode and see the app only through
the Mac queue agent (In a cloud sandbox, below).
Every command here runs from `apps/mobile`.

| Command | What it does |
| --- | --- |
| `pnpm ios -- --device "iPhone 18 Pro"` | Generate `ios/` if it is missing, build a Debug app, install it on that simulator, and start Metro for it |
| `pnpm start` | Metro alone, for a Debug app already installed |
| `xcrun simctl launch booted dev.vespin.ios -fixture inbox` | Launch the installed app on the host's Inbox fixture, as the Maestro flows do, so it reads no server |
| `xcrun simctl launch booted dev.vespin.ios -authServer stub` | Launch it signed out against the stubbed account service, as `maestro/sign-in.yaml` does |
| `xcrun simctl launch booted dev.vespin.ios -fixture inbox -agent 5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5` | Launch it on the Inbox fixture, opened on its invitations agent's page, as `maestro/agent.yaml` does |
| `xcrun simctl launch booted dev.vespin.ios -fixture inbox -refuseWrites true` | Launch it on the Inbox fixture with a task's status and pin refused, as `maestro/failure-notice.yaml` does, to see the failure notice |
| `xcrun simctl launch booted dev.vespin.ios -fixture inbox -holdNotices true` | Launch it on the Inbox fixture with each notice standing until it is pressed or swiped away, never going on its own, as `maestro/undo.yaml` does to press Undo; read only on a fixture run |
| `xcrun simctl launch booted dev.vespin.ios -sentryTest js` | Send Sentry a test report from a live launch (`native` crashes the app instead, sent on the next launch), to check a build's reports arrive symbolicated (`src/crash-reports.ts`); `xcrun devicectl device process launch --device <iPhone> dev.vespin.ios -sentryTest js` does it on a connected iPhone |
| `scripts/simulator-build.sh` | Generate `ios/` and build a Release app for the simulator, its bundle embedded, naming the `.app` on its last line |
| `scripts/simulator-bundle.sh <base .app> <output .app>` | Copy a simulator app built before with this checkout's JavaScript as its bundle and its share extension's, and the images they require, signed ad hoc with the base's entitlements, naming the copy on its last line: a JavaScript change seen in a minute rather than a native build, over a base built from the same native sources, which `pnpm exec fingerprint fingerprint:generate --platform ios` hashes |
| `scripts/simulator-screenshots.sh [--flows inbox,tasks] <app> <output> <simulator>...` | Install that app on each named simulator, pinned to an iOS version by an `@` where named so (`"iPad Pro 11-inch (M5)@26.5"`), run every flow under `maestro/` on it, or only those `--flows` names (`notification` for the notification flow), in the light appearance and the dark, with the screenshots under `<output>/<simulator slug>/<appearance>/`, and shut the simulator down |
| `git diff --name-only origin/main... \| scripts/affected-flows.sh` | Name the flows a change runs, as the pull request's device check chooses them, comma-separated, saying why on standard error |
| `git diff --name-only origin/main... \| scripts/affected-flows.sh --simulators` | Name the simulators those flows run on, as the device check chooses them, saying why on standard error |
| `scripts/ios26-audit.sh <app>` | Fail where a binary of that app imports a SwiftUI, SwiftUICore or UIKit symbol strongly that iOS 26.5 does not export, as the device check's native build does |
| `xcrun simctl io booted screenshot shot.png` | One screenshot of the booted simulator by hand |
| `pnpm export:ios` | Bundle the app with Metro, as CI's Linux job does; it catches a module Hermes cannot resolve |
| `pnpm typecheck`, `pnpm test:vitest` | The TypeScript and the logic tests |
| `pnpm prebuild -- --clean` | Regenerate `ios/` from scratch after an `app.config.ts` change |

The simulators to build against are the iPhone 18 Pro (compact), the iPhone
Duo (iOS 27.1 or later; it boots folded, with a compact outer display), and the
iPad Pro 11-inch (M5) for the regular-width layout the unfolded Duo shows. No
supported command folds or unfolds the Duo simulator: only Device Hub's own
controls do, by hand, so check the unfolded layout on the iPad or by hand.
Name a simulator as `xcrun simctl list devices available` names it; the
screenshot script creates one of that name where none exists.

What the Mac needs once, beyond Xcode:

- **CocoaPods**, `brew install cocoapods`. It refuses a shell whose locale is
  not UTF-8, which an agent's shell is not; the build script sets `LANG`.
- **Maestro**, `brew tap mobile-dev-inc/tap && brew trust mobile-dev-inc/tap
  && brew install mobile-dev-inc/tap/maestro`. It runs on Java 17 or later,
  which the formula brings as Homebrew's keg-only `openjdk`; the screenshot
  script puts it on `JAVA_HOME` where no Java is on the path.

The Mac has little free disk and at most two app agents share it, so keep
your footprint small: one build at a time, `rm -rf ios` once its app has been
installed and shot (the pods and the build together take several gigabytes),
`xcrun simctl shutdown all` when you are done, and a cache you created
(`~/Library/Caches/CocoaPods`, `~/Library/Developer/Xcode/DerivedData`) deleted
with it. Touch nothing of the developer's outside the checkout.

## In a cloud sandbox

A cloud agent has no Xcode. A pull request's own check runs the Maestro
flows its change affects on GitHub's Macs (CI, below), so its screenshots
come from there. Other iOS simulator and device work (native proofs,
recordings, a flow no change of yours selects) goes through the workspace's
Mac queue agent, and waits for it when the Mac is busy or offline. Never use
Revyl or any other cloud device service, and never dispatch
`ios-simulators.yml` from an agent.

## CI

- **Linux** (`.github/workflows/ci.yml`) runs the typecheck, the lint, the
  vitest tests, and `export:ios` on every pull request, through the same turbo
  tasks as every workspace. It is the pull request's only gate.
- **macOS** (`.github/workflows/ios-simulators.yml`, on GitHub's `xcode-27`
  image) runs on every pull request into `main` that touches `apps/mobile`,
  `packages/ui-native`, `packages/brand` (the icon and marks
  `app.config.ts` builds from), `patches` (pnpm's patches to the native
  libraries among others), the workflow, or a package the app bundles
  (`packages/` `agent-runner`, `credentials`, `features`, `gateway`, `host`,
  `runtime`, `settings`, `sync`, `wire`), and by hand, never from an
  agent. A pull request stacked on another's branch runs none until it
  targets `main`, as it does once the one beneath it merges, and is checked
  then. A draft runs none until it is marked ready for review, unless it
  carries the `simulators` label (a mockup not to merge, which is only ever
  looked at), which runs it on the label and each push after. A pull request
  that closes, merges, or goes back to draft cancels its run, but for one
  closed unmerged while in conflict with `main`, for which GitHub sends no
  `pull_request` event (`pull_request_target`, which would, is refused on a
  public repository by GitHub's default Actions policy), and a push by
  a review bot (any bot but `vespin-agent[bot]`, whose pushes are the
  coding agents' work) starts none. A push to `main` runs no flow: it builds
  and keeps the app for pull requests (below), and every flow runs on all
  three simulators each night at 10:17 UTC on `main` (`schedule`), the one
  approved run of every flow, so a flow `main` broke shows there. On
  a pull request it runs only the flows the change affects, which
  `scripts/affected-flows.sh` reads from the changed paths: a changed flow
  runs itself, a changed subflow every flow that runs it, and any other path
  the flows `maestro/affected-flows.json` gives it, or the map's few smoke
  flows where the map leaves it out; past the map's limit, the smoke flows,
  the changed flows, and an even sample of the rest by name up to the
  limit, so a shared subflow still runs flows from across the app. A path the map gives no flows, such as a
  test or this file, runs none. By hand it runs every flow, or those its `flows` input
  names. It generates the native project and builds the Release simulator
  app once, or, where the app's native inputs hash as its base branch's do
  (`fingerprint.config.js`), takes the app that branch built from them and
  puts the checkout's JavaScript into it (`scripts/simulator-bundle.sh`), a
  few minutes in place of some thirty; a push to `main` that touches those
  inputs builds and keeps that app for a 90-day artifact where none of that
  hash is kept yet. A native build is held, before it is kept, against
  what iOS 26.5's SwiftUI, SwiftUICore and UIKit export
  (`scripts/ios26-audit.sh`, from the lists under `scripts/ios26-exports/`),
  and fails, skipping the flows and keeping nothing, where a binary imports
  one of their symbols strongly that iOS 26.5 lacks, since the app would
  stop at launch there. It then runs the flows on the
  simulators the map's `simulators` names, each on iOS 27.2 and pinned to
  its runtime by an `@` after its name (`iPhone 18 Pro@27.2`), which
  `scripts/simulator-screenshots.sh` takes: on a pull request, the iPhone 18
  Pro always, the iPad Pro 11-inch (M5) only where a changed path or a flow
  the change runs is the iPad's (split views, the sidebar, the size class
  and layout code, `ipad-` flows), the iPhone Duo as it boots only where one
  is the Duo's (the fold and the tab rail, `duo-` flows), and all three
  where a native input changed (`patches/`, Swift or Objective-C, a
  podspec, a plist, an entitlement, `app.config.ts`, `simulator-build.sh`,
  an extension's folder, the native assets: what `fingerprint.config.js`
  hashes) or the change is flows and subflows alone, so a flow's fix runs
  on every simulator it may have failed on, as
  `scripts/affected-flows.sh --simulators` reads them; by hand, all three,
  or those its `simulators` input names. A change only the iPad or the Duo
  draws adds its paths to that simulator's in the map. No iOS 26 lane runs
  there: the image has no iOS 26 runtime, and the 26.5 one it downloads has
  failed its first boot, so iOS 26's launches are checked on the Mac mini. Each simulator's flows are split
  into shards of at most 8, each shard a job of its own on its own runner,
  in parallel, and each shard's screenshots are uploaded as an artifact of
  its own, `mobile-screenshots-<simulator slug>-<shard>`, the slug ending in
  its version (`iphone-18-pro-ios-27.2`), kept whether or not the flows
  passed, or ran past their limit.

A pull request merges on the Linux checks alone: its device check is
reported, not required, and device problems also show in the TestFlight
builds. A new screen's flow is added to the map beside the paths it covers,
so a change to them runs it. The check's artifacts are read like this:

```
gh run list --branch <your branch> --workflow "iOS simulators" --limit 1 --json databaseId --jq '.[0].databaseId'
gh run download <run id> --pattern 'mobile-screenshots-*' --dir /tmp/mobile-screenshots
```

Each simulator's pictures, in each appearance, are under
`/tmp/mobile-screenshots/mobile-screenshots-<slug>-<shard>/<light|dark>/debug/<flow>/takeScreenshot/`,
in whichever of its shards ran the flow,
named as the flow's `takeScreenshot` steps name them; a failed step's own
screenshot is under `debug/<flow>/screenshots/` beside them, with the screen's
tree at that step under `debug/<flow>/screen-hierarchy/` and Maestro's log
under `debug/<flow>/logs/`, beside the simulator's own logs for a flow that
failed; a passed flow's are deleted, since they made the artifact too large
to upload in time. Where the app's main thread left one of XCTest's queries
unanswered for 30 seconds, every thread of the app was sampled once for
that flow, kept as `debug/<flow>/logs/main-thread-busy-sample.txt` whether
the flow passed or not, and counted in the job's summary. A failed flow is not run again, so a pass is a
pass, but for one whose failed step read SpringBoard's app switcher
(`SBSwitcherWindow`) as the screen rather than the app: the script
reboots the simulator and runs those once more, under
`<light|dark>/rerun/`, since such a flow never reached the app. Likewise
a suite whose Maestro hung (its log five minutes quiet, "Device became
unreachable", or one flow past 45 minutes) is stopped, the simulator
rebooted, and the flow it hung in run once more with every flow it never
reached, under `<light|dark>/after-hang/`; a second hang fails. Each rerun is
counted in the job's summary. Every other wait is bounded too, so a wedged
simulator fails in minutes, naming what it waited on, rather than at the
step's limit hours later: each `xcrun simctl` call but the log stream, and
the applesimutils call, stops after ten minutes, and the warm-ups and the
notification flow are watched as the suite is, a Maestro that never writes
its log counting as quiet. The notification flow, whose push Maestro cannot
send, runs apart: the script installs the app afresh, lets it notify through
the applesimutils Maestro installs (Maestro's own `permissions` cannot grant
notifications), runs `maestro/notification/background.yaml`, pushes
`ask.apns` with `xcrun simctl push`, and runs `open.yaml`; then does the
same from a fresh install for `manager.apns`, a Manager's thread on no
task, with `open-manager.yaml`, its output under
`<light|dark>/notification/`. Before the flows, as it readies each simulator, the script
answers the system's "Open in “Vespin”?" once through
`maestro/warm/link-consent.yaml`, since only a simulator's first link draws
it, and the link it was asked for reached the app 22 seconds to over a
minute after Open, while every later link lands in a second or two.

## The host

The app runs the shared client host in its own process, as the web app runs
it in a tab (`apps/web/src/app/web-host.ts`): `src/host/compose-mobile.ts`
is `composeWeb`'s twin, started once by the app's one runtime edge
(`src/host/mobile-runtime.ts`) over the device's seams
(`src/host/device-seams.ts`): the settings file under the app's Documents
through `expo-file-system`, ids from `expo-crypto`, the relay socket over
React Native's `WebSocket` with the bearer header, and the service at
`https://vespin.dev` unless `EXPO_PUBLIC_SERVICE_ORIGIN` names a Preview at
build time. The screens read the document as the panel does, with
`useQuery({ ...appStateQuery, select })` (`src/host/app-state-query.ts`) and
the selects of `@repo/host/app-state-reads`, and send acts on the host's act
port, served in-process over `@repo/host/act-port`'s `in-process-channel.ts` in place of a
`MessageChannel`.

The account is the desktop's OAuth source signed in as the `ios` client
(`OAUTH_ACCOUNT_CLIENT.IOS`), whose bearer every v1 write and the socket
take, so no session is handed off. Its consent is the system's
authentication session (`src/host/auth-session.ts`, under
`@repo/credentials`' `authSessionConsent`), which catches the sign-in's
HTTPS callback on `vespin.dev` through the `webcredentials:` associated
domain, and its tokens are kept in the Keychain itself
(`src/host/keychain-tokens.ts`). The
root layout stands the tabs and Settings behind the account and the
sign-in screen in front of them otherwise. A `vespin.dev` link the app
draws is routed by `src/app/+native-intent.tsx` through
`@repo/features/ios-app-links`, the same list the host's association file
claims for the app; any other opens in Safari. A page another device hands
off as its browser would, such as the Mac app's, reaches the app for any
page of the host, since `activitycontinuation` claims the whole domain, and
the same routing sends one the app doesn't draw on to Safari.

A `-fixture <profile>` launch argument (`src/host/launch-arguments.ts`)
stands the host on the desktop's synthetic data instead of the service, the
Inbox profile's threads and the tasks holding them among it
(`@repo/host/fixture-inbox`), the acts the profile stages, such as a mark,
a thread's file read, a reply or a resolve, an agent's message, queue
change, Stop, change of model, permission mode, or MCP servers, rename, pin,
or archive, its task's skills, or a New agent start or a quick add, answered by the fixture,
the models and repositories those sheets pick among staged, the
migration's approval unanswered so a flow sees an answer standing Not delivered
(`fixtureActs` in `src/host/fixture-host.ts`), which is how the Maestro
flows run with no server. A change to one of the fixture agent's pull
requests is taken as GitHub would take it and moves it on the document,
merged, out of the queue, closed, reopened, or a draft
(`pullRequestPartsAppState`), so a flow sees its press land. A `-authServer stub` launch argument
instead signs in against an account service the app answers itself
(`src/host/stub-auth-server.ts`), whose authorization page grants at once,
which is how `maestro/sign-in.yaml` signs in, relaunches signed in, and
signs out. A `-agent <id>` launch argument opens the app on
that agent's page, as `maestro/agent.yaml` reaches the Inbox fixture's
invitations agent, whose transcript the fixture holds, and `-pullRequest
<number>` beside it opens that agent's pull request on its own screen, as
`maestro/pull-request.yaml` reaches the fixture's failing and queued ones. What Hermes lacks of the web platform
the host stands on is polyfilled in one place, `src/host/polyfills.ts`, each
with a line on why; Shiki stays out of the app, and a fenced block is drawn
plain.

## The Live Activity

The member's running agents stand in one Live Activity, which the service
starts, updates, and ends by push (`@repo/features/live-activity-wire`).
`app.config.ts` adds the widget extension that draws it as a native target,
as it adds the Notification Service Extension: its Swift is under
`live-activity/`, the presentations with a preview each. The agents'
activity holds no control: its rows are the title and the turn's time, and
a tap opens the app, as iOS opens it on any activity. A voice call's
activity has buttons, whose `LiveActivityIntent` iOS runs in the app's
process, so the app builds it too. The app's own native module, autolinked
from `modules/live-activity/`, holds the activity's attributes, which the
widget builds as well, since ActivityKit matches the two by the type's
name, and hands the app's JavaScript the tokens and an activity's end
(`src/live-activity/`). Xcode's canvas draws the previews; on a simulator,
`-liveActivity true` beside `-fixture inbox` starts an activity of the
fixture's own, which `maestro/live-activity.yaml` shoots.

## The Inbox widget

The same widget extension draws the Inbox widget (`live-activity/InboxWidget.swift`)
on the Home Screen (small, medium) and the Lock Screen (circular,
rectangular, inline): how many threads wait on the member in the chosen
workspace, and the newest three. It has no account and no network, so it
draws a snapshot the app keeps in the App Group (`APP_GROUP` in
`app.config.ts`, read through `src/app-group.ts`): what goes into it is
`@repo/features/inbox-widget-model`'s, the app writes it as its Inbox moves
and removes it on a sign-out (`src/inbox-widget/`), and asks WidgetKit to draw
again through the Live Activity module's `reloadInboxWidget`. While the app
is closed, the Notification Service Extension moves it by each alert, and
the background task by each settled thread's push; a push's badge counts the
whole account, so it is taken as the count only where the account has one
workspace. Xcode's canvas draws each size's preview; on a simulator, add the
widget by hand from the Home Screen's edit mode.

## The agents widget

The same widget extension draws the agents widget (`live-activity/AgentsWidget.swift`)
on the Home Screen (small, medium): what the agents Live Activity shows, through
its own rows. Small draws the count, the top Manager and its agents, and what
needs you. Medium draws the Lock Screen's header and rows, with leftover rows
nesting the top Manager's agents under it. A row opens that agent, "N need you"
opens the Inbox, and anywhere else opens the Agents tab. It draws a snapshot in
the App Group (`agents-widget.json`, `modules/live-activity/ios/AgentsWidgetSnapshot.swift`):
the agents activity's content state, which the app's Live Activity module writes
from the standing activity whenever the app runs (at launch, coming to the front, on
each of the activity's updates and state changes) and removes on a sign-out; with no
file it draws "No agents working". A Live Activity's push never wakes the app, so
the service also sends each phone a background push of that state
(`packages/service/src/push/live-activities.ts`, kind `agents`), which the app's
background push task hands the module's `keepAgentsWidget`, which writes it only while
a member is signed in on the phone. It goes out at once on a phone's first, after each
launch (the launch's push-to-start token sends it again whether or not it changed),
when what needs you changes, or when agents start or all stop (at most one a minute),
and otherwise at most once every 20 minutes, to stay inside Apple's budget for
background pushes. A phone set never to notify gets none. Xcode's canvas draws
each size's preview; on a simulator, add the widget by hand from the Home Screen's
edit mode.

## Handoff and Spotlight

Each thread, task, agent, and pull request screen advertises an
`NSUserActivity` of the app's own type (`dev.vespin.viewing`, declared in
`app.config.ts`'s `NSUserActivityTypes`) while it is the one in front, with
its title and its vespin.dev page, so Handoff offers it on the member's other
devices (`useScreenActivity`, `src/system-activity/`). While an account is
signed in, the chosen workspace's tasks and Inbox threads stand in the app's
own Core Spotlight index, each named by its vespin.dev link, built only while
the app is out of front (`src/system-activity/spotlight-index.tsx`), and
emptied on sign-out. What is built from the document, the activities, the items, and the
route a continued activity or a tapped item opens, is
`@repo/features/ios-system-activity`; the app's native module, autolinked
from `modules/system-activity/`, sets the activity, writes the index, and
hands a continued activity or a tapped item to JavaScript, which opens it
through the routing a link takes. Spotlight is checked on a device, not by
a flow, because searchd on the iOS 27 simulator answers no query; Handoff
shows only between real devices.

## The native interactions module

What `@expo/ui` has no modifier for, drag and drop and a row's menu built from data, is the app's own native module, autolinked from
`modules/native-interactions/`: its Swift registers each modifier with
`@expo/ui`'s registry (`ViewModifierRegistry`) as the module is made, and
`@repo/ui-native` hands them to its views (`src/interactions.ts`), so no
screen names one. A row drags out as its vespin.dev link, a task's onto a
group's header in the Tasks list, or onto Pinned or a section in the iPad's sidebar, moves it there, and pictures dropped on
an agent's composer or a sheet that starts work are kept as JPEGs and
attached. A list hands its scroll view to the native stack's bar
(`stackScrollEdge`), which UIKit never finds inside a `Host`'s hosting
controller, so a tab root's large title collapses as the list scrolls and a
search field standing in a page's bar stands over its scroll edge; every other vertical scroll of SwiftUI's draws through `@repo/ui-native`'s `Scroll`, whose `bar` says whether the bar follows it (`SCROLL_BAR.FOLLOWS` for a page's own, `APART` in a sheet or inside another), which `vespin/scroll-names-bar` holds, and `maestro/large-titles.yaml` scrolls each tab root that lists enough to collapse its title (STAG-6580). A row's long press menu, its preview, and its swipes are SwiftUI's own,
built from the JSON tree the row hands over (`RowMenu.swift`), its menu
and preview read only as a long press opens them, so a list's rows hold
none of their views. A row's time ("5m") is said and moved on by
SwiftUI's own minute timeline (`RowTime.swift`), in `@repo/features/time-format`'s
words, as are the times in its preview, so no row draws again in JavaScript as
the minute turns. A view handed a modifier the build does not register draws as it
would without it. A pointer's hover is the system's own on each button, with
none added, since an added highlight drew a second platter of glass over a
button's own on iPadOS 26. No Maestro flow can drag or hover, so these are
checked by hand on an iPad with a trackpad.

## The pill field module

`@repo/ui-native`'s `PillField` draws mentions and files' markers as pills
inside the words, as the desktop's box draws its chips, while its value stays
the Markdown the wire carries. It is the app's own native module, autolinked
from `modules/pill-field/`: UIKit's text view on TextKit 2, each pill an
attachment whose view is the chip. The Swift reads no Markdown: JavaScript
hands it the words as runs (`@repo/features/pill-words`), each pill with the
Markdown it is written back as, its words and glyph (`pill-look.ts`), and it
writes the Markdown back with each pill's in its place. Its scratch page,
`-pillField true` beside `-fixture inbox`, is what `maestro/pill-field.yaml`
shoots; the composers and the description editor move onto it one surface at
a time.

## The rich copy module

A draft's Copy message puts one pasteboard item holding the body's HTML, the
rich text the system reads from it, and the plain words beside it, a link's
address after its label, as the desktop writes them (`src/keeping.ts`). That
item is the app's own native module, autolinked from
`modules/rich-pasteboard/`, since expo-clipboard takes the plain words from
the system's reading of the HTML, which drops each link's address. A build
without the module copies through expo-clipboard. Pasting into Messages
(plain) and Slack or Mail (rich) is checked by hand on a device.

## The share extension

Vespin stands in the system's share sheet for text, a web link and up to
four pictures: a share extension `app.config.ts` adds beside the other two,
whose sheet is the app's own share page (`src/share/share-page.tsx`), drawn
by React Native from the extension's own JavaScript entry, `share.ts`. Xcode
bundles that entry into the extension as `share.jsbundle` (Hermes bytecode,
named apart from the app's `main.jsbundle`), in Debug too, since a share
sheet has no Metro to reach. Its Swift, under `share-extension/`, hosts the
page through Expo's React Native factory under the system's own bar (the
title, the search field stacked under it, the close button), reads what was
shared, and is the page's host behind the extension's own module
(`modules/share-extension/`, which the Podfile links into the extension and
leaves out of the app). The extension's Podfile target links Expo's modules
but those the app alone stands on (`EXCLUDED_EXPO_MODULES`: notifications,
background tasks, the database, the Live Activity, calls, updates and the
rest) and only the community modules the page's components load
(`COMMUNITY_MODULES`); a module the page comes to load, which the build
leaves out, kills the extension as its JavaScript first reaches it, so a
change to what the page imports is checked against that list. A share
extension is held to a small memory, so its polyfills are
`src/host/polyfills-core.ts` (no dates, whose zone data is the heaviest),
and the page draws through `@repo/ui-native/share-sheet` alone. Both
bundles load lazily (`metro.config.js`): each module runs as it is first
used (`inlineRequires`) rather than as its importer loads, and `effect`'s
barrel loads each of its modules as it is first read. A module whose
top-level work must start at launch (a listener, an observer, a handler) is
imported for its effect in `index.ts`, since a module imported for a name
runs only when that name is first read, and so does one a file imports both
for its effect and for a name.

The page runs with no host. It reads the snapshot the app writes into their
App Group as it leaves the front (`src/share-sheet.tsx`, through `src/app-group.ts`,
decoded by `@repo/features/ios-share-wire`'s `shareSnapshotRead`): the
account, where its calls go, and where a share may go in the workspace the
phone works in: the reader's Chief of Staff first, then the places last
worked in. What was shared
lands in its field as pills (`@repo/features/ios-share-extension`'s
`sharedField`): the words, the link as its chip, and each picture, which
the Swift writes as a JPEG within the service's bounds
(`share-extension/SharedItems.swift`). Send sends each place ticked the
write its own composer makes (`@repo/features/ios-share-send`), through the
hosted clients the app's acts call, named as the app is, under the
account's current access token. The token is read only there, only as the
page sends, through `ShareToken.swift`, which reads an expired token as
none: the app keeps it in one Keychain item it and the extension alone share
(`modules/share-token/`, written through `@repo/host`'s
`issued-token-account-source.ts` on every sign-in and renewal and deleted on
sign-out; the Keychain group is each target's `VespinShareKeychainGroup`),
and it never enters the snapshot, a draft, a log, or a notification. The
account's token pair, its refresh token with it, is kept in a second item
of that group (`src/host/keychain-tokens.ts`), shared with the extension
alone: where no current token stands, the page renews the pair itself as
the `ios` client (`@repo/credentials/vault-tokens`), writes the rotated pair
and its token back before it sends, only over a pair that still stands, and
posts a Darwin notice the app hears, as it hears its own return to the
front, by reading its pair from the Keychain again
(`TokenVault.changedElsewhere`), since a rotated refresh token presented
after the service's minute of grace revokes the sign-in. Where
any place did not take it, or no token stood, the page
keeps the share as a draft in the group naming the places it did not reach,
its pictures as JPEGs beside it under fixed names
(`SHARE_DRAFT_PICTURE_FILES`), and the app opens the share page again on it
(`/share`) the next time it comes forward, since no public API lets an
extension bring its app forward. Every file the app and its
extensions share goes through `src/app-group.ts`, flat JSON at the group's
root but for those pictures, and each Swift target reads the group from its
Info.plist's `VespinAppGroup`.

The extension logs its own peak memory and cold start (process start to the
page's first frame) to the subsystem `dev.vespin.ios.share` as public
numbers and nothing else (`share-extension/ShareGate.swift`); read them with
`log stream --predicate 'subsystem == "dev.vespin.ios.share"'` beside
`footprint -p` on its pid. iOS ends a share extension past its memory limit,
so a change to what the page loads is measured there before it ships.
`scripts/simulator-bundle.sh` rebundles the extension with the app, so a
change to its JavaScript needs no native build over a base that already has
it, and `maestro/share-extension.yaml` shares a picture from Photos into it.

## Tests

Logic is tested with vitest, under `src/**/*.test.ts`, as root `AGENTS.md`'s
Testing section says. Screens are not unit-tested: each is checked by a Maestro
flow under `maestro/` that drives the simulator and takes a screenshot. A new screen adds its steps to a flow, or a flow of its own, and a
pull request with UI shows its screenshots to the developer in a thread.

A flow is written one way throughout:

- **A control is found by its id** where it has one (`workspace-switcher`,
  `composer-field`), and a row or a line by its words. A tab is opened
  through `maestro/subflows/tab.yaml`, by its id (`inbox-tab`, `tasks-tab`,
  `search-tab`), since a list's title and a back button share its name; an
  iPad stands no tabs, so `simulator-screenshots.sh` passes
  `FLOATING_TABS=true` there and the place is its sidebar's row, found by
  its words beside the row's kind (`place-row`), the sidebar shown first
  where it is hidden (`show-sidebar.yaml`), as a reader picks it; the
  workspace switcher, which heads that sidebar, is opened through
  `switcher.yaml` the same way. A flow chooses its way by the device it
  runs on, never by what is on screen a moment.
- **A repeated step is a subflow** under `maestro/subflows/`, run with
  `runFlow` and its `env`: `open-row.yaml` and `row-menu.yaml` scroll to a
  row (`to-row.yaml`, which draws an iPad's list column itself), move it clear of the tab bar (`clear-of-tabs.yaml`), and let the list
  settle before its tap or long press, `full-sheet.yaml` draws a half-height
  sheet up to its full height, `lower-keyboard.yaml` lowers the keyboard by a
  drag on a sheet's page, where Maestro's hideKeyboard fails, `scroll-to.yaml`
  centers an element on a page, so neither a bar nor the reply box covers
  it, or with `ABOVE` scrolls it above a control, for an element at a list's
  end, which no scroll can center, or with `BELOW` scrolls up in short slow
  steps until it stands clear under the bar, for a page whose floating
  controls a centering swipe can leave it under, `tab.yaml` opens a tab,
  going back from a pushed page first, `bar-act.yaml` reaches a page's
  main act, such as a thread's Resolve or an agent's Pin, in a regular
  window's bar or a compact window's ⋯, and `dismiss.yaml` closes a menu by a tap off it. Each launch
  waits up to half a minute for its first words, since a loaded runner's
  cold launch has drawn them after Maestro's own wait. Maestro reads a swipe's points as the flow is parsed, so a
  swipe's points are never a subflow's `env`.
- **A swipe is closed before the next press**, by pressing its action or a
  tap on the row across from it, since a row left open takes the next press
  on the list only to close itself; a tap off the list, on a bar, leaves it
  open.
- **No step waits or retries around a flake.** A step that fails now and
  then has a cause to find; a wait stays only where the simulator itself is
  slow, a cold launch or a system picker, with why beside it.
- **A launch argument's value is quoted** (`refuseWrites: "true"`), since
  Maestro hands a YAML boolean to the app without its dash, and iOS never
  reads it.

## Conventions

- **Native components only.** The tab bar is expo-router's `NativeTabs`, a
  screen stack is its native `Stack` with the system's headers, search, and
  toolbars, and everything else, glass included (`glassEffect` and the
  `glass` button style, through `@repo/ui-native`), is `@expo/ui`.
  Never a tab bar or header drawn in JavaScript, never a hand-drawn copy of
  glass, and never a DOM component (`'use dom'`).
- **Standard first.** Build every screen and behavior from the platform's
  own components first: SwiftUI and UIKit through `@expo/ui`, the Expo SDK,
  then a widely used React Native library. Never hand-build a lookalike of
  what the system already ships (a sidebar, panel, toggle, cache, or
  pipeline that imitates it). A custom piece is allowed only where the
  standard one measurably can't do the job, and its PR says which standard
  component it replaces and why. If no standard component does what was
  asked, ask before building one.
- **SwiftUI first.** A screen is drawn by SwiftUI through `@expo/ui` (`Host`,
  `List`, `Section`, `Form`, `NavigationSplitView`, and the rest), the
  developer's choice of Nov 8, 2026. A React Native view draws only what
  SwiftUI has no piece for: message markdown and the agent transcript.
  The transcript is the app's one React Native list (`AgentTranscript`), lazy
  and anchored at its newest row, and a page an agent showed is its one web
  view (`SealedPage`, through `react-native-webview`), handed the page's HTML
  with no network and no navigation.
- **Every control comes from `@repo/ui-native`**, the app's design system
  (`packages/ui-native/AGENTS.md`), as the web's come from `@repo/ui`. A
  screen composes its components and never imports `@expo/ui`, which lint
  refuses (`vespin/no-raw-press-outside-ui-native`); the app still declares
  it, since Expo links a native module from the app's own dependencies.
- **The app is a shell.** A module whose imports name no Expo, React Native,
  or expo-router API is logic and belongs in a package. A relative import ends
  in `.js`, as the packages' do (`scripts/repository-checks.sh` holds it), and
  `metro.config.js` reads it as the `.ts` beside it, as it reads a workspace
  package's `exports`.
- **Layout follows the window, never the device.** `useWindowSizeClass` reads
  the window's width into a compact or regular size class. A compact window
  keeps the system's tab bar with stack navigation. A regular one, whether
  it is an iPad's, the unfolded iPhone Duo's, or a Split View pane, stands
  list and detail side by side in `NavigationSplitView`. No bar holds a
  compose button: work starts through the reader's Chief of Staff, whose
  chat ⌘N, the Home Screen's quick action, Siri, the widget, and the share
  sheet open (`src/agents/chief-ask.ts`), as the desktop's ⌘N does.
  The tab bar is `sidebarAdaptable`, so a regular window stands iPadOS's
  own tab sidebar beside each tab's list and detail, as Apple's tab
  guidance has it, and the Tasks list draws Pinned, Following, and the
  member's sections as groups atop its list. Settings opens from the
  switcher's menu and ⌘,. Whether the list stands beside its detail is one
  answer every tab shares (`src/sidebar-shown.ts`).
- **Words match the panel's**: Inbox, Tasks, Mark done, ask, and
  `docs/DESIGN.md`'s copy rules.
- **Every write goes through `useWrite`** (`src/use-write.ts`). What went
  is silent but for its buzz, as iOS's own apps are, and what did not says
  why: in place where the screen holds the words it came from (a send, an
  answer, a start, a pull request's change), and otherwise in `@repo/ui-native`'s
  one failure notice, with Try again, in the panel's own words for the
  refusal. While the service cannot be reached, a write that got no answer
  says so once for the stretch rather than once each. An alert stands only
  where the person must decide, such as Mark done stopping a working agent
  (`ConfirmAsk`). A read on open or a follow nobody pressed for goes quietly.
- **React 19.3** comes through the `mobile` pnpm catalog, since React Native
  0.88 is compiled against it, while the web and desktop apps stand on the
  default catalog's 19.2. A React module from `@repo/panel` or `@repo/ui`
  cannot be drawn here until the default catalog moves to 19.3; a DOM-free
  hook or view model the app needs moves behind a door both can import.
