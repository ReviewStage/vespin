#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

# The Node major is stated in more than one place because different readers look
# in different files, so they have to agree. `.nvmrc` is what local shells and
# CI read — the workflows name it as `node-version-file` — and Vercel reads
# neither it nor the root manifest: it takes `engines.node` from the deployed
# app and overrides its own dashboard setting with it. A stale `engines`
# therefore fails nothing and announces nothing local, and quietly ships
# production on a major no test ever ran on, which is how `22.x` outlived the
# move to 24. `.nvmrc` is the source; every declared major is checked against it.
nvmrc_major=$(sed -E 's/^v?([0-9]+).*$/\1/' "$APP_REPO_ROOT/.nvmrc" | head -1)
engines_drift=""
for manifest in "$APP_REPO_ROOT/package.json" \
    "$APP_REPO_ROOT"/apps/*/package.json \
    "$APP_REPO_ROOT"/packages/*/package.json; do
    declared=$(node -e 'const n = require(process.argv[1]).engines?.node; if (n) process.stdout.write(n)' \
        "$manifest")
    if [[ -z "$declared" ]]; then
        continue
    fi
    declared_major=$(printf '%s' "$declared" | grep -oE '[0-9]+' | head -1)
    if [[ "$declared_major" != "$nvmrc_major" ]]; then
        engines_drift+="${manifest#"$APP_REPO_ROOT/"}: engines.node \"$declared\" is not Node $nvmrc_major"$'\n'
    fi
done
if [[ -n "$engines_drift" ]]; then
    printf 'error: every engines.node must name the Node major .nvmrc pins (%s):\n%s' \
        "$nvmrc_major" "$engines_drift" >&2
    exit 1
fi

# The packages that import `@repo/runtime/vocabulary` open it precisely
# because it resolves no Node module and no Effect layer that would carry one
# in. The renderer's own `node:` grep
# (below) can only see files inside one directory; this walks the door's
# actual relative-import graph, so a later re-export cannot quietly reintroduce
# `@effect/platform-node` or `effect/sql` a few files deep.
#
# `@repo/host` and every door of it a browser loads are walked the same way:
# `/effect`, `/client`, `/act-port`, `/service-layer`, `/agent-notices` and
# `/task-code`, which the web app runs the host in a tab through, `/acts`,
# `/app-state`, `/bridge` and `/contract`, which the panel reads, and
# `/app-state-reads`, `/inbox-rows`, `/task-list-windows`, `/task-list-kept-rows`, `/fixture-stage`, `/fixture-inbox`,
# `/follow-stream` and `/task-code-remote`, which the Expo app runs the host on Hermes through
# beside them (`packages/host/AGENTS.md`). Their graphs name no `node:` module, no `ws`, no
# `electron`, no `@repo/host/node` or `@repo/features/node`, and no `Buffer` or `process` global, and
# what needs one sits behind
# `@repo/host/node`. The walk crosses into `@repo/credentials` through the
# doors the host names (its barrel and `/snapshot`), since the account's
# sign-in lives there: the loopback consent sits behind
# `@repo/credentials/node`, handed to the host as its `SignInConsent` seam.
# It crosses into `@repo/sync` too, since every row the host holds lives in
# its pool, and into `@repo/wire`, whose doors (`/effect` among them, which
# `/follow-stream` reopens a stream on) every one of these reaches. The relay sockets and port-forward tunnel the host composes from
# `@repo/features` (`/relay-socket`, `/relay-credential`,
# `/port-forward-tunnel`) are walked as doors of their own, held to the same
# imports and globals, since their Node seams sit behind
# `@repo/features/node`. Every other package a walk reaches is still left
# unchecked here.
node --input-type=module -e '
  import { readFile } from "node:fs/promises";
  import path from "node:path";
  const doors = [
    {
      name: "@repo/runtime/vocabulary",
      root: "packages/runtime/src",
      entries: ["vocabulary.ts"],
      forbidden: /^(node:|@effect\/platform-node|effect\/sql)/,
    },
    {
      name: "@repo/host and the doors of it a browser loads",
      root: "packages/host/src",
      entries: [
        "index.ts",
        "effect/index.ts",
        "client/index.ts",
        "act-port/index.ts",
        "service-layer.ts",
        "agent-notices.ts",
        "acts.ts",
        "app-state.ts",
        "bridge.ts",
        "contract/index.ts",
        "task-code.ts",
        "app-state-reads.ts",
        "inbox-rows.ts",
        "task-list-windows.ts",
        "task-list-kept-rows.ts",
        "fixture-stage.ts",
        "fixture-inbox.ts",
        "follow-stream.ts",
        "task-code-remote.ts",
      ],
      forbidden: /^(node:|ws$|electron$|@effect\/platform-node|@repo\/host\/node|@repo\/features\/node)/,
      globals: /\b(Buffer|process)\.\w+/,
      follows: ["@repo/credentials", "@repo/sync", "@repo/wire"],
    },
    {
      name: "@repo/features relay doors the host composes",
      root: "packages/features/src",
      entries: ["relay-socket.ts", "relay-credential.ts", "port-forward-tunnel.ts"],
      forbidden: /^(node:|ws$|electron$|@effect\/platform-node|@repo\/features\/node)/,
      globals: /\b(Buffer|process)\.\w+/,
    },
  ];
  const repository = process.argv[1];
  // A followed package is entered where its own `exports` says the
  // specifier lands, so the walk takes the same door a resolver would.
  const followed = async (door, specifier) => {
    const name = door.follows?.find((pkg) => specifier === pkg || specifier.startsWith(`${pkg}/`));
    if (!name) return undefined;
    const directory = path.join(repository, "packages", name.slice("@repo/".length));
    const manifest = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
    const target = manifest.exports[`.${specifier.slice(name.length)}`];
    return path.join(directory, target.replace(/\.js$/, ".ts"));
  };
  let failed = false;
  for (const door of doors) {
    const seen = new Set();
    const offenders = [];
    const walk = async (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = await readFile(file, "utf8");
      const global = door.globals ? text.match(door.globals) : null;
      if (global) offenders.push(`${path.relative(repository, file)}: ${global[0]}`);
      for (const match of text.matchAll(/from\s+"([^"]+)"/g)) {
        const specifier = match[1];
        if (door.forbidden.test(specifier)) {
          offenders.push(`${path.relative(repository, file)}: ${specifier}`);
        } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
          await walk(path.join(path.dirname(file), specifier.replace(/\.js$/, ".ts")));
        } else {
          const entered = await followed(door, specifier);
          if (entered) await walk(entered);
        }
      }
    };
    for (const entry of door.entries) await walk(path.join(repository, door.root, entry));
    if (offenders.length > 0) {
      failed = true;
      process.stderr.write(
        `error: ${door.name} resolves a Node-reaching import: ${offenders.join(", ")}\n`,
      );
    }
  }
  if (failed) process.exit(1);
