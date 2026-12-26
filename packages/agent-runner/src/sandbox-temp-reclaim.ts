import { lstatSync, readdirSync, rmdirSync, rmSync, type Stats, unlinkSync } from "node:fs";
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

function quietly(run: () => void): void {
  try {
    run();
  } catch {}
}

function reclaimEntries(
  folder: string,
  prefixes: readonly string[],
  reclaims: (stat: Stats) => boolean,
): void {
  for (const name of readEntries(folder)) {
    if (!prefixes.some((prefix) => name.startsWith(prefix))) continue;
    const path = join(folder, name);

    quietly(() => {
      if (reclaims(lstatSync(path))) rmSync(path, { recursive: true, force: true });
    });
  }
}

function reclaimTree(folder: string, before: number): void {
  for (const name of readEntries(folder)) {
    const path = join(folder, name);

    quietly(() => {
      const stat = lstatSync(path);
      const stale = stat.mtimeMs < before;

      if (stat.isDirectory()) {
        reclaimTree(path, before);

        if (stale) rmdirSync(path);
      } else if (stale) unlinkSync(path);
    });
  }
}

export function reclaimSandboxTemps(locations: SandboxTempLocations, now: number): void {
  const before = now - Duration.toMillis(SANDBOX_TEMP_STALE);
  const { checkout, home, temp } = locations;

  reclaimEntries(
    join(checkout, ...PACK_FOLDER),
    [GIT_TEMP_PREFIX],
    (stat) => stat.isFile() && stat.mtimeMs < before,
  );

  if (home) {
    for (const segments of CLAUDE_DISPOSABLE_FOLDERS) reclaimTree(join(home, ...segments), before);
  }

  if (temp) {
    reclaimEntries(temp, VESPIN_TEMP_PREFIXES, (stat) => stat.mtimeMs < before);
    reclaimEntries(temp, [CLAUDE_RESUME_PREFIX], () => true);
  }
}
