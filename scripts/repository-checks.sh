#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

check_outputs=$(mktemp -d)
check_limit=$(getconf _NPROCESSORS_ONLN)
check_pids=()

check() {
    while (($(jobs -rp | wc -l) >= check_limit)); do sleep 0.1; done
    "$@" >"$check_outputs/${#check_pids[@]}" 2>&1 &
    check_pids+=($!)
}

finish_checks() {
    local index failed=0
    for ((index = 0; index < ${#check_pids[@]}; index++)); do
        wait "${check_pids[$index]}" || failed=1
        cat "$check_outputs/$index"
    done
    check_pids=()
    return "$failed"
}

trap 'finish_checks || true; rm -rf "$check_outputs"' EXIT

in_root() {
    cd "$APP_REPO_ROOT"
    "$@"
}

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

check pnpm --dir "$APP_REPO_ROOT/apps/web" exec tsx scripts/function-rewrites.ts --check

check pnpm --dir "$APP_REPO_ROOT/packages/settings" exec tsx scripts/shortcuts-docs.ts --check
check node "$APP_REPO_ROOT/apps/docs/scripts/style-check.mjs"
check pnpm --dir "$APP_REPO_ROOT/packages/service" exec tsx scripts/agent-plugin.ts --check

check pnpm --dir "$APP_REPO_ROOT/packages/service" exec tsx scripts/member-mcp-docs.ts --check
check pnpm --dir "$APP_REPO_ROOT/apps/cli" exec tsx scripts/cli-docs.ts --check

check node "$APP_REPO_ROOT/scripts/maestro-launch-waits.mjs"

check node "$APP_REPO_ROOT/scripts/tsconfig-references.mjs" --check

check node "$APP_REPO_ROOT/packages/brand/scripts/generate-surface-shared.mjs" --check

check pnpm --dir "$APP_REPO_ROOT/packages/panel" exec tsx --tsconfig ../../tsconfig.base.json scripts/native-provider-marks.ts --check

check pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/loop-frames.ts --check

check in_root node --import tsx tools/polish/tip-clips-check.ts

check pnpm --dir "$APP_REPO_ROOT/packages/panel" exec tsx --tsconfig ../../tsconfig.base.json scripts/native-manager-faces.ts --check

check pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/emoji-data.ts --check

if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${GITHUB_SHA:-}" ] && [ -z "${STRICT_READ_SETS_BASE:-}" ]; then
  git -C "$APP_REPO_ROOT" fetch --quiet --no-tags --depth=2 origin "$GITHUB_SHA"
  export STRICT_READ_SETS_BASE="$GITHUB_SHA^1"
fi
check pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/strict-read-sets.ts --check

if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${GITHUB_SHA:-}" ]; then
  git -C "$APP_REPO_ROOT" fetch --quiet --no-tags --depth=2 origin "$GITHUB_SHA"
  export FETCHED_READS_BASE="${FETCHED_READS_BASE:-$GITHUB_SHA^1}"
  export OVERLAY_BASELINE_BASE="${OVERLAY_BASELINE_BASE:-$GITHUB_SHA^1}"
  export HOOK_DEPS_BASELINE_BASE="${HOOK_DEPS_BASELINE_BASE:-$GITHUB_SHA^1}"
  export PACKAGE_LAYERS_BASELINE_BASE="${PACKAGE_LAYERS_BASELINE_BASE:-$GITHUB_SHA^1}"
  export CONTRACT_SHAPE_TAGS_BASE="${CONTRACT_SHAPE_TAGS_BASE:-$GITHUB_SHA^1}"
  export BUDGETS_BASE="${BUDGETS_BASE:-$GITHUB_SHA^1}"
fi
check pnpm --dir "$APP_REPO_ROOT/packages/features" exec tsx scripts/fetched-reads.ts

contract_shape_tags=packages/features/scripts/contract-shape-older-tags.txt
if [[ -n "${CONTRACT_SHAPE_TAGS_BASE:-}" ]] &&
    git -C "$APP_REPO_ROOT" cat-file -e "$CONTRACT_SHAPE_TAGS_BASE:$contract_shape_tags" 2>/dev/null; then
    added_shape_tags=$(comm -13 \
        <(git -C "$APP_REPO_ROOT" show "$CONTRACT_SHAPE_TAGS_BASE:$contract_shape_tags" | sort) \
        <(sort "$APP_REPO_ROOT/$contract_shape_tags"))
    if [[ -n "$added_shape_tags" ]]; then
        printf 'error: %s only shrinks, and these tags were added to it:\n%s\n' \
            "$contract_shape_tags" "$added_shape_tags" >&2
        exit 1
    fi
fi

newest_tag() {
    if [[ "${GITHUB_ACTIONS:-}" != "true" ]]; then
        git tag --list "$1[0-9]*" --sort=-v:refname | sed -n 1p
        return
    fi
    local tag
    tag=$(git ls-remote --tags --refs --sort=-v:refname origin "refs/tags/$1[0-9]*" |
        sed -n '1s#.*refs/tags/##p')
    if [[ -n "$tag" ]]; then
        git fetch --quiet --no-tags --depth=1 origin "+refs/tags/$tag:refs/tags/$tag"
    fi
    printf '%s\n' "$tag"
}

compare_contract_shapes() (
    set -euo pipefail
    cd "$APP_REPO_ROOT"
    shapes=$(mktemp -d)
    trap 'for tree in "$shapes"/*/; do
        [[ ! -e "$tree/.git" ]] || git worktree remove --force "$tree"
    done
    rm -rf "$shapes"' EXIT
    pnpm --silent --dir packages/features exec tsx scripts/contract-shape.ts "$shapes/head.json"
    broken=0
    for family in v host-v cli-v ios-v; do
        tag=$(newest_tag "$family")
        if [[ -z "$tag" ]]; then
            printf 'error: no %s* tag to compare the hosted contract with; run `git fetch --tags`\n' "$family" >&2
            broken=1
            continue
        fi
        if ! git cat-file -e "$tag:packages/features/scripts/contract-shape.ts" 2>/dev/null; then
            if grep -qxF "$tag" "$contract_shape_tags"; then
                printf 'contract-shape: skipped %s, which is older than the snapshot script\n' "$tag"
            else
                printf 'error: %s holds no contract-shape.ts and %s does not name it\n' "$tag" "$contract_shape_tags" >&2
                broken=1
            fi
            continue
        fi
        commit=$(git rev-parse "$tag^{commit}")
        tree="$shapes/$commit"
        if [[ ! -e "$tree" ]]; then
            git worktree add --quiet --detach "$tree" "$commit"
            pnpm --dir "$tree" install --silent --frozen-lockfile --prefer-offline --ignore-scripts \
                --filter '@repo/features...'
            pnpm --silent --dir "$tree/packages/features" exec tsx scripts/contract-shape.ts "$shapes/$commit.json"
        fi
        pnpm --silent --dir packages/features exec tsx scripts/contract-shape-diff.ts \
            "$tag" "$tree" "$shapes/$commit.json" "$shapes/head.json" || broken=1
    done
    exit "$broken"
)

contract_shapes() {
    CONTRACT_SHAPE_BREAK=warning
    set +e
    compare_contract_shapes
    contract_shape_status=$?
    set -e
    if ((contract_shape_status != 0)); then
        printf '::%s::The hosted contract does not hold what a released client uses, or could not be compared: see contract-shape above\n' \
            "$CONTRACT_SHAPE_BREAK"
        if [[ "$CONTRACT_SHAPE_BREAK" == error ]]; then
            return 1
        fi
    fi
}
check contract_shapes

check pnpm --dir "$APP_REPO_ROOT/packages/panel" exec tsx --tsconfig ../../tsconfig.base.json scripts/loopback-page.ts --check

check pnpm --dir "$APP_REPO_ROOT/packages/ui" exec tsx scripts/boot-frame.ts --check

stripped_comments() {
    if ! (cd "$APP_REPO_ROOT" && git ls-files -z -- '*.css' '*.sh' '*.bash' '*.swift' '*.yml' '*.yaml' \
        '*.json' '*.jsonc' '*.html' '*.rb' '*.podspec' '*.py' '**/Podfile' '**/Gemfile' '**/Fastfile' \
        .agents tools/oxlint/vespin |
        env -u INIT_CWD xargs -0 node tools/strip-comments/src/cli.ts --check); then
      printf 'error: the files above hold comments, which vespin/no-comments bans where oxlint cannot see (CSS, shell, Swift, YAML, JSON, HTML, Ruby, Python): strip them with `pnpm --filter @repo/strip-comments strip <file>`; only a comment a tool reads stays (tools/strip-comments/src/rules.ts)\n' >&2
      return 1
    fi
}
check stripped_comments

check pnpm --dir "$APP_REPO_ROOT/apps/web" exec tsx scripts/api-callers.ts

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

durable_testing_imports=$(grep -rnE 'from "@repo/durable-agent/testing"' --include='*.ts' --include='*.tsx' \
    --exclude-dir=node_modules "$APP_REPO_ROOT/apps" "$APP_REPO_ROOT/packages" |
    grep -vE '\.test\.tsx?:' || true)
if [[ -n "$durable_testing_imports" ]]; then
    printf 'error: @repo/durable-agent/testing is for tests alone; production code never imports it:\n%s\n' \
        "$durable_testing_imports" >&2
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

check node --input-type=module -e '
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

check node --input-type=module -e '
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
  if (!hashed.includes("turbo-platform.json")) {
    process.stderr.write(
      "error: turbo hashes no turbo-platform.json, so its cache hits would cross platforms: keep it in turbo.json globalDependencies, and written by the root prepare script\n",
    );
    process.exit(1);
  }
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

check in_root node --import tsx tools/oxlint/vespin/repository-guard.ts

check node --input-type=module -e '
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
  const kept = /labelledBy|AnalyserNode|createAnalyser|NSUserCancelledError|Task\.isCancelled|touchesCancelled|documentPickerWasCancelled|tasks\.colourCode|grey_(?:heart|question|exclamation)|["\x27`]cancelled["\x27`]|cancelled\??:|"cancelled" in|\bcancelled\(\)|\backnowledgement_delay_ms\b/g;
  const skipped = /^(pnpm-lock\.yaml|patches\/|packages\/database\/migrations\/|packages\/agent-runner\/src\/codex-protocol\/|packages\/device\/src\/node\/smolvm\/smolvm-api\.ts$|packages\/features\/src\/generated\/emoji-data\.ts$|scripts\/repository-checks\.sh$)|\.patch$/;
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
finish_checks

if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
    git -C "$APP_REPO_ROOT" fetch --quiet --depth=1 --filter=blob:none origin 'refs/tags/*:refs/tags/*'
fi
released_tags=$(git -C "$APP_REPO_ROOT" tag --list)
client_identity=packages/features/src/client-identity.ts
api_floor_before_grace=36
api_floor_grace_days=14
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
        printf 'error: HOSTED_API_FLOOR is %s, but %s, the newest release of its client, sends hosted API %s; release every client at %s before raising the floor (AGENTS.md, "Always")\n' \
            "$api_floor" "$newest_tag" "$released_version" "$api_floor" >&2
        exit 1
    fi
    ((api_floor > api_floor_before_grace)) || continue
    while read -r release_tag; do
        identity_source=$(git -C "$APP_REPO_ROOT" show "refs/tags/$release_tag:$client_identity")
        released_version=$(sed -n 's/^export const HOSTED_API_VERSION = \([0-9][0-9]*\)[^0-9].*$/\1/p' <<<"$identity_source")
        ((${released_version:-0} >= api_floor)) || break
        first_tag=$release_tag
    done < <(grep -E "^${client_prefix}[0-9]+\.[0-9]+\.[0-9]+$" <<<"$released_tags" | sort -rV)
    first_released_at=$(git -C "$APP_REPO_ROOT" for-each-ref --format='%(creatordate:unix)' "refs/tags/$first_tag")
    if (($(date +%s) - first_released_at < api_floor_grace_days * 86400)); then
        printf 'error: HOSTED_API_FLOOR is %s, but %s, the first release of its client to send it, is less than %s days old; wait before raising the floor\n' \
            "$api_floor" "$first_tag" "$api_floor_grace_days" >&2
        exit 1
    fi
done

check node --input-type=module -e '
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

check in_root node scripts/agent-doc-checks.mjs

finish_checks

printf 'Repository contract checks passed.\n'