' "$APP_REPO_ROOT"

# The vercel.json rewrites are what land a route on its grouped function, and
# they are generated from server/routes/ and the functions, ending in the one
# fallback onto the hosted oRPC route; --check fails if a rewrite went stale.
pnpm --dir "$APP_REPO_ROOT/apps/web" exec tsx scripts/function-rewrites.ts --check

# The docs' Keyboard shortcuts page is generated from @repo/settings' shortcut
# table, as the Mac app's own Keyboard shortcuts page lists it; --check fails
# if a shortcut changed without the page.
pnpm --dir "$APP_REPO_ROOT/packages/settings" exec tsx scripts/shortcuts-docs.ts --check
node "$APP_REPO_ROOT/apps/docs/scripts/style-check.mjs"

# Each workspace's TypeScript project references are written from the
# workspaces its package.json names; --check fails where one no longer
# matches, since a missing reference reads that package's source again.
node "$APP_REPO_ROOT/scripts/tsconfig-references.mjs" --check

# The brand's colors are written from packages/brand's one table into
# @repo/ui's roles, the plain values, and @repo/ui-native's tokens, and the
# motion tokens beside them; --check fails if a copy no longer matches.
node "$APP_REPO_ROOT/packages/brand/scripts/generate-surface-shared.mjs" --check

# The iOS app's integration marks are the desktop's, rendered from @repo/ui's
# ProviderMark into @repo/ui-native's assets; --check fails if one drifted.
pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/native-provider-marks.ts --check

# The working mark's one lap a window and a Manager's typing dots play on
# frames written from their geometry into @repo/ui's loop-frames.css;
# --check fails if they drifted.
pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/loop-frames.ts --check

# The iOS app's Manager faces are the desktop's, each character at rest and
# at work rendered from @repo/ui's ManagerFace into @repo/ui-native's assets;
# --check fails if one drifted.
pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/native-manager-faces.ts --check

# The emoji every picker offers are emojibase's English data trimmed to what
# @repo/features' emoji model reads; --check fails if an upgrade of
# emojibase-data was not written through.
pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/emoji-data.ts --check

# Every hosted answer a client decodes reads its closed sets through
# @repo/wire's tolerant readers (lenient-read.ts), so a word the service
# gains never fails a released build's read; --check fails on a strict set
# beyond scripts/strict-read-sets.json, on one in it that no longer is, and,
# with STRICT_READ_SETS_BASE set, on one the base lacked. On GitHub Actions the
# base is the merge commit's first parent, fetched here because the checkout
# is shallow; a laptop sets none and skips that comparison.
if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${GITHUB_SHA:-}" ] && [ -z "${STRICT_READ_SETS_BASE:-}" ]; then
  git -C "$APP_REPO_ROOT" fetch --quiet --no-tags --depth=2 origin "$GITHUB_SHA"
  export STRICT_READ_SETS_BASE="$GITHUB_SHA^1"
fi
pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/strict-read-sets.ts --check

# The loopback sign-in page the desktop and the CLI serve is @repo/ui's
# AuthPage, rendered with its sheet, face, and favicon into
# @repo/credentials' generated module; --check fails if it drifted.
pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/loopback-page.ts --check

# The constants clients build /api/ URLs from are the other half of that
# table: a path constant can outlive its route and nothing fails until
# production answers 404. Every /api/ literal and path builder under
# apps/desktop/src, packages/*/src, scripts, and tools must resolve to an
# extensionless alias the Build Output emits, a rewrite of the table ahead of
# its fallback, or a procedure of the hosted oRPC contract; the fallback alone
# resolves nothing, since a path no procedure matches is the router's 404.
pnpm --dir "$APP_REPO_ROOT/apps/web" exec tsx scripts/api-callers.ts

