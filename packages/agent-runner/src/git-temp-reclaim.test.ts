import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { Duration } from "effect";
import { describe, expect, it } from "vitest";
import { GIT_TEMP_STALE, reclaimStaleGitTemps } from "./git-temp-reclaim.js";

const NOW = Date.UTC(2026, 11, 16, 3, 0);

function packFile(checkout: string, name: string, ageMillis: number): string {
  const folder = join(checkout, ".git", "objects", "pack");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, name);
  writeFileSync(path, "partial pack");
  const at = (NOW - ageMillis) / 1000;
  utimesSync(path, at, at);

  return path;
}

describe("reclaimStaleGitTemps", () => {
  it("removes a fetch's temporary pack file left past the stale age, and keeps packs, folders, and fresh temporaries", async (t) => {
    const checkout = await temporaryDirectory(t, "vespin-git-temp-");
    const stale = Duration.toMillis(GIT_TEMP_STALE) + 1;
    const abandoned = packFile(checkout, "tmp_pack_Ab12Cd", stale);
    const abandonedIndex = packFile(checkout, "tmp_idx_Ab12Cd", stale);
    const fetching = packFile(checkout, "tmp_pack_Ef34Gh", Duration.toMillis(Duration.minutes(5)));
    const kept = packFile(checkout, "pack-0123abcd.pack", stale);
    const folder = join(checkout, ".git", "objects", "pack", "tmp_folder");
    mkdirSync(folder);
    utimesSync(folder, (NOW - stale) / 1000, (NOW - stale) / 1000);

    expect(reclaimStaleGitTemps(checkout, NOW)).toEqual(
      expect.arrayContaining(["tmp_pack_Ab12Cd", "tmp_idx_Ab12Cd"]),
    );

    expect(
      [abandoned, abandonedIndex, fetching, kept, folder].map((path) => existsSync(path)),
    ).toEqual([false, false, true, true, true]);
  });

  it("does nothing in a folder that is not a git checkout", async (t) => {
    const folder = await temporaryDirectory(t, "vespin-git-temp-none-");

    expect(reclaimStaleGitTemps(folder, NOW)).toEqual([]);
  });
});
