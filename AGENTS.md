# Agent guide

Vespin is a macOS Electron app, with a web app and an iOS app beside it, for
working through a task with coding agents.

## Commands

| Command | What it does |
| --- | --- |
| `./scripts/bootstrap.sh` | Install pinned workspace dependencies |
| `./scripts/check.sh` | Every portable check: for a release, a broad refactor, or on request |
| `./scripts/run.sh` | Run the desktop app against live sessions (`--fixture smoke`, `--keep-running`, `--instance <name>`, `--preview`) |
| `pnpm see <profile>` | Drive the web fixture in a sandbox or Mac (`--list`, `--stage`, `--step`, `--video`) and write PNG, a11y, and console output under `artifacts/see/` |
| `pnpm test:e2e` | Run the Playwright web user-journey tests in Chromium against seeded fixtures |
| `./scripts/evidence.sh` | Write the fixture PNG under `artifacts/` |
| `pnpm release:macos` | Local signed, notarized DMG, zip, and update manifest |
| `pnpm lint:fix` | Formatting and safe lint fixes |
| `pnpm --filter @repo/mobile ios -- --device "iPhone 18 Pro"` | Run the iOS app on a simulator, from a Mac with Xcode (`apps/mobile/AGENTS.md`) |

CI runs the portable check on Linux, and `ios-simulators.yml` every iOS flow
nightly on `main`; a PR's iOS flows run on the Mac mini, and nothing tests the
desktop app on a Mac. No push builds a Vercel
Preview (`vercel deploy`). Releases are dated in America/New_York
(`.github/RELEASE.md`).

Locally, run `pnpm exec vitest run <path>` on the tests you touched,
`pnpm exec biome check <path>` on the files you changed, and
`pnpm --filter <package> typecheck`; CI runs every other check in parallel.

## Layout

Application logic lives in `packages/`; an app holds only what is specific to
its platform or deployment (Electron processes, page roots, Vercel routes,
build scripts). The panel every client mounts is `packages/panel`, the hosted
service `packages/service`, its contract and clients `packages/features`, and
wire values `packages/wire`. A `.ts` module or component that imports no app
module and no platform library (`electron`, `react-dom`, the DOM, `@vercel/*`)
is logic and belongs in a package, unless it is an entry, a runtime edge, or
deployment or test support.

Controls and shared UI shapes live in `packages/ui` (DOM) and
`packages/ui-native` (iOS, wrapping `@expo/ui`'s SwiftUI). Product-domain and
marketing components may live outside them, but compose their controls and
never hand-build one. A missing control or variant is added there.

`pnpm lint` fails on any disable comment or config change that weakens these
(`tools/oxlint/vespin/press-guard-check.ts`):

- `[check: vespin/no-raw-press-outside-ui]`, `[check: vespin/no-raw-press-outside-ui-native]`:
  no raw control, pressable role, or press handler outside the UI packages.
- `[check: vespin/skeleton-through-components]` A loading skeleton draws
  through its loaded state's components, in a component named `*Skeleton`.
- `[check: vespin/row-behavior-in-row]` A row's menu, rename, selection, and
  states live in its row component (`TaskListRow`, `AgentListRow`).
- `[check: vespin/no-shortcut-flag]` A menu shows a shortcut exactly where
  pressing it acts on the menu's subject (`useShortcutTarget`).

## Never

- Never let a credential or account secret reach a Gateway answer or event, a
  counted event, a trace, a log line, an error report, or a fixture.
  `[check: scripts/repository-checks.sh]` refuses a tracked literal shaped like
  a provider's credential; nothing else scans for secrets.
- Member content (messages, command and tool output, integration results,
  Slack messages, webhook bodies) may reach the agent it is for, its model,
  transcript and traces, members who can open its task, and, for a Manager's
  messages in a Slack thread, that channel's readers; never a counted event or
  a fixture. Captures of a member's Mac never reach a trace.
- A member's message that links to a Vespin chat or thread message keeps a
  copy of that message's author, time, words, and the name of its chat or
  thread, as the sender could read it, for anyone who can read the member's
  message, unless the sender chose Only show link. A link to a private Manager's
  message keeps that copy only inside the same private Manager.
- Stored files are shown only to those who can open what they belong to, and
  become unreachable once it is deleted. Saved secrets are sealed at rest.
  Disconnecting a Google account purges its results, as Google requires.
- Sentry runs with default data collection, minus model inputs and outputs and
  request bodies, so what an error or log line says can reach it.
- `PRIVACY.md` names categories, never features. Change it when, and only
  when, a change adds a kind of data, a recipient (a third party, or an
  audience such as anyone with a link), or a retention it does not already
  cover; a feature inside a category it names leaves it alone. Edit a
  sentence before adding one. `[check: scripts/repository-checks.sh]` holds
  it to 2,000 words.
- Session replay (`packages/panel/src/session-replay.ts`) records app chrome
  and names, and masks inputs, code (`pre`, `code`), media/canvases, and any
  user content or secrets wrapped in `@repo/ui`'s `ReplayPrivate` (inherited
  across shadow roots). Wrap any new surface showing user content or secrets
  in `ReplayPrivate`.
