import { lstatSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Duration } from "effect";

const GIT_TEMP_PREFIX = "tmp_";

const PACK_FOLDER = [".git", "objects", "pack"] as const;

const CLAUDE_DISPOSABLE_FOLDERS = [
  [".claude", "debug"],
  [".claude", "file-history"],
  [".claude", "shell-snapshots"],
] as const;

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
          reclaimEntries(join(home, ...segments), before, () => true),
        );

  const tempEntries =
    temp === undefined || temp === ""
      ? []
      : reclaimEntries(temp, before, (name) =>
          VESPIN_TEMP_PREFIXES.some((prefix) => name.startsWith(prefix)),
        );

  return [...git, ...claude, ...tempEntries];
}
