#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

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
        "pool-rows.ts",
        "task-list-windows.ts",
        "open-task-count.ts",
        "fixture-stage.ts",
        "fixture-inbox.ts",
        "follow-stream.ts",
        "task-code-remote.ts",
        "kept-sqlite.ts",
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

pnpm --dir "$APP_REPO_ROOT/apps/web" exec tsx scripts/function-rewrites.ts --check

pnpm --dir "$APP_REPO_ROOT/packages/settings" exec tsx scripts/shortcuts-docs.ts --check
node "$APP_REPO_ROOT/apps/docs/scripts/style-check.mjs"
pnpm --dir "$APP_REPO_ROOT/packages/service" exec tsx scripts/agent-plugin.ts --check

pnpm --dir "$APP_REPO_ROOT/packages/service" exec tsx scripts/member-mcp-docs.ts --check
pnpm --dir "$APP_REPO_ROOT/apps/cli" exec tsx scripts/cli-docs.ts --check

node "$APP_REPO_ROOT/scripts/maestro-launch-waits.mjs"

node "$APP_REPO_ROOT/scripts/tsconfig-references.mjs" --check

node "$APP_REPO_ROOT/packages/brand/scripts/generate-surface-shared.mjs" --check

pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/native-provider-marks.ts --check

pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/loop-frames.ts --check

(cd "$APP_REPO_ROOT" && node --import tsx tools/polish/tip-clips-check.ts)

pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/native-manager-faces.ts --check

pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/emoji-data.ts --check

if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${GITHUB_SHA:-}" ] && [ -z "${STRICT_READ_SETS_BASE:-}" ]; then
  git -C "$APP_REPO_ROOT" fetch --quiet --no-tags --depth=2 origin "$GITHUB_SHA"
  export STRICT_READ_SETS_BASE="$GITHUB_SHA^1"
fi
pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/strict-read-sets.ts --check

if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${GITHUB_SHA:-}" ]; then
  git -C "$APP_REPO_ROOT" fetch --quiet --no-tags --depth=2 origin "$GITHUB_SHA"
  export FETCHED_READS_BASE="${FETCHED_READS_BASE:-$GITHUB_SHA^1}"
  export OVERLAY_BASELINE_BASE="${OVERLAY_BASELINE_BASE:-$GITHUB_SHA^1}"
  export HOOK_DEPS_BASELINE_BASE="${HOOK_DEPS_BASELINE_BASE:-$GITHUB_SHA^1}"
fi
pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/fetched-reads.ts

pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/loopback-page.ts --check

pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/boot-frame.ts --check

if ! (cd "$APP_REPO_ROOT" && git ls-files -z -- '*.css' '*.sh' '*.bash' '*.swift' '*.yml' '*.yaml' \
    '*.json' '*.jsonc' '*.html' '*.rb' '*.podspec' '*.py' '**/Podfile' '**/Gemfile' '**/Fastfile' \
    .agents tools/oxlint/vespin |
    env -u INIT_CWD xargs -0 node tools/strip-comments/src/cli.ts --check); then
  printf 'error: the files above hold comments, which vespin/no-comments bans where oxlint cannot see (CSS, shell, Swift, YAML, JSON, HTML, Ruby, Python): strip them with `pnpm --filter @repo/strip-comments strip <file>`; only a comment a tool reads stays (tools/strip-comments/src/rules.ts)\n' >&2
  exit 1
fi

pnpm --dir "$APP_REPO_ROOT/apps/web" exec tsx scripts/api-callers.ts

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

untagged_flows=$(find "$APP_REPO_ROOT/apps/mobile/maestro" "$APP_REPO_ROOT/apps/mobile/maestro/notification" \
    -maxdepth 1 -name '*.yaml' ! -name config.yaml \
    -exec grep -LE '^tags: \[[a-z-]+(, [a-z-]+)*\]$' {} + | sort | sed "s#^$APP_REPO_ROOT/##" || true)
