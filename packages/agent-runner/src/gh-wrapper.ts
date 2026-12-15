import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { RUNNER_ENV } from "./protocol.js";

const BAKED_GH_WRAPPER = "/usr/local/bin/gh";

const FALLBACK_DIR_PARTS = [".config", "vespin", "bin"] as const;

const WRAPPER_NAME = "gh";

const WRAPPER_MODE = 0o755;

const UNREWRITTEN_ORIGIN = "git config --get remote.origin.url";

export const LAZY_GH_WRAPPER_SCRIPT = [
  "#!/usr/bin/env bash",
  `if [ -z "\${GH_TOKEN:-}" ] && [ -z "\${GITHUB_TOKEN:-}" ] && [ -n "\${${RUNNER_ENV.GIT_CREDENTIAL_URL}:-}" ] && [ -n "\${${RUNNER_ENV.GIT_CREDENTIAL_TOKEN}:-}" ]; then`,
  "  ask=$'protocol=https\\nhost=github.com\\n'",
  `  if remote="$(${UNREWRITTEN_ORIGIN} 2>/dev/null)"; then`,
  '    case "$remote" in',
  "      https://github.com/*)",
  '        repo_path="${remote#https://github.com/}"',
  '        repo_path="${repo_path%/}"',
  '        repo_path="${repo_path%.git}.git"',
  "        ask=\"${ask}path=${repo_path}\"$'\\n'",
  "        ;;",
  "    esac",
  "  fi",
  `  token="\${${RUNNER_ENV.GIT_CREDENTIAL_TOKEN}//\\\\/\\\\\\\\}"`,
  '  token="${token//\\"/\\\\\\"}"',
  "  token=\"${token//$'\\n'/}\"",
  "  token=\"${token//$'\\r'/}\"",
  `  if answer="$(printf 'header = "Authorization: Bearer %s"\\n' "$token" | curl -q --fail --silent --max-time 10 -X POST --data-raw "$ask" -K - "$${RUNNER_ENV.GIT_CREDENTIAL_URL}")"; then`,
  '    while IFS= read -r line || [ -n "$line" ]; do',
  '      case "$line" in',
  "        password=*)",
  '          pw="${line#password=}"',
  '          if [ -n "$pw" ]; then',
  '            GH_TOKEN="$pw"',
  "            export GH_TOKEN",
  "          fi",
  "          break",
  "          ;;",
  "      esac",
  '    done <<< "$answer"',
  "  fi",
  "fi",
  'real_gh=""',
  'self="${BASH_SOURCE[0]}"',
  'IFS=: read -ra dirs <<< "${PATH:-}"',
  'for dir in "${dirs[@]}"; do',
  '  [ -z "$dir" ] && continue',
  '  candidate="${dir%/}/gh"',
  '  if [ -x "$candidate" ] && [ ! "$candidate" -ef "$self" ]; then',
  '    real_gh="$candidate"',
  "    break",
  "  fi",
  "done",
  '[ -n "$real_gh" ] || real_gh=/usr/bin/gh',
  'exec "$real_gh" "$@"',
  "",
].join("\n");

function hasBakedWrapper(bakedPath: string): boolean {
  try {
    const baked = readFileSync(bakedPath, "utf8");

    return baked.includes(RUNNER_ENV.GIT_CREDENTIAL_URL) && baked.includes(UNREWRITTEN_ORIGIN);
  } catch {
    return false;
  }
}

function prependPath(directory: string, path: string | undefined): string {
  if (path === undefined || path === "") return directory;
  const entries = path.split(delimiter);

  if (entries[0] === directory) return path;

  return `${directory}${delimiter}${path}`;
}

export function ensureGhWrapperPath(
  env: Readonly<Record<string, string | undefined>>,
  bakedPath: string = BAKED_GH_WRAPPER,
): string | undefined {
  const url = env[RUNNER_ENV.GIT_CREDENTIAL_URL];
  const token = env[RUNNER_ENV.GIT_CREDENTIAL_TOKEN];
  const home = env.HOME;

  if (
    url === undefined ||
    url === "" ||
    token === undefined ||
    token === "" ||
    home === undefined ||
    home === ""
  ) {
    return undefined;
  }

  if (hasBakedWrapper(bakedPath)) return undefined;

  const binDir = join(home, ...FALLBACK_DIR_PARTS);
  const wrapperPath = join(binDir, WRAPPER_NAME);

  const tempPath = join(
    binDir,
    `.${WRAPPER_NAME}.${process.pid}.${randomBytes(4).toString("hex")}`,
  );

  try {
    mkdirSync(binDir, { recursive: true });
    writeFileSync(tempPath, LAZY_GH_WRAPPER_SCRIPT, { mode: WRAPPER_MODE });
    chmodSync(tempPath, WRAPPER_MODE);
    renameSync(tempPath, wrapperPath);
  } catch {
    try {
      unlinkSync(tempPath);
    } catch {}

    return undefined;
  }

  return prependPath(binDir, env.PATH);
}
