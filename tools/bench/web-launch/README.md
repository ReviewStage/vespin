# The web launch bench

`run.ts` times the web app's relaunch over a store an earlier launch filled:
from the kept store opening to the task list first said drawn
(`listed: true` on the tasks view, the moment `keptDrawn` lets the list
stand). It is a tool, not a test: nothing is asserted and no CI job runs it.

It does not sign in or draw the panel. It builds a page (`page/`) that runs
the host's own pieces the way `apps/web/src/app/web-host.ts` composes them,
in headless Chromium, as a production build:

- the web's local store (`webLocalStore`) over OPFS, with the stored kinds in
  SQLite in the OPFS worker (`@tanstack/browser-db-sqlite-persistence`);
- the entity pool and the sync switches with only `sync-tasks` on, so the
  other families' kinds are retired at open as a real account's are, and the
  first-opened kinds are warmed;
- the tasks and workspaces composers over a fake service that never answers
  during the launch, so the list draws from what was kept.

The fill (`phase=fill`) lists `--tasks` tasks and `--agents` agents through
the same composers and quits, on a profile kept as the template. Each launch
copies the template to a fresh profile and starts a new browser on it, so
every launch is a relaunch onto the same disk.

```sh
pnpm --filter @repo/bench web-launch -- --runs 20
pnpm --filter @repo/bench web-launch -- --tasks 3240 --agents 4831 --runs 20
```

- **`--build label=<worktree>`:** a checkout to build the page from (a path
  relative to this repository's root, or absolute), after
  `./scripts/bootstrap.sh` there, named as often as needed; with none, it
  times this checkout as `here`. The checkout must hold this bench itself, so
  a commit from before it can only be compared by bringing the bench to it.
  A label is letters, digits, `_` and `-`. Launches interleave across builds, so a
  sandbox that slows down weighs on each alike.
- **`--housekeeping label=early`:** starts what the store does at a relaunch
  (retiring switched-off kinds, settling claims, sizing, warming the
  first-opened kinds) as soon as the store opens, as the host did before it
  held them until the kept task list stood (`tasks.listLaid`), which is what a
  build does with none named. `pool-after-list` holds the entity pool's own
  first-draw work until then too. Name one checkout under two labels to
  compare them:
  `--build early=. --build after=. --housekeeping early=early`.
- **`--work <dir>`:** where builds, filled profiles, and runs go (a
  `web-launch` folder in the temporary directory by default), cleared and
  rewritten each run, so two runs at once each need their own.
- **`--page label=<query>`:** adds to that build's page address;
  `boot=<ms>` waits that long between building the store, which starts
  the early open of the account kept last, and relaunching it, as the
  panel's boot does before the host asks for the store; and `blocks` times
  the page's main thread from the store opening until the task list has not
  changed for a second: the longest gap between two back-to-back
  macrotasks, up to the draw and up to the list's last change, and when
  that last change came. A gap bounds the longest task from above, and may
  span several tasks or the browser's delay in running the next. A launch
  whose list is still changing after ten seconds is left out of the two
  columns to settled. The probe keeps the thread busy between tasks,
  so time the draw itself without it.
- **`--runs`** (20) and **`--warm`** (2, not counted) set the launches.
- **`--statements`:** prints every SQL statement of the last launch up to
  the draw, with its start, its round trip, and its rows.
- **`--profile <dir>`:** takes a CPU profile of the page and of each OPFS
  worker through each counted launch, and reports where the time from the
  database ready to the list drawn went: by kind of code, by function
  (mapped through the page's source maps), and by the nearest frame of
  Vespin's own. `--report <dir>` reports a profile folder again without
  launching. Profiling slows a launch by about half, so time without it.
- **`--out <file>`:** writes every launch as JSON.

What it reports, each as the p50 and p90 of the counted launches:

- **store opened → list drawn:** from the local copy's `open` returning to
  the list said drawn;
- **store opening → database ready:** how long the store waited on the
  OPFS worker starting and the database file opening, 0 where it opened
  during `boot`;
- **database ready → list drawn**, from the later of the two, and of it the time spent awaiting SQL
  round trips and the time from the last statement before the draw to the
  draw, which is the main thread applying the rows;
- **statements before the draw.**

`node-run.ts` times the same relaunch on Node, as the desktop's host runs
it: the store in `node:sqlite` keeping the device's kinds, a copy of one
filled folder per launch, reporting store opened → list drawn. It takes
`--housekeeping` (the modes alone, named as often as needed), `--runs`,
`--warm`, `--tasks`, and `--agents`.

```sh
pnpm --filter @repo/bench web-launch:node -- --housekeeping early --housekeeping after-list
```

A sandbox's numbers compare only with each other, so quote both sides from
one run.

## The panel's launch

`panel-run.ts` times the web app itself landing on a page: the real
`app.html`, built for production with the fixture switch on
(`import.meta.env.DEV` defined true, the one flag the switch reads), so it
draws the panel over fixture data with no sign-in. Each launch starts a fresh
headless Chrome on a fresh profile with no DevTools attached: the page
watches its own long animation frames and paints and posts them back once
`window.first_usable` stands and no frame has run for two seconds.

```sh
pnpm --filter @repo/bench web-launch:panel -- --runs 10
pnpm --filter @repo/bench web-launch:panel -- --build before=../main --build after=. --frames
```

- **`--route`** (`/personal/task/42?fixture=tasks-transcript`): the address
  launched, any page and `RUN_PROFILE` the fixture serves.
- **`--build label=<checkout>`**, **`--runs`** (10) and **`--warm`** (1) as
  above; launches interleave across builds.
- **`--work <dir>`:** the folder a run makes its own fresh folder in, for its
  builds and profiles, and removes when it ends.
- **`--frames`:** prints each launch's frames of 50 ms or more, when each
  started, and the script that ran longest in it.

It reports, as p50 and p90: first contentful paint, largest contentful paint,
`window.first_usable` (the panel's own mark, from the navigation), the
longest frame, the time in frames of 50 ms or more, and how many there were.
A launch counts once `window.first_usable` stands and no long frame has run
for two seconds; one that has not within 15 seconds is left out and counted
apart. A checkout from before the panel marked `window.first_usable` never
counts, so bring that one line of `packages/panel/src/panel-spans.ts` to it to
compare.

Time it only this way. Playwright, or any client of the DevTools protocol,
makes V8 collect the source positions of the whole app chunk while it
evaluates, a re-parse of several megabytes that adds a few hundred
milliseconds to the module's frame and that no real user pays.
