import { CHECKOUT_DIFF_BOUNDS } from "@repo/agent-runner/checkout-diff";
import {
  type AgentChangedFile,
  CHANGED_FILE_STATUS,
  CHANGES_BOUNDS,
  type ChangedFileStatus,
  PATCH_OMITTED,
} from "@repo/features/agent-wire";
import { isSecretFile } from "@repo/features/task-wire";

export interface CheckoutDiffFiles {
  readonly files: readonly AgentChangedFile[];
  readonly truncated: boolean;
}

const FILE_HEADER = "diff --git ";
const HUNK_HEADER = "@@";
const NO_SIDE = "/dev/null";

function samePathOf(header: string): string {
  const rest = header.slice(FILE_HEADER.length);

  return rest.slice(2, 2 + (rest.length - 5) / 2);
}

function sideOf(line: string): string | undefined {
  const named = line.slice(4).replace(/\t$/u, "");

  return named === NO_SIDE ? undefined : named.slice(2);
}

function fileOf(lines: readonly string[], whole: boolean): AgentChangedFile {
  const header = lines[0] ?? "";
  let status: ChangedFileStatus = CHANGED_FILE_STATUS.MODIFIED;
  let path: string | undefined;
  let previousPath: string | null = null;
  let binary = false;
  let additions = 0;
  let deletions = 0;
  const hunks: string[] = [];

  for (const line of lines.slice(1)) {
    if (hunks.length > 0 || line.startsWith(HUNK_HEADER)) {
      hunks.push(line);

      if (line.startsWith("+")) additions += 1;
      else if (line.startsWith("-")) deletions += 1;
      continue;
    }

    if (line.startsWith("new file mode")) status = CHANGED_FILE_STATUS.ADDED;
    else if (line.startsWith("deleted file mode")) status = CHANGED_FILE_STATUS.DELETED;
    else if (line.startsWith("rename from ")) {
      status = CHANGED_FILE_STATUS.RENAMED;
      previousPath = line.slice("rename from ".length);
    } else if (line.startsWith("rename to ")) path = line.slice("rename to ".length);
    else if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) binary = true;
    else if (line.startsWith("--- ")) path ??= sideOf(line);
    else if (line.startsWith("+++ ")) path = sideOf(line) ?? path;
  }

  path ??=
    previousPath === null
      ? samePathOf(header)
      : header.slice(`${FILE_HEADER}a/${previousPath} b/`.length);
  const patch = hunks.join("\n");
  const secret = isSecretFile(path) || (previousPath !== null && isSecretFile(previousPath));

  const omitted = secret
    ? PATCH_OMITTED.SECRET
    : binary
      ? PATCH_OMITTED.BINARY
      : !whole || patch.length > CHANGES_BOUNDS.MAX_PATCH_CHARS
        ? PATCH_OMITTED.TOO_LARGE
        : null;

  return {
    path,
    previousPath,
    status,
    additions,
    deletions,
    patch: omitted === null ? patch : null,
    omitted,
  };
}

export function checkoutDiffFiles(output: string): CheckoutDiffFiles {
  const sections: string[][] = [];

  for (const line of output.split("\n")) {
    if (line.startsWith(FILE_HEADER)) sections.push([line]);
    else sections.at(-1)?.push(line);
  }

  const last = sections.at(-1);

  if (last !== undefined && last.at(-1) === "") last.pop();
  const cut = new TextEncoder().encode(output).length >= CHECKOUT_DIFF_BOUNDS.MAX_BYTES;
  const whole = cut ? sections.slice(0, -1) : sections;
  const kept = whole.slice(0, CHANGES_BOUNDS.MAX_FILES).map((section) => fileOf(section, true));
  const room = cut && kept.length < CHANGES_BOUNDS.MAX_FILES ? sections.slice(-1) : [];

  const finished = output.endsWith("\n");

  const partial = room
    .map((section) => (finished ? section : section.slice(0, -1)))
    .filter((section) => section.length > 0);

  return {
    files: [...kept, ...partial.map((section) => fileOf(section, false))],
    truncated: cut || whole.length > kept.length,
  };
}