# Every relative import the Vercel builder compiles must carry its .js
# extension. The builder compiles this TypeScript into the web functions but
# leaves the specifiers alone, and Node's ESM loader refuses an extensionless
# one at run time — a break the build cannot see and production reports only as
# FUNCTION_INVOCATION_FAILED. The desktop's esbuild and the web's Vite both
# accept the .js form, so the stricter spelling costs the other consumers
# nothing.
#
# The function sources are checked alongside the packages because the builder
# treats them identically: `apps/web/server` — whose `routes/` subtree holds one
# module per deployed function — is the entry point of the very graph the doors
# in `packages/service/src/core.ts` exist to pull in, so a rule enforced on the packages alone
# leaves the directory nearest the failure uncovered. Side-effect imports count
# — a door is spelled `import "…"` with no names, and an extensionless one fails
# exactly the same way. An import `?raw` is a file's text, which the function's
# bundle inlines (`apps/web/server/function-bundles.ts`), so no loader ever
# reads its specifier. The iOS app's sources are held to the same spelling,
# since its Metro (`apps/mobile/metro.config.js`) reads a `.js` specifier as
# the `.ts` beside it the way the packages are written.
extensionless_imports=$(grep -rEn '(from|import) "\.\.?/[^"]*"' \
    "$APP_REPO_ROOT"/packages/*/src \
    "$APP_REPO_ROOT"/apps/web/server \
    "$APP_REPO_ROOT"/apps/mobile/src |
    grep -vE '\.(js|css)"|\?raw"' || true)
if [[ -n "$extensionless_imports" ]]; then
    printf 'error: relative imports in packages/ and the web function sources must end in .js (Node ESM cannot load them compiled otherwise):\n%s\n' \
        "$extensionless_imports" >&2
    exit 1
fi

# A Maestro flow hands each `launchApp` argument to the iOS app as a launch
# argument, which the app reads as a string from its defaults. Maestro passes
# a value YAML reads as a boolean as a bare flag with no dash, so
# `refuseWrites: true` never reached the fixture and a flow chased an app bug
# that wasn't there (Nov 12). A value YAML reads as a number or null takes the
# same untyped path. So a flow's argument is a string, quoted wherever YAML
# would read it as anything else: `refuseWrites: "true"`.
untyped_flow_arguments=$(awk '
    FNR == 1 { inside = 0 }
    /^[[:space:]]*arguments:[[:space:]]*$/ {
        inside = 1
        indent = match($0, /[^ ]/)
        next
    }
    inside && /^[[:space:]]*(#.*)?$/ { next }
    inside {
        if (match($0, /[^ ]/) <= indent || $0 ~ /^[[:space:]]*-/) {
            inside = 0
            next
        }
        value = $0
        sub(/^[^:]*:[[:space:]]*/, "", value)
        sub(/[[:space:]]+#.*$/, "", value)
        if (tolower(value) ~ /^(true|false|yes|no|on|off|y|n|null|~|[-+]?[0-9][0-9_]*(\.[0-9]*)?([eE][-+]?[0-9]+)?|0x[0-9a-f]+|[-+]?\.inf|\.nan)$/) {
            print FILENAME ":" FNR ": " $0
        }
    }
' $(find "$APP_REPO_ROOT/apps/mobile/maestro" -name '*.yaml' | sort) |
    sed "s#^$APP_REPO_ROOT/##")
if [[ -n "$untyped_flow_arguments" ]]; then
    printf 'error: a Maestro flow passes a launchApp argument YAML reads as a boolean, number, or null, which Maestro does not hand to the app as written; quote it as a string:\n%s\n' \
        "$untyped_flow_arguments" >&2
    exit 1
fi

# The web functions are bundled from server/routes/ and server/orpc-route.ts
# into dist-functions/ and
# the Build Output tree with every workspace package inlined, so a bare
# `@repo/…` specifier is resolved by
# esbuild at build time from apps/web's own node_modules. pnpm links there only
# what apps/web/package.json declares, so a specifier the web app's sources name
# without declaring resolves in a developer's hoisted tree, typechecks, and
# fails the deploy's bundle step, or, for the Vite client, ships a bundle that
# happened to resolve through another package's link. Declare what is named.
undeclared_packages() {
    local manifest=$1
    shift
    local declared named named_name undeclared=""
    declared=$(grep -oE '"@repo/[a-z-]+": "workspace:\*"' "$manifest" |
        sed -E 's#"@repo/([a-z-]+)".*#\1#' | sort -u)
    named=$(grep -rhoE --include='*.ts' --include='*.tsx' --exclude='*.test.ts' --exclude='*.test.tsx' \
        '(from|import) "@repo/[a-z-]+(/[a-z-]+)*"' "$@" |
        sed -E 's#.*"@repo/([a-z-]+).*"#\1#' | sort -u || true)
    while IFS= read -r named_name; do
        [[ -z "$named_name" ]] && continue
        if ! grep -qx "$named_name" <<<"$declared"; then
            undeclared+="$named_name"$'\n'
        fi
    done <<<"$named"
    printf '%s' "$undeclared"
}
undeclared_web_packages=$(undeclared_packages "$APP_REPO_ROOT/apps/web/package.json" \
    "$APP_REPO_ROOT/apps/web/server" "$APP_REPO_ROOT/apps/web/src" "$APP_REPO_ROOT/apps/web/scripts")
if [[ -n "$undeclared_web_packages" ]]; then
    printf 'error: apps/web names workspace packages its package.json does not declare (the function bundle resolves bare @repo specifiers from apps/web/node_modules, which pnpm links from the declared dependencies alone):\n%s\n' \
        "$undeclared_web_packages" >&2
    exit 1
fi

