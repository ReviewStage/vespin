# Prompt size

Charts the size of what Vespin hands each agent at every commit on `main`
that changed it: the system prompt we append to Claude Code's preset, and
the workspace MCP tools (description plus input schema) for a coding agent
and a Manager. It writes one self-contained HTML page.

## Run it

From a bootstrapped checkout (`./scripts/bootstrap.sh`):

```sh
git fetch origin main
ANTHROPIC_API_KEY=… pnpm --filter @repo/prompt-size measure
```

It writes `artifacts/prompt-size/page.html` and `data.json`. Without
`ANTHROPIC_API_KEY` it still runs, but estimates tokens from characters and
labels them as estimates on the page.

Options: `--since <ISO date>` (default `2026-11-07T00:00:00Z`, the first
commit that still loads on today's dependencies), `--ref` (default
`origin/main`), `--stride` (default 40), `--workers` (default 4), and
`--out` (default `artifacts/prompt-size`).

## How it works

For each candidate commit (first-parent commits on the ref that touched
non-test package source), it checks the commit out in a git worktree whose
`node_modules` link to this checkout's, copies `src/probe.mjs` into that
commit's `packages/service/src`, and runs it. The probe renders
`agentCoderInstructions` and the tool catalog for four fixed fixtures:
a coding agent, the same agent started by a Manager, a Manager, and a Chief
of Staff. It renders every `--stride`th commit, then bisects each interval
whose output changed down to the commit that changed it.

Renders are cached under `artifacts/prompt-size/renders/<probe hash>/` and
token counts in `tokens.json`, so a later run only renders new commits.
Changing `probe.mjs` starts a fresh cache. A render that crashes or times out
is not cached, so the next run tries it again. The first run takes about an
hour on four workers; a refresh takes minutes.

## Refresh the page

Run the command above, then show `artifacts/prompt-size/page.html` with
`show_page`, passing the page's id to replace it in place.
