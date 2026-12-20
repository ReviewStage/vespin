import { lstatSync, readdirSync, rmdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Duration } from "effect";

const GIT_TEMP_PREFIX = "tmp_";

const PACK_FOLDER = [".git", "objects", "pack"] as const;

const CLAUDE_DISPOSABLE_FOLDERS = [
  [".claude", "debug"],
  [".claude", "file-history"],
  [".claude", "shell-snapshots"],
] as const;

const CLAUDE_RESUME_PREFIX = "claude-resume-";

const VESPIN_TEMP_PREFIXES = [
  "vespin-agy-",
  "vespin-codex-",
  "vespin-gif-",
  "vespin-cmp-",
] as const;

export const SANDBOX_TEMP_STALE = Duration.hours(1);

export interface SandboxTempLocations {
  readonly checkout: string;
  readonly home?: string | undefined;
  readonly temp?: string | undefined;
}

function readEntries(folder: string): readonly string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

function staleFileAt(path: string, before: number): boolean {
  try {
    const stat = statSync(path);

    return stat.isFile() && stat.mtimeMs < before;
  } catch {
    return false;
  }
}

function staleEntryAt(path: string, before: number): boolean {
  try {
    return lstatSync(path).mtimeMs < before;
  } catch {
    return false;
  }
}

function unlinkQuietly(path: string): boolean {
  try {
    unlinkSync(path);

    return true;
  } catch {
    return false;
  }
}

function removeQuietly(path: string): boolean {
  try {
    rmSync(path, { recursive: true, force: true });

    return true;
  } catch {
    return false;
  }
}

function rmdirQuietly(path: string): boolean {
  try {
    rmdirSync(path);

    return true;
  } catch {
    return false;
  }
}

function reclaimTree(folder: string, before: number): readonly string[] {
  const removed: string[] = [];

  for (const name of readEntries(folder)) {
    const path = join(folder, name);
    let stat: ReturnType<typeof lstatSync>;

    try {
      stat = lstatSync(path);
    } catch {
      continue;
    }

    const stale = stat.mtimeMs < before;

    if (stat.isDirectory()) {
      removed.push(...reclaimTree(path, before));

      if (stale && readEntries(path).length === 0 && rmdirQuietly(path)) {
        removed.push(path);
      }
    } else if (stale && unlinkQuietly(path)) {
      removed.push(path);
    }
  }

  return removed;
}

function reclaimGitPackTemps(checkout: string, before: number): readonly string[] {
  const folder = join(checkout, ...PACK_FOLDER);

  return readEntries(folder)
    .filter((name) => name.startsWith(GIT_TEMP_PREFIX))
    .map((name) => join(folder, name))
    .filter((path) => staleFileAt(path, before))
    .filter(unlinkQuietly);
}

function reclaimEntries(
  folder: string,
  before: number,
  matches: (name: string) => boolean,
): readonly string[] {
  return readEntries(folder)
    .filter(matches)
    .map((name) => join(folder, name))
    .filter((path) => staleEntryAt(path, before))
    .filter(removeQuietly);
}

export function reclaimSandboxTemps(
  locations: SandboxTempLocations,
  now: number,
): readonly string[] {
  const before = now - Duration.toMillis(SANDBOX_TEMP_STALE);
  const { checkout, home, temp } = locations;

  const git = reclaimGitPackTemps(checkout, before);

  const claude =
    home === undefined || home === ""
      ? []
      : CLAUDE_DISPOSABLE_FOLDERS.flatMap((segments) =>
          reclaimTree(join(home, ...segments), before),
        );

  const tempEntries =
    temp === undefined || temp === ""
      ? []
      : [
          ...reclaimEntries(temp, before, (name) =>
            VESPIN_TEMP_PREFIXES.some((prefix) => name.startsWith(prefix)),
          ),
          ...readEntries(temp)
            .filter((name) => name.startsWith(CLAUDE_RESUME_PREFIX))
            .map((name) => join(temp, name))
            .filter(removeQuietly),
        ];

  return [...git, ...claude, ...tempEntries];
}