if [[ -n "$untagged_flows" ]]; then
    printf 'error: a Maestro flow names no features on a `tags: [<tag>, <tag>]` line, which `simulator-screenshots.sh --tags` picks it by:\n%s\n' \
        "$untagged_flows" >&2
    exit 1
fi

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

sandbox_sdk_names() {
    grep -rnE --include='*.ts' --include='*.tsx' --include='*.mjs' --include='package.json' \
        --exclude-dir=node_modules "$1" \
        "$APP_REPO_ROOT/apps" "$APP_REPO_ROOT/packages" "$APP_REPO_ROOT/tools" |
        grep -vE "^$APP_REPO_ROOT/($2|packages/sandbox/package\.json:)" || true
}
sandbox_sdk_escapes=$(
    sandbox_sdk_names '"@computesdk/' 'packages/sandbox/src/provider/'
    sandbox_sdk_names '"computesdk"' 'packages/sandbox/src/'
    sandbox_sdk_names '"@vercel/oidc"' 'packages/sandbox/src/(provider|vercel-usage)/'
    sandbox_sdk_names '"@vercel/sandbox"' '(tools/claude-code-probe/|packages/sandbox/src/(provider|vercel-usage)/)'
)
sandbox_repository_reaches=$(grep -rnoE --include='*.ts' '(from|import) "@repo/[a-z-]+' \
    "$APP_REPO_ROOT/packages/sandbox/src" | grep -v '"@repo/wire$' || true)
if [[ -n "$sandbox_sdk_escapes" || -n "$sandbox_repository_reaches" ]]; then
    printf 'error: only packages/sandbox/src/provider/ names a ComputeSDK provider, only packages/sandbox/src/ names computesdk, only its provider/ and vercel-usage/ name @vercel/oidc, only its provider/ and vercel-usage/ and tools/claude-code-probe/ name @vercel/sandbox, and @repo/sandbox reaches no workspace package but @repo/wire:\n%s%s\n' \
        "${sandbox_sdk_escapes:+$sandbox_sdk_escapes$'\n'}" "$sandbox_repository_reaches" >&2
    exit 1
fi

renderer_escapes=$(grep -ranE 'from "(#main/|node:)' \
    "$APP_REPO_ROOT/apps/desktop/src/renderer" "$APP_REPO_ROOT/packages/panel/src" |
    grep -vE '\.test\.tsx?:[0-9]+:import .*"node:' || true)
if [[ -n "$renderer_escapes" ]]; then
    printf 'error: the renderer is sandboxed — it reaches the main process only through the shared bridge and wire modules:\n%s\n' \
        "$renderer_escapes" >&2
    exit 1
fi

malformed_release_headings=$(grep -E '^## ' "$APP_REPO_ROOT/CHANGELOG.md" |
    grep -vE '^## [0-9]+\.[0-9]+\.[0-9]+ — [0-9]{4}-[0-9]{2}-[0-9]{2}$' || true)
if [[ -n "$malformed_release_headings" ]]; then
    printf 'error: CHANGELOG.md release headings must read "## <version> — <YYYY-MM-DD>":\n%s\n' \
        "$malformed_release_headings" >&2
    exit 1
fi

literal_effect_versions=$(grep -rnE '"effect": *"[^c]' --include=package.json \
    --exclude-dir=node_modules \
    "$APP_REPO_ROOT/apps" "$APP_REPO_ROOT/packages" "$APP_REPO_ROOT/tools" || true)
if [[ -n "$literal_effect_versions" ]]; then
    printf 'error: "effect" must be declared as "catalog:", never a literal version:\n%s\n' \
        "$literal_effect_versions" >&2
    exit 1
fi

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

node_reaching_effect=$(grep -rEn --include='*.ts' --include='*.tsx' \
    '"(@effect/platform-node|effect/sql)' \
    "$APP_REPO_ROOT/apps/desktop/src/renderer" "$APP_REPO_ROOT/packages/panel/src" || true)
