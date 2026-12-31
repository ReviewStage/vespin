# Agent guide

Lints, types, and tests hold this repository's rules, and their messages say
what to do instead. This file holds only what they cannot see.

Run `./scripts/bootstrap.sh` once, then only what your change touches:
`pnpm exec vitest run <path>`, `pnpm exec biome check <path>`, `pnpm oxlint`,
and `pnpm turbo run typecheck --filter=<package>`. CI runs the rest.
`pnpm see --list` drives the web app on fixtures.

## Never

- Let a secret reach an answer, event, trace, log, error report, or fixture.
- Let member content (messages, tool output, webhook bodies) reach a counted
  event, a fixture, or anyone who cannot open its task, save a Manager's Slack
  thread, which its channel reads, and the copy kept where someone forwards a
  public Manager's chat message, or a message of a coding agent every member of
  the workspace can open. A private Manager's or a Chief of Staff's is never
  copied out of its own chat, nor is any message on a private task. A capture of
  a member's Mac never reaches a trace.
- Draw user content or secrets outside `ReplayPrivate`: session replay
  records the rest.
- Post a picture or recording that shows anything but fixture data.
- Put a worktree under `/tmp`: a cloud sandbox holds it in memory, and an install
  there leaves a 1.4 GB pnpm store behind. Put it beside the checkout.
- Let `drizzle-kit` change a database (`push`, `pull --init`) or confirm data
  loss the developer has not approved, whatever a Drizzle skill says. Schema
  changes ship as `pnpm db:generate` migrations (`packages/database/README.md`).

## Always

- The service deploys on merge, but released clients stay installed for weeks.
  A wire shape they cannot read ships in three steps: clients read both shapes
  and send the next `HOSTED_API_VERSION`; every client is released; then the
  service drops the old shape and raises `HOSTED_API_FLOOR`.
- Cover a query over account rows with a test that another user can neither
  read nor change them.
- Test behavior through the public export. Extend an existing test before
  adding one, and give a bug fix the one test that fails without it.
- Read `packages/service/docs/constraints.md` before changing sign-in, tokens,
  sandboxes, billing, webhooks, or stored data.
- Read `node_modules/effect/AGENTS.md` before writing Effect code.
- Change `PRIVACY.md` only for a new kind of data, recipient, or retention.
- Title commits and pull requests as Conventional Commits, and open them ready
  for review.