# Every call of a sandbox goes through `@repo/sandbox`, and its provider's SDK
# through `packages/sandbox/src/vercel/` alone, so changing providers changes
# that package and nothing else. The package itself reaches nothing of the
# repository but `@repo/wire`, so it can never learn what an agent or a
# session is. `tools/claude-code-probe`, a developer's command line, drives a
# sandbox through the SDK by hand and is left out.
sandbox_sdk_escapes=$(grep -rnE --include='*.ts' --include='*.tsx' --include='*.mjs' --include='package.json' \
    --exclude-dir=node_modules '"@vercel/(sandbox|oidc)"' \
    "$APP_REPO_ROOT/apps" "$APP_REPO_ROOT/packages" "$APP_REPO_ROOT/tools" |
    grep -vE "^$APP_REPO_ROOT/(packages/sandbox/src/vercel/|packages/sandbox/package\.json:|tools/claude-code-probe/)" || true)
sandbox_repository_reaches=$(grep -rnoE --include='*.ts' '(from|import) "@repo/[a-z-]+' \
    "$APP_REPO_ROOT/packages/sandbox/src" | grep -v '"@repo/wire$' || true)
if [[ -n "$sandbox_sdk_escapes" || -n "$sandbox_repository_reaches" ]]; then
    printf 'error: only packages/sandbox/src/vercel/ names @vercel/sandbox or @vercel/oidc, and @repo/sandbox reaches no workspace package but @repo/wire:\n%s%s\n' \
        "${sandbox_sdk_escapes:+$sandbox_sdk_escapes$'\n'}" "$sandbox_repository_reaches" >&2
    exit 1
fi

# The renderer is a sandboxed browser context: it reaches the main process
# through the preload bridge alone, so `@repo/host/bridge`, `#shared/messages/*`,
# and the packages' own wire vocabularies are its widest doors. A `#main/` import compiles and bundles happily and then fails in the
# browser, and a `node:` import does the same — neither is a mistake the type
# checker or esbuild can report, because both are real modules that simply are
# not there at run time.
#
# A colocated test is not the renderer: it runs under Node and never enters
# the bundle, so a `node:assert` import is its whole point. The main-process
# door stays shut for it either way — a renderer test that needs main is
# testing the wrong side.
renderer_escapes=$(grep -ranE 'from "(#main/|node:)' \
    "$APP_REPO_ROOT/apps/desktop/src/renderer" "$APP_REPO_ROOT/packages/panel/src" |
    grep -vE '\.test\.tsx?:[0-9]+:import .*"node:' || true)
if [[ -n "$renderer_escapes" ]]; then
    printf 'error: the renderer is sandboxed — it reaches the main process only through the shared bridge and wire modules:\n%s\n' \
        "$renderer_escapes" >&2
    exit 1
fi

# The changelog page splits releases on "## <version> — <YYYY-MM-DD>" and its
# parser throws on any other shape — at module load in the browser, which no
# build step executes. This check is what keeps a malformed heading out of a
# visitor's tab.
malformed_release_headings=$(grep -E '^## ' "$APP_REPO_ROOT/CHANGELOG.md" |
    grep -vE '^## [0-9]+\.[0-9]+\.[0-9]+ — [0-9]{4}-[0-9]{2}-[0-9]{2}$' || true)
if [[ -n "$malformed_release_headings" ]]; then
    printf 'error: CHANGELOG.md release headings must read "## <version> — <YYYY-MM-DD>":\n%s\n' \
        "$malformed_release_headings" >&2
    exit 1
fi

# Effect's Context.Service identity is per module instance: two resolved copies of
# "effect" in the dependency tree mint two tags that fail their own equality
# check. The catalog is what pins every package to the one resolved version, so
# a literal version here is the one thing that can quietly reintroduce a second
# copy.
literal_effect_versions=$(grep -rnE '"effect": *"[^c]' --include=package.json \
    --exclude-dir=node_modules \
    "$APP_REPO_ROOT/apps" "$APP_REPO_ROOT/packages" "$APP_REPO_ROOT/tools" || true)
if [[ -n "$literal_effect_versions" ]]; then
    printf 'error: "effect" must be declared as "catalog:", never a literal version:\n%s\n' \
        "$literal_effect_versions" >&2
    exit 1
fi