if [[ -n "$node_reaching_effect" ]]; then
    printf 'error: @effect/platform-node and effect/sql reach node: modules and must not be imported by the renderer — put the layer behind the runtime edge that builds it:\n%s\n' \
        "$node_reaching_effect" >&2
    exit 1
fi

(cd "$APP_REPO_ROOT" && node --import tsx tools/oxlint/vespin/repository-guard.ts)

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
  const kept = /labelledBy|AnalyserNode|createAnalyser|NSUserCancelledError|Task\.isCancelled|touchesCancelled|documentPickerWasCancelled|tasks\.colourCode|grey_(?:heart|question|exclamation)|["\x27`]cancelled["\x27`]|cancelled\??:|"cancelled" in|\bcancelled\(\)/g;
  const skipped = /^(pnpm-lock\.yaml|patches\/|packages\/database\/migrations\/|packages\/agent-runner\/src\/codex-protocol\/|packages\/host\/src\/node\/smolvm\/smolvm-api\.ts$|packages\/features\/src\/generated\/emoji-data\.ts$|scripts\/repository-checks\.sh$)|\.patch$/;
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

share_extension="$APP_REPO_ROOT/apps/mobile/share-extension"
share_token_reads=$(grep -rno --include='*.swift' 'ShareToken\.read()' "$share_extension" \
    "$APP_REPO_ROOT/apps/mobile/modules/share-extension" | sed "s|^$APP_REPO_ROOT/||" || true)
if [[ "$(grep -c . <<<"$share_token_reads")" != 1 || "$share_token_reads" != apps/mobile/share-extension/ShareViewController.swift:* ]]; then
    printf 'error: the share extension reads its token once, in ShareViewController.swift'"'"'s accessToken; found:\n%s\n' \
        "$share_token_reads" >&2
    exit 1
fi
share_token_asks=$(grep -rno 'accessToken()' "$APP_REPO_ROOT/apps/mobile/src/share" "$APP_REPO_ROOT/apps/mobile/share.ts" |
    sed "s|^$APP_REPO_ROOT/||" | grep -v '^apps/mobile/src/share/share-extension-module.ts:' || true)
if [[ "$(grep -c . <<<"$share_token_asks")" != 1 || "$share_token_asks" != apps/mobile/src/share/share-extension-page.tsx:* ]]; then
    printf 'error: the share page asks for the token in one place, share-extension-page.tsx'"'"'s currentToken; found:\n%s\n' \
        "$share_token_asks" >&2
    exit 1
fi
share_logs=$( (grep -rnE '\b(Logger|os_log|NSLog|print|debugPrint|dump)\(' "$share_extension" "$APP_REPO_ROOT/apps/mobile/modules/share-extension" \
    "$APP_REPO_ROOT/apps/mobile/modules/share-token/ios/ShareToken.swift" |
    grep -v '^[^:]*/ShareGate\.swift:' || true; grep -nE '\bconsole\.' "$APP_REPO_ROOT"/apps/mobile/src/share/share-extension-*.ts* \
    "$APP_REPO_ROOT/apps/mobile/src/share/share-page.tsx" "$APP_REPO_ROOT/apps/mobile/share.ts" || true) | sed "s|^$APP_REPO_ROOT/||")
if [[ -n "$share_logs" ]]; then
    printf 'error: the share extension logs nothing but its own measure (ShareGate.swift), since what it holds may be the token:\n%s\n' \
        "$share_logs" >&2
    exit 1
fi

api_floor=$(sed -n 's/^const HOSTED_API_FLOOR = \([0-9][0-9]*\);$/\1/p' \
    "$APP_REPO_ROOT/packages/service/src/orpc/handler.ts")
if [[ -z "$api_floor" ]]; then
    printf 'error: HOSTED_API_FLOOR is no longer a literal in packages/service/src/orpc/handler.ts\n' >&2
    exit 1
fi
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
    git -C "$APP_REPO_ROOT" fetch --quiet --depth=1 --filter=blob:none origin 'refs/tags/*:refs/tags/*'
fi
released_tags=$(git -C "$APP_REPO_ROOT" tag --list)
client_identity=packages/features/src/client-identity.ts
for client_prefix in v host-v cli-v ios-v; do
    newest_tag=$(grep -E "^${client_prefix}[0-9]+\.[0-9]+\.[0-9]+$" <<<"$released_tags" | sort -V | tail -n 1 || true)
    [[ -z "$newest_tag" ]] && continue
    identity_entry=$(git -C "$APP_REPO_ROOT" ls-tree --full-tree "refs/tags/$newest_tag" -- "$client_identity")
    [[ -z "$identity_entry" ]] && continue
    identity_source=$(git -C "$APP_REPO_ROOT" show "refs/tags/$newest_tag:$client_identity")
    released_version=$(sed -n 's/^export const HOSTED_API_VERSION = \([0-9][0-9]*\)[^0-9].*$/\1/p' <<<"$identity_source")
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

node --input-type=module -e '
  import { execFileSync } from "node:child_process";
  import { readFileSync } from "node:fs";
  const writes = ["updateAgentChoice", "updateAgentChoiceCommitted", "recordConversationRuntime"];
  const allowed = new Set([
    "packages/service/src/agents/agent-change.ts",
    "packages/service/src/agents/coder-host/switch.ts",
  ]);
  const imports = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["\x27]@repo\/database\/models\/agent-store["\x27]/g;
  const repository = process.argv[1];
  const files = execFileSync("git", ["-C", repository, "ls-files", "*.ts", "*.tsx"], { encoding: "utf8" }).split("\n");
  const offenders = [];
  for (const file of files) {
    if (file === "" || allowed.has(file) || file.startsWith("packages/database/")) continue;
    const text = readFileSync(`${repository}/${file}`, "utf8");
    for (const found of text.matchAll(imports)) {
      const names = found[1].split(",").map((name) => name.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]);
      for (const name of names) if (writes.includes(name)) offenders.push(`${file}: ${name}`);
    }
  }
  if (offenders.length > 0) {
    console.error(`error: write an agent\x27s model through agentChoiceWritten (agent-change.ts) or a switch (switch.ts), never the store\x27s write itself:\n${offenders.join("\n")}`);
    process.exit(1);
  }
' "$APP_REPO_ROOT"

privacy_word_budget=2000
privacy_words=$(wc -w <"$APP_REPO_ROOT/PRIVACY.md")
if ((privacy_words > privacy_word_budget)); then
    printf 'error: PRIVACY.md is %s words, over its %s-word budget: name categories, not features, and cut a sentence for each one you add (AGENTS.md).\n' \
        "$privacy_words" "$privacy_word_budget" >&2
    exit 1
fi

concurrent_migrations=$(git -C "$APP_REPO_ROOT" ls-files 'packages/database/migrations/*.sql' | while IFS= read -r file; do
    perl -0777 -pe 's{(\x27(?:[^\x27]|\x27\x27)*\x27)|/\*.*?\*/|--[^\n]*}{defined $1 ? $1 : "\n" x ($& =~ tr/\n//)}gse' "$APP_REPO_ROOT/$file" | grep -niE '\bCONCURRENTLY\b' | sed "s|^|$file:|" || true
done)
if [[ -n "$concurrent_migrations" ]]; then
    printf 'error: migrations run inside one transaction, so CONCURRENTLY is invalid in migration SQL:\n%s\n' \
        "$concurrent_migrations" >&2
    exit 1
fi

forbidden_tracked=$(git -C "$APP_REPO_ROOT" ls-files apps/web/api apps/mobile/ios)
if [[ -n "$forbidden_tracked" ]]; then
    printf 'error: generated or unowned paths must not be committed under apps/web/api or apps/mobile/ios:\n%s\n' \
        "$forbidden_tracked" >&2
    exit 1
fi

member_access() {
    local pattern=$1
    shift
    git -C "$APP_REPO_ROOT" grep -lzE "${pattern%%\\s*}" -- "$@" | while IFS= read -r -d '' file; do
        perl -0777 -ne 'while (/'"$pattern"'/g) { printf "%s:%d: %s\n", $ARGV, 1 + (substr($_, 0, $-[0]) =~ tr/\n//), $& =~ s/\s+//gr }' \
            "$APP_REPO_ROOT/$file" | sed "s|^$APP_REPO_ROOT/||"
    done || true
}

json_schema_make=$(member_access '\bJSONSchema\s*\.\s*make\b' 'packages/**/*.ts' 'packages/**/*.tsx' 'apps/**/*.ts' 'apps/**/*.tsx')
if [[ -n "$json_schema_make" ]]; then
    printf 'error: use @repo/wire JSON Schema helpers instead of Effect JSONSchema.make:\n%s\n' \
        "$json_schema_make" >&2
    exit 1
fi

mobile_use_dom=$(git -C "$APP_REPO_ROOT" grep -n "['\"]use dom['\"]" -- 'apps/mobile/src' || true)
if [[ -n "$mobile_use_dom" ]]; then
    printf 'error: apps/mobile/src must not use the "use dom" directive:\n%s\n' \
        "$mobile_use_dom" >&2
    exit 1
fi

host_layer_merge=$(member_access '\bLayer\s*\.\s*merge(All)?\b' 'packages/host/src/compose-host.ts')
if [[ -n "$host_layer_merge" ]]; then
    printf 'error: packages/host/src/compose-host.ts builds layers sequentially for reverse teardown, never via Layer.merge:\n%s\n' \
        "$host_layer_merge" >&2
    exit 1
fi

sync_transactions=$(git -C "$APP_REPO_ROOT" grep -nE '\b(createOptimisticAction|createTransaction)\b' -- 'packages/sync/src' || true)
if [[ -n "$sync_transactions" ]]; then
    printf 'error: packages/sync/src must not use TanStack optimistic actions or transactions:\n%s\n' \
        "$sync_transactions" >&2
    exit 1
fi

forbidden_css_features=$(git -C "$APP_REPO_ROOT" grep -nE '@starting-style|scroll-snap-type' -- '*.css' || true)
if [[ -n "$forbidden_css_features" ]]; then
    printf 'error: @starting-style and scroll-snap-type are disallowed in stylesheets:\n%s\n' \
        "$forbidden_css_features" >&2
    exit 1
fi

anti_slop_suppression_baseline='3 apps/mobile/src/host/expo-file-system.ts anti-slop-effect/no-manual-tagged-construction
2 apps/web/src/app/local-storage-file-system.ts anti-slop-effect/no-manual-tagged-construction
1 packages/agent-runner/src/testing/fake-agy.ts anti-slop-effect/no-manual-tagged-construction
1 packages/agent-runner/src/testing/fake-app-server.ts anti-slop-effect/no-manual-tagged-construction
1 packages/host/src/compose-local-agents.test.ts anti-slop-effect/no-manual-tagged-construction
1 packages/host/src/compose-this-mac-host.test.ts anti-slop-effect/no-manual-tagged-construction
1 packages/host/src/node/armed-watch.ts anti-slop-effect/no-manual-tagged-construction
1 packages/host/src/settings-store.test.ts anti-slop-effect/no-manual-tagged-construction
1 packages/host/src/testing/memory-file-system.ts anti-slop-effect/no-manual-tagged-construction
1 packages/host/src/testing/scripted-spawner.ts anti-slop-effect/no-manual-tagged-construction
5 packages/ui-native/src/button.tsx anti-slop/no-shape-in-symbol-names
1 packages/ui-native/src/card.tsx anti-slop/no-shape-in-symbol-names
1 packages/ui-native/src/glass-bar.tsx anti-slop/no-shape-in-symbol-names
1 packages/ui-native/src/home-tiles.tsx anti-slop/no-shape-in-symbol-names
2 packages/ui-native/src/icon-picker.tsx anti-slop/no-shape-in-symbol-names
4 packages/ui-native/src/manager-face-picker.tsx anti-slop/no-shape-in-symbol-names
1 packages/ui-native/src/marks.tsx anti-slop/no-shape-in-symbol-names
1 packages/ui-native/src/thread-page.tsx anti-slop/no-shape-in-symbol-names
2 tools/oxlint/vespin/shared/press-guard.test.ts anti-slop/no-runtime-typeof'
node --input-type=module -e '
  import { execFileSync } from "node:child_process";
  import { readFileSync } from "node:fs";
  const repository = process.argv[1];
  const allowed = new Map(
    process.argv[2].trim().split("\n").map((line) => {
      const [count, file, rule] = line.trim().split(/\s+/);
      return [`${file} ${rule}`, Number(count)];
    }),
  );
  const directives = [
    /\/\/\s*(?:eslint|oxlint)-disable(?:-next-line|-line)?(?![\w-])([^\n]*)/g,
    /\/\*\s*(?:eslint|oxlint)-disable(?:-next-line|-line)?(?![\w-])([\s\S]*?)\*\//g,
  ];
  let listed = "";
  try {
    listed = execFileSync(
      "git",
      ["-C", repository, "grep", "-l", "--all-match", "-e", "-disable", "-e", "anti-slop"],
      { encoding: "utf8" },
    );
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  const found = new Map();
  for (const file of listed.split("\n").filter((line) => line.length > 0)) {
    const text = readFileSync(`${repository}/${file}`, "utf8");
    for (const directive of directives) {
      for (const match of text.matchAll(directive)) {
        const rules = (match[1].split("--")[0] ?? "").split(/[\s,]+/);
        for (const rule of rules.filter((name) => /^anti-slop(?:-effect)?\//.test(name))) {
          const key = `${file} ${rule}`;
          found.set(key, (found.get(key) ?? 0) + 1);
        }
      }
    }
  }
  const problems = [];
  for (const [key, count] of found) {
    const limit = allowed.get(key) ?? 0;
    if (count > limit) problems.push(`  ${key}: ${count} found, ${limit} allowed`);
  }
  for (const [key, limit] of allowed) {
    const count = found.get(key) ?? 0;
    if (count < limit) problems.push(`  ${key}: ${count} found, ${limit} allowed; lower the allowlist entry to ${count}`);
  }
  if (problems.length > 0) {
    console.error(
      `error: a disable comment must not silence an anti-slop rule; fix the code the rule flags instead.\nCounts differ from the allowlist in scripts/repository-checks.sh, keyed by file and rule:\n${problems.sort().join("\n")}`,
    );
    process.exit(1);
  }
' "$APP_REPO_ROOT" "$anti_slop_suppression_baseline"

node --input-type=module -e '
  import { readdirSync, readFileSync, existsSync } from "node:fs";
  const repository = process.argv[1];
  const syncPkg = JSON.parse(readFileSync(`${repository}/packages/sync/package.json`, "utf8"));
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    for (const dep of Object.keys(syncPkg[field] ?? {})) {
      if (dep.startsWith("@repo/")) {
        console.error(`error: packages/sync/package.json must not depend on workspace package ${dep}`);
        process.exit(1);
      }
    }
  }
  const tsExports = [];
  for (const dir of readdirSync(`${repository}/packages`)) {
    if (dir === "brand") continue;
    const pkgPath = `${repository}/packages/${dir}/package.json`;
    if (!existsSync(pkgPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    const walk = (value, key = "") => {
      if (key === "types") return;
      if (typeof value === "string" && value.endsWith(".ts")) {
        tsExports.push(`packages/${dir}/package.json (${key}): ${value}`);
      } else if (value && typeof value === "object") {
        for (const [childKey, childValue] of Object.entries(value)) walk(childValue, childKey);
      }
    };
    walk(pkg.exports);
  }
  if (tsExports.length > 0) {
    console.error(`error: package exports must point to .js entries, never .ts:\n${tsExports.join("\n")}`);
    process.exit(1);
  }
' "$APP_REPO_ROOT"

printf 'Repository contract checks passed.\n'
