import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Duration } from "effect";

const GIT_TEMP_PREFIX = "tmp_";

const PACK_FOLDER = [".git", "objects", "pack"] as const;

export const GIT_TEMP_STALE = Duration.hours(1);

function staleAt(path: string, before: number): boolean {
  try {
    return statSync(path).mtimeMs < before;
  } catch {
    return false;
  }
}

export function reclaimStaleGitTemps(checkout: string, now: number): readonly string[] {
  const folder = join(checkout, ...PACK_FOLDER);
  const before = now - Duration.toMillis(GIT_TEMP_STALE);
  let names: readonly string[];

  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }

  return names
    .filter((name) => name.startsWith(GIT_TEMP_PREFIX))
    .filter((name) => staleAt(join(folder, name), before))
    .filter((name) => {
      try {
        rmSync(join(folder, name), { recursive: true, force: true });

        return true;
      } catch {
        return false;
      }
    });
}