# The root `vitest.config.ts` names every workspace with tests, which is what
# `pnpm exec vitest run <path>` from the root reads, and each of those
# workspaces runs its tests through turbo under `lib/turbo.mjs`'s TEST_TASK,
# which is what the checks and CI ask turbo for. A workspace that gains a
# `vitest.config.ts` and is left off the list, or whose tests are under no
# such name, has tests nothing runs, and CI stays green over them; one that
# loses its config and stays on the list fails the run outright. All three are
# the same drift. CI's job for the whole task may leave a workspace out with
# `--filter=!<name>` only where another job in `ci.yml` runs that task for it
# alone with `--filter=<name>`, and no job may run one the whole task's job
# still runs, so each workspace's tests run in exactly one job. A workspace
# cut into vitest shards (`-- --shard=<i>/<n>`) runs in one job per shard,
# and must run in every shard of one set, or the files hashed to the missing
# one never run.
node --input-type=module -e '
  import { glob, readFile } from "node:fs/promises";
  import path from "node:path";
  const root = process.argv[1];
  const { TEST_TASK: WHOLE } = await import(path.join(root, "scripts/lib/turbo.mjs"));
  const configured = [];
  for await (const found of glob(["apps/*/vitest.config.ts", "packages/*/vitest.config.ts", "tools/*/vitest.config.ts", "tools/oxlint/*/vitest.config.ts"], { cwd: root })) {
    configured.push(path.dirname(found).split(path.sep).join("/"));
  }
  const rootConfig = await readFile(path.join(root, "vitest.config.ts"), "utf8");
  const projects = rootConfig.slice(rootConfig.indexOf("projects: ["), rootConfig.indexOf("],", rootConfig.indexOf("projects: [")));
  const listed = [...projects.matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
  const missing = configured.filter((one) => !listed.includes(one)).sort();
  const stale = listed.filter((one) => !configured.includes(one)).sort();
  const untasked = [];
  const wholeNames = [];
  for (const one of configured.sort()) {
    const scripts = JSON.parse(await readFile(path.join(root, one, "package.json"), "utf8")).scripts ?? {};
    const named = Object.keys(scripts).filter((script) => script.startsWith(WHOLE));
    const whole = named.length === 1 && named[0] === WHOLE;
    if (!whole) untasked.push(one);
    if (whole) wholeNames.push(JSON.parse(await readFile(path.join(root, one, "package.json"), "utf8")).name);
  }
  const workflow = await readFile(path.join(root, ".github/workflows/ci.yml"), "utf8");
  const excluded = [];
  const alone = new Map();
  let shardedWhole = false;
  for (const [, filters, index, count] of workflow.matchAll(new RegExp(WHOLE + "((?:[ \\t]+--filter=\\S+)+)(?:[ \\t]+--[ \\t]+--shard=(\\d+)/(\\d+))?", "gu"))) {
    for (const [, negated, name] of filters.matchAll(/--filter=(!?)(\S+)/gu)) {
      if (negated) {
        excluded.push(name);
        if (index) shardedWhole = true;
      } else {
        alone.set(name, [...(alone.get(name) ?? []), index ? `${index}/${count}` : "whole"]);
      }
    }
  }
  const unrun = excluded.filter((name) => !alone.has(name));
  const doubled = [...alone.keys()].filter((name) => !excluded.includes(name));
  const unknown = [...new Set([...excluded, ...alone.keys()])].filter((name) => !wholeNames.includes(name));
  const unsharded = [];
  for (const [name, runs] of alone) {
    const count = Number(runs[0].split("/")[1]) || 1;
    const expected = count === 1 ? ["whole"] : Array.from({ length: count }, (_, at) => `${at + 1}/${count}`);
    if (runs.length !== expected.length || !expected.every((run) => runs.includes(run))) unsharded.push([name, runs]);
  }
  if (missing.length > 0 || stale.length > 0 || untasked.length > 0 || unrun.length > 0 || doubled.length > 0 || unknown.length > 0 || unsharded.length > 0 || shardedWhole) {
    process.stderr.write(
      `error: the root vitest.config.ts projects list, the workspaces holding a vitest.config.ts, and their turbo test tasks have drifted apart:\n${[
        ...missing.map((one) => `  ${one} has a vitest.config.ts and the list never names it, so nothing runs its tests`),
        ...stale.map((one) => `  ${one} is on the list and holds no vitest.config.ts`),
        ...untasked.map((one) => `  ${one} declares no "${WHOLE}" script, or another "${WHOLE}…" one beside it, so the checks and CI never run some of its tests`),
        ...unrun.map((name) => `  .github/workflows/ci.yml leaves ${name} out of the "${WHOLE}" job and no job runs "${WHOLE} --filter=${name}", so CI never runs its tests`),
        ...doubled.map((name) => `  .github/workflows/ci.yml runs "${WHOLE} --filter=${name}" in a job of its own and never leaves ${name} out of the "${WHOLE}" job, so CI runs its tests twice`),
        ...unknown.map((name) => `  .github/workflows/ci.yml filters "${WHOLE}" by ${name}, which names no workspace running its tests under "${WHOLE}" alone`),
        ...unsharded.map(([name, runs]) => `  .github/workflows/ci.yml runs "${WHOLE} --filter=${name}" as ${runs.join(", ")}, which is neither one whole job nor every shard of one set once, so CI runs some of its tests twice or never`),
        ...(shardedWhole ? [`  .github/workflows/ci.yml shards the job that leaves workspaces out with "--filter=!", which only a job for one workspace may do`] : []),
      ].join("\n")}\n`,
    );
    process.exit(1);
  }
' "$APP_REPO_ROOT"

# Turbo's global hash covers the lockfile, `globalDependencies`, `globalEnv`
# values and its own flags, and no OS, CPU architecture, or Node version, so a
# check that passed on one platform would replay as a pass on another.
# `lib/turbo.mjs` names the platform in `APP_TURBO_PLATFORM` and `turbo.json`
# hashes it through `globalEnv`; this holds both halves. The first asks turbo
# for one task's hash, which its dry run documents as the key it caches under,
# under two values of the variable; the second asks the wrapper what it sets.
node --input-type=module -e '
  import { execFileSync } from "node:child_process";
  import path from "node:path";
  const root = process.argv[1];
  const { turboInvocation } = await import(path.join(root, "scripts/lib/turbo.mjs"));
  const TASK = "@repo/wire#typecheck";
  const hashUnder = (platform) => {
    const { TURBO_TOKEN, ...env } = process.env;
    const dry = execFileSync("pnpm", ["exec", "turbo", "run", "typecheck", "--filter=@repo/wire", "--dry=json"], {
      cwd: root,
      env: { ...env, APP_TURBO_PLATFORM: platform, TURBO_TELEMETRY_DISABLED: "1" },
      encoding: "utf8",
    });
    return JSON.parse(dry).tasks.find((task) => task.taskId === TASK)?.hash;
  };
  const errors = [];
  const linux = hashUnder("linux-x64-node24");
  const darwin = hashUnder("darwin-arm64-node24");
  if (!linux || linux === darwin) {
    errors.push(`  turbo hashes ${TASK} the same under two values of APP_TURBO_PLATFORM, so turbo.json does not name it in globalEnv`);
  }
  const expected = `${process.platform}-${process.arch}-node${process.versions.node.split(".")[0]}`;
  const set = turboInvocation([]).env.APP_TURBO_PLATFORM;
  if (set !== expected) {
    errors.push(`  lib/turbo.mjs starts turbo with APP_TURBO_PLATFORM=${set}, not ${expected}`);
  }
  if (errors.length > 0) {
    process.stderr.write(`error: turbo cache hits would cross platforms:\n${errors.join("\n")}\n`);
    process.exit(1);
  }
' "$APP_REPO_ROOT"

# A root tsconfig sits in no workspace, so turbo hashes it into no task of
# its own accord; every one is a base a workspace's tsconfig extends, so each
# must be a `globalDependencies` entry, or a change to it alone leaves every
# typecheck's hash as it was and `--affected` finds no workspace to run. This
# asks turbo's dry run for the files its global hash covers.
node --input-type=module -e '
  import { execFileSync } from "node:child_process";
  const root = process.argv[1];
  const tracked = execFileSync("git", ["ls-files", "--", "tsconfig*.json"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  const { TURBO_TOKEN, ...env } = process.env;
  const dry = execFileSync("pnpm", ["exec", "turbo", "run", "typecheck", "--filter=@repo/wire", "--dry=json"], {
    cwd: root,
    env: { ...env, TURBO_TELEMETRY_DISABLED: "1" },
    encoding: "utf8",
  });
  const hashed = Object.keys(JSON.parse(dry).globalCacheInputs.files);
  const unhashed = tracked.filter((file) => !hashed.includes(file));
  if (unhashed.length > 0) {
    process.stderr.write(
      `error: turbo.json leaves root tsconfigs out of globalDependencies, so a change to one runs no workspace check:\n${unhashed.map((file) => `  ${file}`).join("\n")}\n`,
    );
    process.exit(1);
  }
' "$APP_REPO_ROOT"

# `@effect/platform-node` and `effect/sql` reach `node:` modules, so an import
# of either compiles and bundles happily and then fails where there is no Node:
# the sandboxed renderer. The renderer's `node:` grep above catches the direct
# reach; this catches the Effect layer that would carry it in behind a bare
# specifier. (A web function inlines its whole graph and runs on Node, and the
# isolation guard in apps/web/tests/build-output.test.ts is what proves each one
# loads.)
node_reaching_effect=$(grep -rEn --include='*.ts' --include='*.tsx' \
    '"(@effect/platform-node|effect/sql)' \
    "$APP_REPO_ROOT/apps/desktop/src/renderer" "$APP_REPO_ROOT/packages/panel/src" || true)
if [[ -n "$node_reaching_effect" ]]; then
    printf 'error: @effect/platform-node and effect/sql reach node: modules and must not be imported by the renderer — put the layer behind the runtime edge that builds it:\n%s\n' \
        "$node_reaching_effect" >&2
    exit 1
fi

# The rules about the repository's state a lint rule cannot see: the agents'
# pins against what is installed, the probes' committed fixtures
# against their own leak guards, the lint rules' baselines against the files
# they name, the catalog against `@repo/ui`'s components, the panel's launch
# bundle, and the site's page heads and Tailwind entries. Each was a test that
# read the repository, which root AGENTS.md's "Testing" leaves to a check
# (`tools/oxlint/vespin/repository-guard.ts`); several load the module whose
# constants they compare, so they run under the tsx loader.
(cd "$APP_REPO_ROOT" && node --import tsx tools/oxlint/vespin/repository-guard.ts)

# The repository is written in American English (AGENTS.md's "Code style"):
# prose, comments, identifiers, user-facing words, and file names. A British
# spelling is refused as a word or as one part of an identifier, but where the
# name belongs to an outside spec or API (ARIA's `labelledby`, the Web Audio
# `AnalyserNode`, Foundation's `NSUserCancelledError`, Swift's `Task.isCancelled`, UIKit's `touchesCancelled`, Slack's emoji names such as `grey_heart`) or the value is already stored or on the wire (a `"cancelled"`
# status, the `tasks.colourCode` kind), which keeps the spelling it shipped with.
# Migrations, the generated Codex protocol, the emoji data generated from
# CLDR's keywords (whose "grey" a search must still find), and patches against
# other source are written as they must apply, so they are left out.
node --input-type=module -e '
  import { execFileSync } from "node:child_process";
  import { readFileSync } from "node:fs";
  const words = [
    "colour", "colours", "coloured", "colouring", "colourings", "colourable", "uncoloured",
    "recolour", "recolours", "recoloured", "cancelled", "cancelling", "canceller",
    "labelled", "labelling", "unlabelled", "mislabelled", "centre", "centres", "centred",
    "centring", "analyser", "neighbour", "neighbours", "neighbouring", "grey", "greys",
    "greyed", "organisation", "organisations", "organise", "organised", "travelled",
    "travelling", "signalled", "signalling", "behaviour", "behaviours", "honour", "honours",
    "honoured", "honouring", "acknowledgement", "acknowledgements", "portalled", "dialled",
    "panelled", "totalling", "modelled", "modelling", "summarise", "summarises",
    "summarised", "sanitise", "sanitised", "serialise", "serialises", "serialised",
    "recognise", "recognised", "initialise", "initialised", "parameterised", "capitalised",
    "capitalising", "virtualised", "ageing", "catalogue", "catalogues", "favour", "favoured",
    "licence",
  ];
  const cap = (word) => word[0].toUpperCase() + word.slice(1);
  const british = new RegExp(
    words
      .flatMap((word) => [
        `(?<![A-Za-z])${word}(?![a-z])`,
        `(?<![A-Z])${cap(word)}(?![a-z])`,
        `(?<![A-Z])${word.toUpperCase()}(?![A-Z])`,
      ])
      .join("|"),
  );
  const kept = /labelledBy|AnalyserNode|createAnalyser|NSUserCancelledError|Task\.isCancelled|touchesCancelled|tasks\.colourCode|grey_(?:heart|question|exclamation)|["\x27`]cancelled["\x27`]|cancelled\??:|"cancelled" in/g;
  const skipped = /^(pnpm-lock\.yaml|patches\/|packages\/database\/migrations\/|packages\/agent-runner\/src\/codex-protocol\/|packages\/features\/src\/generated\/emoji-data\.ts$|scripts\/repository-checks\.sh$)|\.patch$/;
  const repository = process.argv[1];
  const files = execFileSync("git", ["-C", repository, "ls-files"], { encoding: "utf8" }).split("\n");
  const offenders = [];
  for (const file of files) {
    if (file === "" || skipped.test(file)) continue;
    if (british.test(file)) offenders.push(`${file}: its name`);
    let text;
    try {
      text = readFileSync(`${repository}/${file}`, "utf8");
    } catch {
      continue;
    }
    if (text.includes("\u0000")) continue;
    text.split("\n").forEach((line, index) => {
      const hit = line.replace(kept, "").match(british);
      if (hit) offenders.push(`${file}:${index + 1}: ${hit[0]}`);
    });
  }
  if (offenders.length > 0) {
    console.error(`error: write American spellings (color, canceled, labeled, center, gray, -ize):\n${offenders.join("\n")}`);
    process.exit(1);
  }
' "$APP_REPO_ROOT"

# GitHub Actions stays free: the repository is public, so GitHub's standard
# hosted runners cost nothing, while a larger runner (`-large`, `-xlarge`, a
# `-16core`, a custom label or group) is billed even here. So every job's
# `runs-on` names one label from GitHub's list of standard runners for public
# repositories (docs.github.com, "GitHub-hosted runners"), copied below; a
# label GitHub adds there is added here too. A `runs-on` of
# `${{ matrix.<key> }}` is held to every value that key takes anywhere in its
# file, in block or `{ … }` flow form, `include` entries among them; any other
# expression, list, or group fails, since no label can be read from it.
node --input-type=module -e '
  import { readdirSync, readFileSync } from "node:fs";
  const standard = new Set([
    "ubuntu-slim", "ubuntu-latest", "ubuntu-26.04", "ubuntu-24.04", "ubuntu-22.04",
    "ubuntu-26.04-arm", "ubuntu-24.04-arm", "ubuntu-22.04-arm",
    "windows-latest", "windows-2025", "windows-2025-vs2026", "windows-2022",
    "windows-11-arm", "windows-11-vs2026-arm",
    "macos-latest", "macos-26", "macos-15", "macos-26-intel", "macos-15-intel", "xcode-27",
  ]);
  const directory = `${process.argv[1]}/.github/workflows`;
  const unquote = (value) => value.replace(/\s+#.*$/, "").trim().replace(/^(["\x27])(.*)\1$/, "$2");
  const offenders = [];
  for (const file of readdirSync(directory).filter((name) => /\.ya?ml$/.test(name))) {
    const lines = readFileSync(`${directory}/${file}`, "utf8").split("\n");
    // Note that a key is read wherever it stands on a line, so a flow mapping
    // (`- { target: x, runner: y }`) is read as a block one is.
    const valuesOf = (key) =>
      lines.flatMap((line, index) =>
        [...line.replace(/(^|\s)#.*$/, "").matchAll(new RegExp(`(?:^|[\\s{,-])${key}:\\s*(\\$\\{\\{[^}]*\\}\\}|\\[[^\\]]*\\]|[^,}]*)`, "g"))].flatMap((match) => {
          const value = unquote(match[1]);
          const list = value.match(/^\[(.*)\]$/);
          const values = list === null ? [value] : list[1].split(",").map(unquote);
          return values.map((label) => ({ label, line: index + 1 }));
        }),
      );
    for (const { label, line } of valuesOf("runs-on")) {
      const matrix = label.match(/^\$\{\{\s*matrix\.([A-Za-z0-9_-]+)\s*\}\}$/);
      const labels = matrix === null ? [{ label, line }] : valuesOf(matrix[1]);
      if (labels.length === 0) offenders.push(`${file}:${line}: matrix.${matrix[1]} takes no value in the file`);
      for (const one of labels) {
        if (!standard.has(one.label)) offenders.push(`${file}:${one.line}: ${one.label === "" ? "(not one label)" : one.label}`);
      }
    }
  }
  if (offenders.length > 0) {
    console.error(`error: run every job on a label from GitHub\x27s standard runners for public repositories, never a larger or custom one, which is billed even here:\n${offenders.join("\n")}`);
    process.exit(1);
  }
' "$APP_REPO_ROOT"

# This is the one scan for secrets the repository runs (AGENTS.md's "Never"), and
# a test fixture shaped like a provider's live credential is what GitHub's
# secret scanning raises an alert on, which history keeps open once pushed. So
# a tracked file may hold no literal in the shape of a provider's key or token
# (each pattern below is held to the length and characters the real one has),
# an AWS access key id, or a private key block: a test that needs one builds it
# at run time or uses a low-entropy fake shorter than the real shape.
# Note that git grep answers 1 for no match and more for a scan that failed,
# which must fail the check rather than pass it, and that a hit is named by its
# file and line alone, so the literal never reaches a CI log. This file is
# tracked too, so no pattern's own text may match a pattern.
provider_shaped_status=0
provider_shaped_literals=$(git -C "$APP_REPO_ROOT" grep -nIE \
    -e 'sk-ant-(api03|admin01|oat01)-[A-Za-z0-9_-]{93}AA' \
    -e 'sk-proj-[A-Za-z0-9_-]{100,}' \
    -e 'AIza[0-9A-Za-z_-]{35}' \
    -e 'GOCSPX-[0-9A-Za-z_-]{28}' \
    -e '(sk|rk)_(live|test)_[0-9A-Za-z]{24,}' \
    -e 'whsec_[0-9A-Za-z+/]{32,}' \
    -e 'gh[pousr]_[A-Za-z0-9]{36}' \
    -e 'github_pat_[A-Za-z0-9_]{22,}' \
    -e 'glpat-[0-9A-Za-z_-]{20,}' \
    -e 'xox[baprs]-[0-9]+-' \
    -e 'xoxe(\.xox[bp])?-[0-9]+-[0-9A-Za-z]{40,}' \
    -e 'xapp-[0-9]+-[0-9A-Za-z]+-[0-9]+-[0-9A-Za-z]{32,}' \
    -e 'hooks\.slack\.com/services/T[0-9A-Z]{8,}/B[0-9A-Z]{8,}/[0-9A-Za-z]{24}' \
    -e 'sntrys_eyJ[0-9A-Za-z+/=_]{40,}' \
    -e 'phx_[0-9A-Za-z_]{43}' \
    -e 'lin_api_[0-9A-Za-z]{40}' \
    -e 'npm_[0-9A-Za-z]{36}' \
    -e 'npg_[0-9A-Za-z]{12}([^0-9A-Za-z_]|$)' \
    -e '(AKIA|ASIA)[0-9A-Z]{16}' \
    -e '-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----' | cut -d: -f1,2) || provider_shaped_status=$?
if ((provider_shaped_status > 1)); then
    printf 'error: the scan for provider-shaped literals could not run (git grep exited %s)\n' \
        "$provider_shaped_status" >&2
    exit 1
fi
if [[ -n "$provider_shaped_literals" ]]; then
    printf 'error: a tracked file holds a literal shaped like a provider credential; use a low-entropy fake or build the value at run time:\n%s\n' \
        "$provider_shaped_literals" >&2
    exit 1
fi

# The service deploys from `main` on merge, while a client ships only when its
# tag is pushed, so a `HOSTED_API_FLOOR` above what a released client sends
# refuses that client before any build it could update to exists. So the floor
# may not pass the `HOSTED_API_VERSION` the newest `v*`, `host-v*`, `cli-v*`,
# or `ios-v*` tag was built with. A build from before `client-identity.ts`
# sends no version and is served at every floor, so a tag without the file is
# passed over; one whose version can no longer be read fails. Note that the
# tags and files are read from GitHub rather than the checkout, which CI clones
# shallow and without tags, and which a shallow fetch here would cut the
# history of; and that a TestFlight build dispatched with no tag is not seen.
api_floor=$(sed -n 's/^const HOSTED_API_FLOOR = \([0-9][0-9]*\);$/\1/p' \
    "$APP_REPO_ROOT/packages/service/src/orpc/handler.ts")
if [[ -z "$api_floor" ]]; then
    printf 'error: HOSTED_API_FLOOR is no longer a literal in packages/service/src/orpc/handler.ts\n' >&2
    exit 1
fi
released_tags=$(git ls-remote --tags --refs https://github.com/ReviewStage/vespin.git | sed -n 's|^.*refs/tags/||p')
for client_prefix in v host-v cli-v ios-v; do
    newest_tag=$(grep -E "^${client_prefix}[0-9]+\.[0-9]+\.[0-9]+$" <<<"$released_tags" | sort -V | tail -n 1 || true)
    [[ -z "$newest_tag" ]] && continue
    identity_response=$(curl -sS -w '\n%{http_code}' \
        "https://raw.githubusercontent.com/ReviewStage/vespin/$newest_tag/packages/features/src/client-identity.ts")
    identity_status=${identity_response##*$'\n'}
    [[ "$identity_status" == 404 ]] && continue
    if [[ "$identity_status" != 200 ]]; then
        printf 'error: could not read client-identity.ts at %s (HTTP %s)\n' "$newest_tag" "$identity_status" >&2
        exit 1
    fi
    released_version=$(sed -n 's/^export const HOSTED_API_VERSION = \([0-9][0-9]*\)[^0-9].*$/\1/p' <<<"${identity_response%$'\n'*}")
    if [[ -z "$released_version" ]]; then
        printf 'error: HOSTED_API_VERSION can no longer be read from client-identity.ts at %s\n' "$newest_tag" >&2
        exit 1
    fi
    if ((api_floor > released_version)); then
        printf 'error: HOSTED_API_FLOOR is %s, but %s, the newest release of its client, sends hosted API %s; release every client at %s before raising the floor (AGENTS.md, "Breaking the hosted wire")\n' \
            "$api_floor" "$newest_tag" "$released_version" "$api_floor" >&2
        exit 1
    fi
done

printf 'Repository contract checks passed.\n'
