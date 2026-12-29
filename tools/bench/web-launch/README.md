# The web launch bench

Compare two builds from one run. `--build label=<worktree>` names each, after
`./scripts/bootstrap.sh` there; with none, this checkout is timed. The worktree
must hold this bench.

```sh
pnpm --filter @repo/bench web-launch -- --runs 20           # kept store opening → task list drawn, in Chromium
pnpm --filter @repo/bench web-launch:node -- --runs 20      # the same on Node, as the desktop's host
pnpm --filter @repo/bench web-launch:panel -- --runs 10     # the whole app landing on a page
```

- `--tasks` and `--agents` size the account. `--out <file>` writes every launch.
- `--housekeeping label=early|pool-after-list` moves the store's upkeep. Name
  one checkout under two labels to compare.
- `--page label=boot=<ms>` waits before relaunching the store, and
  `label=blocks` measures the longest block of the main thread. That probe keeps
  the thread busy, so time the draw without it.
- `--page label=account` fills and relaunches the store as one database per
  account.
- `--profile <dir>` takes CPU profiles, and `--report <dir>` reads them again.
  Profiling slows a launch by half, so time without it.
- `--work <dir>` is cleared by each run. Two runs at once need their own.
- The panel's bench takes `--route`, and `--frames` prints each long frame.

Time the panel only with `web-launch:panel`. Playwright, or any DevTools client,
makes the browser parse the whole app chunk again, adding hundreds of
milliseconds no one pays. It leaves out a launch that never marks
`window.first_usable`.
