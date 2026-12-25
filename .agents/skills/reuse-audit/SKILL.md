---
name: reuse-audit
description: Find duplicated UI components or business logic in this repository and consolidate it, one small PR at a time. Use when auditing for reuse or duplication, or to check for an existing component or helper before adding a new one.
---

# Reuse audit

Find code that states the same product fact twice, and make it state it once.
A clean audit that changes nothing is a good result.

## Look up before writing

Search for what already exists before you add or extract anything, by what it
does as well as by its likely name: `packages/ui` and `apps/catalog` for web and
desktop components, `packages/ui-native` for iOS ones, and `packages/features`
for shared state, formatting, and rules. Extend what fits.

## What to consolidate

1. **One product concept built twice across surfaces**: a card in Settings and
   again in Onboarding, or state, formatting, or rules that `packages/panel` and
   `apps/mobile` each hold and `packages/features` should.
2. **Code in the wrong home**: pure logic in `apps/*` that belongs in
   `packages/*`, or a composite UI shape built by hand outside `@repo/ui` or
   `@repo/ui-native`.
3. **A proven repeat**: a helper or query written three times, or two copies of
   exactly the same concept that have already drifted.

Read every caller and the history of each copy first. Where copies differ, find
out whether the difference is deliberate or a bug, and say which in the PR.

## When to leave it alone

- Prefer duplication over the wrong abstraction. Unify only callers that change
  for the same reasons; code that merely looks alike stays apart.
- If sharing needs a boolean mode flag or a branch for one caller, keep the
  copies separate. Where a shared helper has already grown those, inline it back
  into its callers.
- Web and iOS share models, words, and rules, not rendered components.

## Ship

- Make one small, focused consolidation per PR. Move every caller and delete the
  old copies in that PR, and check no open PR already does it.
- Keep behavior the same, and keep or move the tests that cover it. Then, with no
  visible change, merge on green.
- Where copies had drifted and a caller's behavior changes, list each change in
  the PR and wait for approval before merging.
- With a visible change, show before and after screenshots on fixture data
  (`pnpm see`), and wait for approval before merging.