- The iOS app's replay (`apps/mobile/src/session-replay.ts`) masks all text
  and media by default and unmasks only static app chrome (never member
  content, names, or secrets); inputs and secrets also wear
  `@repo/ui-native`'s `ReplayPrivate` or `replayPrivate()`.
- PR media goes to the public Vercel Blob store for a public repository and to
  the `pr-assets` branch for a private one, and shows only fixture or test data:
  never a transcript, customer data, a credential, or a member's screen.
- Never add to this file (`AGENTS.md`, which `CLAUDE.md` links to) unless the
  user explicitly approved the addition. Keep entries in AGENTS.md and
  PRIVACY.md to 1–2 plain sentences by category or invariant — never
  exhaustive lists of screens, fields, or internal mechanics.

## Breaking the hosted wire

The service deploys on merge, but clients ship on their own releases and stay
installed for weeks. A change a released client cannot read takes three steps:

1. Clients read the old and new shapes and send the next `HOSTED_API_VERSION`
   (`packages/features/src/client-identity.ts`); the service still serves the
   old shape.
2. Every client is released from a commit after step 1.
3. The service drops the old shape and raises `HOSTED_API_FLOOR`
   (`packages/service/src/orpc/handler.ts`).

Adding a value to a closed set is not a shape change: clients read closed
sets through `@repo/wire`'s tolerant readers (`lenient-read.ts`); gate the
value on `HOSTED_API_VERSION` where an older build would draw its fallback
wrongly. `[check: scripts/repository-checks.sh]` refuses a strict closed set
beyond `strict-read-sets.json`'s baseline, and a floor past what the newest
`v*`, `host-v*`, `cli-v*`, or `ios-v*` tag sends. `[review]` Before step 3,
confirm each release is published and a TestFlight build from after step 1
is with testers; a dispatched iOS release has no tag for the check to read.
`[review]` A floor raise keeps the below-floor 503 for queued writes from
builds before API 27 (`handler.ts`); dropping it loses their offline writes.

## Testing

Write a test only where it catches a regression nothing else would.
`[check: …]` marks a rule a check enforces, `[review]` one reviewers hold.

- `[review]` Run the test files you touched (`pnpm exec vitest run <path>`);
  CI runs the rest. Say in the PR what you ran.
- `[review]` Name the regression first; extend an existing test before adding
  one. A bug fix comes with the one test that fails without it.
- `[review]` Test behavior seen through the public export, with expected values
  from the requirement; never private state, call counts, or markup shape.
- `[check: vespin/no-source-read-in-test]` A rule about source text is a lint
  rule in `tools/oxlint/vespin/`, never a test that reads source files.
- `[check: vespin/no-node-test]` Tests run on vitest, never `node:test`.
  `[review]` Assert with its `expect`, not `node:assert`.
- `[review]` A test owns its world: a temp directory (`temporaryDirectory`), its
  own database (`getTestDB()`), and `TestClock`; never the network, a live
  provider, or real time. Effect tests use `it.effect` and `TestClock.adjust`.
- `[check: packages/wire/src/testing/file-time-cap.ts]` A test file finishes
  within 90 s on CI; a single test in about a second.
- `[check: no-module-mocking]` Never `vi.mock` a module; use a seam or `vi.spyOn`.
- `[review]` A query over account rows is covered by a test that one user
  cannot read another's, in the model's tests or the
  `packages/database/src/models/__tests__/isolation-*.test.ts` suites.
- `[check: vespin/no-focused-or-skipped-test]` Never weaken a test to pass
  it. Goldens are rewritten only with `APP_UPDATE_FIXTURES=1`.
- `[check: scripts/repository-checks.sh]` Every `vitest.config.ts` is listed.

## Code style

Full rules in `docs/STYLE.md`.

- Before writing Effect code, read `node_modules/effect/AGENTS.md` completely,
  and search `node_modules/effect/src` for anything it doesn't cover.
- `[check: scripts/repository-checks.sh]` American English, except stored
  values and names an outside API owns.
- `[check: vespin/no-comments]` No comments, except those a tool reads
  (`tools/strip-comments/src/rules.ts`), such as `// SAFETY:` above an `as`.
- UI uses `@repo/ui`'s components and `--ui-*` tokens (`packages/ui/README.md`):
  no literal colors or sizes, no `className` on its controls.
- No stringly typed value sets: use `as const` SCREAMING_SNAKE_CASE objects.
  Never build a key by concatenating identifiers; nest maps instead.

## Commits and merging

Commits and PR titles follow Conventional Commits 1.0.0; branches follow
Conventional Branch 1.1.0. Open PRs ready for review and merge with
`gh pr merge --auto`. Rebase onto `main` only for a conflict, a change the
work needs, or a restack; the merge queue tests against the latest `main`.
