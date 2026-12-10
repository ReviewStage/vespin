import type { CommandAsk, CommandRun } from "@repo/sandbox";

export const UPLOAD_URL_VARIABLE = "VESPIN_UPLOAD_URL";

const SANDBOX_UPLOAD_EXIT = { NO_FILE: 3 } as const;

const UPLOAD_SECONDS = 200;

export const UPLOAD_FUNCTION = [
  "upload() {",
  `  printf 'url = "%s"\\n' "$${UPLOAD_URL_VARIABLE}" | timeout ${UPLOAD_SECONDS + 5} curl -sS --fail --max-time ${UPLOAD_SECONDS} -X PUT -T "$1" "\${headers[@]}" -o /dev/null -K -`,
  "}",
].join("\n");

const PROBE_SCRIPT = [
  "set -o pipefail",
  `[ -f "$1" ] && [ -r "$1" ] || exit ${SANDBOX_UPLOAD_EXIT.NO_FILE}`,
  'stat -c %s -- "$1"',
  `head -c "$2" -- "$1" | base64 | tr -d '\\n'`,
].join("\n");

const UPLOAD_SCRIPT = [
  "set -o pipefail",
  'f="$1"; shift',
  `[ -f "$f" ] && [ -r "$f" ] || exit ${SANDBOX_UPLOAD_EXIT.NO_FILE}`,
  'headers=(); for h in "$@"; do headers+=(-H "$h"); done',
  UPLOAD_FUNCTION,
  'upload "$f"',
].join("\n");

const PROBE_SCRIPT_NAME = "probe-file";
const UPLOAD_SCRIPT_NAME = "upload-file";

export interface SandboxUpload {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

export interface FileProbe {
  readonly size: number;
  readonly head: Uint8Array;
}

export function assertConfigSafe(url: string): void {
  if (/["\\\r\n]/.test(url)) {
    throw new Error("sandbox-upload: a presigned URL holds no quote, backslash, or line break.");
  }
}

function headerArgs(headers: Readonly<Record<string, string>>): string[] {
  return Object.entries(headers).map(([name, value]) => `${name}: ${value}`);
}

interface UploadCommandParts {
  readonly env: Readonly<Record<string, string>>;
  readonly headers: readonly string[];
}

export function uploadCommandParts(upload: SandboxUpload): UploadCommandParts {
  assertConfigSafe(upload.url);

  return { env: { [UPLOAD_URL_VARIABLE]: upload.url }, headers: headerArgs(upload.headers) };
}

export function probeFileAsk(path: string, headBytes: number): CommandAsk {
  return {
    command: "bash",
    args: ["-c", PROBE_SCRIPT, PROBE_SCRIPT_NAME, path, String(headBytes)],
  };
}

export function fileProbeOf(run: Pick<CommandRun, "exitCode" | "stdout">): FileProbe | undefined {
  if (run.exitCode !== 0) return undefined;
  const lineEnd = run.stdout.indexOf("\n");

  if (lineEnd < 0) return undefined;
  const size = Number(run.stdout.slice(0, lineEnd));

  if (!Number.isSafeInteger(size) || size < 0) return undefined;
  const head = new Uint8Array(Buffer.from(run.stdout.slice(lineEnd + 1).trim(), "base64"));

  return { size, head };
}

export function uploadFileAsk(path: string, upload: SandboxUpload): CommandAsk {
  const parts = uploadCommandParts(upload);

  return {
    command: "bash",
    args: ["-c", UPLOAD_SCRIPT, UPLOAD_SCRIPT_NAME, path, ...parts.headers],
    env: parts.env,
  };
}
