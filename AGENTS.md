# Agent guide

Application logic lives in `packages/`; an app holds only its platform and deployment code.
Controls live in `packages/ui` (DOM) and `packages/ui-native` (iOS); compose them, never hand-build one.

## Checks

- `pnpm exec vitest run <path>` for each test file you touch
- `pnpm lint`
- `./scripts/repository-checks.sh`

## Never

- Let a credential or secret reach an answer, event, trace, log line, error report, or fixture.
- Let member content reach a counted event or a fixture, or a capture of a member's Mac reach a trace.
- Show user content or secrets outside `@repo/ui`'s `ReplayPrivate`.
- Name a feature in `PRIVACY.md`: it names categories, in at most 2,000 words.

## Breaking the hosted wire

1. Clients read the old and new shapes and send the next `HOSTED_API_VERSION`.
2. Every client is released from a commit after step 1.
3. The service drops the old shape and raises `HOSTED_API_FLOOR`.

A new value in a closed set is not a shape change: clients read it through `@repo/wire`'s `lenient-read.ts`.

## Code

- Before writing Effect code, read `node_modules/effect/AGENTS.md`.
- Value sets are `as const` SCREAMING_SNAKE_CASE objects; nest maps rather than concatenating keys.
- Commits and PR titles follow Conventional Commits 1.0.0; branches follow Conventional Branch 1.1.0.
