# Packages

Application logic lives here; `apps/` holds only what is specific to a
platform or deployable (root `AGENTS.md`'s Layout). **React may live in a
package; the DOM may not, except in `packages/ui` and `packages/panel`, and
Electron may not in any** — everything
else is logic and tests under vitest with no harness,
registered in the root project list by the package's own `vitest.config.ts`.
`repository-checks.sh` fails a package that holds one config without the other,
so a suite nothing runs is caught rather than staying quietly green. A developer
command-line tool lives under `tools/` instead, where what it reaches cannot
become a package's.

## A wire value is declared once

A value crossing into the process is declared as an Effect `Schema`, which both
parses it and emits the JSON Schema a model is shown. A hand-written parser
beside a hand-written schema is two statements of one rule that drift.

The node a model is shown comes from wire's own emitter, never Effect's
`JSONSchema.make`, which writes `title` and `description` onto every primitive
and built-in filter.

What a schema emits is pinned as a byte golden under `fixtures/json-schema/`
only where a model is shown it as a tool's input, re-recorded only with
`APP_UPDATE_FIXTURES=1`. **The bytes are the point** — a model provider keys its
prompt cache on the text of a request, so a reordered key, a widened bound, or a
reworded description costs every standing conversation its prefix. If a golden
fails, that is what it is telling you. Biome is kept off those fixture trees for
the same reason. A schema no model is shown has no golden.

## A cycle means a module is in the wrong package

`pnpm --recursive run typecheck` from a clean `node_modules` fails on a cycle,
and a package never imports from `apps/`. Neither tells you the fix: put wire vocabulary below behavior, keep behavior out of transport
packages, and move the module rather than adding the edge. A cycle that exists
only in tests is still an edge pnpm records, and usually means the test belongs
with the layer it is really exercising.

## Package exports name `.js`

`repository-checks.sh` enforces the `.js` suffix on relative imports. The same
rule applies one level up, where it does not: every package's `exports` names
`./src/index.js`, never `./src/index.ts`, because `exports` is what a runtime
resolver follows and post-compile the `.js` target is literally the file. `types`
is read by the compiler directly and stays `.ts`.

## Adding a web route needs a regenerated table

After adding or renaming a route under `apps/web/server/routes/`, run:

```
pnpm --filter @repo/web functions:rewrites
```

That rewrites `apps/web/server/api-rewrites.json` and the root `vercel.json`
built from it. `repository-checks.sh` checks both sides — the packages `apps/web` names
must be declared in its `package.json`, and every `/api/` path a client spells
must resolve to a rewrite or to a procedure of the hosted oRPC contract — so
skipping this fails the build rather than the deploy. Nothing is committed under `apps/web/api/`; Vercel's zero-config pass
would build a file there beside the tree.

## Subpath exports

Importing a package's root entry (`src/index.ts`) resolves its whole export
graph, not just the name you asked for. Give a separate subpath export to
anything the root entry's other importers must not pull in:

- **Node-only code behind a browser-safe entry** (`@repo/runtime/vocabulary`),
  or the renderer bundle fails to resolve `node:fs` behind a constant it
  only wanted to read.
- **A heavy runtime dependency**, such as a reader that calls the AI SDK,
  where the rest of the package needs the SDK only for its types.
- **Test data and helpers**, which must not reach a production bundle through
  a type import.

A subpath never re-exports a name the root entry exports, so every symbol has
exactly one import path. `repository-checks.sh` enforces this and follows each
subpath's relative imports, so a later re-export cannot pull in Node-only code
a few files deep.

Subpaths are not what keeps `effect` out of a bundle: `@repo/wire`'s root
entry pulls in `Schema`, which costs the renderer one copy. They do keep out
Node-only companions such as `@effect/platform-node`.

A root entry whose modules are all public is written as one `export *` per
module, so there is no hand-maintained list to forget a name in.
