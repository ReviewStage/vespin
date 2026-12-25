# Benches

Tools, not tests: compare a change with the commit it is based on. A sandbox's
numbers compare only with each other, so quote both sides from one run, and use
six or more rounds (a 4-core sandbox varies ±0.5 ms a step, ±25 ms a draw).

| Tool | What it times |
| --- | --- |
| `bench.ts` | What one step or press costs the web client's window |
| `host-bench.ts` | The host's task-list live queries, which `bench.ts` cannot see: its fixture lays lists over the window's document |
| `host-load.ts` | The desktop host's memory over a compressed hour |
| `first-sync/` | An empty replica filling from the largest account, in a window and in the main process |
| `web-launch/` | The web app's launch ([README](web-launch/README.md)) |

`--help` on the first two lists their options.

## The window

`?fixture=` needs a development build and React needs a production one, so lift
the gate in each worktree you build. Never commit the lift.

```sh
git worktree add ../vespin-before origin/main      # then ./scripts/bootstrap.sh there
# in each worktree, with /tmp/bench-before and port 4310 in ../vespin-before:
sed -i.bak 's/if (!import.meta.env.DEV) return undefined;/if (false) return undefined;/' \
  apps/web/src/app/web-fixture.ts
(cd apps/web && NODE_OPTIONS=--max-old-space-size=8192 npx vite build --minify false --outDir /tmp/bench-after)
(cd apps/web && npx vite preview --outDir /tmp/bench-after --port 4311 --strictPort) &
mv apps/web/src/app/web-fixture.ts.bak apps/web/src/app/web-fixture.ts
```

The presses that matter most:

```sh
STAGE='/app?fixture=tasks-open&scale=large&move=none&every=0'
MY_TASKS='nav[aria-label="My tasks"] li.ui-list-row:not([data-current]) .ui-list-row-main'
node tools/bench/bench.ts \
  --build before=http://localhost:4310 --build after=http://localhost:4311 \
  --scene "open=$STAGE" --press "open=$MY_TASKS" \
  --scene "new=$STAGE" --press 'new=button[aria-label="New task"]' --back "new=$MY_TASKS" \
  --scene "inbox=$STAGE" --press 'inbox=main li.ui-list-row:not([data-current]) .ui-list-row-main' \
  --once "inbox=[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Inbox')).click()" \
  --warm 5 --steps 15 --settle 400 --rounds 3 --top 20
```

For a row moving on its own, use `move=task` in the address and no `--press`.

- A press is timed from wherever the last step left the window. Stand it back
  with `--back` or `--before`, or the second press times something else.
- Deferring a page's draw shortens press → paint. It must not lengthen
  press → last commit.

These bounds held when last run, and each caught a real regression:

| Scene | `--press` | Bound |
| --- | --- | --- |
| Another agent's row | `nav[aria-label="Other agents"] li.ui-list-row:not([data-current]) .ui-list-row-main` | `--expect AgentListRow:6` |
| Inbox from the Inbox | `.sidebar-places > button:first-child` | `--expect-drawn FeedEntryCard:14` |
| Back to the Inbox, with `--back 'section[aria-label="Inbox"] button.ui-inline-ref'` | `.sidebar-places > button:first-child` | `--expect FeedEntryCard:5`, `--expect-drawn AgentComposer:15` |

## The host under load

```sh
pnpm --filter @repo/bench host-load -- --settle 45 --load 480 --sample-at 45 --sample-for 60
```

It runs the real host against a fake service in a worker, and prints the heap
timeline, collections, event loop delay, each window's first draw, and the top
allocation sites. RSS includes the worker and `tsx`'s compiled sources.

- `--settle`, `--load`, `--tail`: seconds still, under load, and still again
- `--transcripts`, `--min-messages`, `--max-messages`, `--inbox-items`,
  `--manager-threads`, `--streaming`: the account's size and how much moves
- `--windows`, `--windows-at`: how many windows open, and when
- `--sample-at`, `--sample-for`, `--sample-interval`: the allocation profile
- `--state <dir>`: keep the state root, so a second run is a warm relaunch
- `--snapshots`: heap snapshots beside `--out`

## The first sync

```sh
pnpm bench:first-sync
```

The whole client starts with nothing kept and reads the account from a loopback
service, in Chromium with the web tab's store and in a Node process with the
desktop's, each with its replica in memory (the default) and kept in SQLite (the
"Instant sync" experiment). It prints the median of every launch, whether the
runs agree within 10%, and writes `artifacts/first-sync/first-sync.json`.

- `--runs`, `--launches`: how many runs, and launches of each kind in a run
- `--scale`: the share of the largest account to seed. The 25 settled Inbox
  threads stay, since the service sends that many whatever the account's size
- `--latency`: milliseconds the service waits before each page. It is 0, so the
  numbers are the client's own work; a real first sync adds a round trip a page
- `--out`: the folder the numbers go to

It draws no panel, and the main process is Node rather than Electron's.
A block is the longest a timer waited, which is how long a press would have.
