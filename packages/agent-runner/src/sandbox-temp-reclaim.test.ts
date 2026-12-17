import {
  existsSync,
  lutimesSync,
  mkdirSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { Duration } from "effect";
import { describe, expect, it } from "vitest";
import { reclaimSandboxTemps, SANDBOX_TEMP_STALE } from "./sandbox-temp-reclaim.js";

const NOW = Date.UTC(2026, 11, 16, 3, 0);

const STALE_AGE = Duration.toMillis(SANDBOX_TEMP_STALE) + 1;

const FRESH_AGE = Duration.toMillis(Duration.minutes(5));

function ageAt(path: string, ageMillis: number): void {
  const at = (NOW - ageMillis) / 1000;
  utimesSync(path, at, at);
}

function agedFile(folder: string, name: string, ageMillis: number): string {
  mkdirSync(folder, { recursive: true });
  const path = join(folder, name);
  writeFileSync(path, "fixture");
  ageAt(path, ageMillis);

  return path;
}

function agedDirectory(folder: string, name: string, ageMillis: number): string {
  const path = join(folder, name);
  mkdirSync(path, { recursive: true });
  const entry = join(path, "entry");
  writeFileSync(entry, "fixture");
  ageAt(entry, ageMillis);
  ageAt(path, ageMillis);

  return path;
}

describe("reclaimSandboxTemps", () => {
  it("removes stale git temporary pack files and keeps packs, folders, and fresh temporaries", async (t) => {
    const checkout = await temporaryDirectory(t, "vespin-git-temp-");
    const pack = join(checkout, ".git", "objects", "pack");
    const abandoned = agedFile(pack, "tmp_pack_Ab12Cd", STALE_AGE);
    const abandonedIndex = agedFile(pack, "tmp_idx_Ab12Cd", STALE_AGE);
    const fetching = agedFile(pack, "tmp_pack_Ef34Gh", FRESH_AGE);
    const kept = agedFile(pack, "pack-0123abcd.pack", STALE_AGE);
    const folder = agedDirectory(pack, "tmp_folder", STALE_AGE);

    expect(reclaimSandboxTemps({ checkout }, NOW)).toEqual(
      expect.arrayContaining([abandoned, abandonedIndex]),
    );

    expect(
      [abandoned, abandonedIndex, fetching, kept, folder].map((path) => existsSync(path)),
    ).toEqual([false, false, true, true, true]);
  });

  it("prunes stale entries from Claude disposable folders while preserving fresh entries, symlink targets, and session state", async (t) => {
    const checkout = await temporaryDirectory(t, "vespin-checkout-");
    const home = await temporaryDirectory(t, "vespin-home-");
    const claude = join(home, ".claude");

    const staleDebug = agedFile(join(claude, "debug"), "session-old.txt", STALE_AGE);
    const freshDebug = agedFile(join(claude, "debug"), "session-new.txt", FRESH_AGE);
    const staleHistory = agedDirectory(join(claude, "file-history"), "session-old", STALE_AGE);
    const freshHistory = agedDirectory(join(claude, "file-history"), "session-new", FRESH_AGE);

    const activeHistoryDir = join(claude, "file-history", "session-active");
    const activeStaleFile = agedFile(activeHistoryDir, "abc@v1", STALE_AGE);
    const activeFreshFile = agedFile(activeHistoryDir, "def@v2", FRESH_AGE);
    ageAt(activeHistoryDir, FRESH_AGE);

    const staleSnapshot = agedFile(
      join(claude, "shell-snapshots"),
      "snapshot-bash-old.sh",
      STALE_AGE,
    );

    const freshSnapshot = agedFile(
      join(claude, "shell-snapshots"),
      "snapshot-bash-new.sh",
      FRESH_AGE,
    );

    const preservedTarget = agedFile(join(claude, "projects"), "transcript.jsonl", STALE_AGE);
    const settings = agedFile(claude, "settings.json", STALE_AGE);
    const skill = agedFile(join(claude, "skills", "custom"), "SKILL.md", STALE_AGE);
    const debugLink = join(claude, "debug", "latest");
    symlinkSync(preservedTarget, debugLink);
    const staleAt = (NOW - STALE_AGE) / 1000;
    lutimesSync(debugLink, staleAt, staleAt);

    const removed = reclaimSandboxTemps({ checkout, home }, NOW);

    expect(removed).toEqual(
      expect.arrayContaining([staleDebug, staleHistory, activeStaleFile, staleSnapshot, debugLink]),
    );

    expect(
      [
        staleDebug,
        debugLink,
        freshDebug,
        staleHistory,
        freshHistory,
        activeHistoryDir,
        activeStaleFile,
        activeFreshFile,
        staleSnapshot,
        freshSnapshot,
        preservedTarget,
        settings,
        skill,
      ].map((path) => existsSync(path)),
    ).toEqual([false, false, true, false, true, true, false, true, false, true, true, true, true]);
  });

  it("prunes stale disposable Vespin temp entries and leaves active or shared temp paths untouched", async (t) => {
    const checkout = await temporaryDirectory(t, "vespin-checkout-");
    const temp = await temporaryDirectory(t, "vespin-tmp-");

    const staleAgy = agedDirectory(temp, "vespin-agy-abc", STALE_AGE);
    const freshAgy = agedDirectory(temp, "vespin-agy-def", FRESH_AGE);
    const staleCodex = agedDirectory(temp, "vespin-codex-abc", STALE_AGE);
    const staleGif = agedFile(temp, "vespin-gif-123.webm", STALE_AGE);
    const staleCmp = agedFile(temp, "vespin-cmp-out-123.mp4", STALE_AGE);

    const runActions = agedDirectory(temp, "vespin-run-actions", STALE_AGE);
    const setup = agedDirectory(temp, "vespin-setup", STALE_AGE);
    const setupLog = agedFile(temp, "vespin-setup.log", STALE_AGE);
    const copies = agedDirectory(temp, "vespin-copies", STALE_AGE);
    const copiesStaged = agedDirectory(temp, "vespin-copies-staged", STALE_AGE);
    const shared = agedDirectory(temp, "shared", STALE_AGE);
    const unrelated = agedFile(temp, "other-tool.tmp", STALE_AGE);

    const removed = reclaimSandboxTemps({ checkout, temp }, NOW);

    expect(removed).toEqual(expect.arrayContaining([staleAgy, staleCodex, staleGif, staleCmp]));

    expect(
      [
        staleAgy,
        freshAgy,
        staleCodex,
        staleGif,
        staleCmp,
        runActions,
        setup,
        setupLog,
        copies,
        copiesStaged,
        shared,
        unrelated,
      ].map((path) => existsSync(path)),
    ).toEqual([false, true, false, false, false, true, true, true, true, true, true, true]);
  });

  it("removes all prior Claude SDK resume directories in temp regardless of age without following symlinks", async (t) => {
    const checkout = await temporaryDirectory(t, "vespin-checkout-");
    const temp = await temporaryDirectory(t, "vespin-tmp-");
    const preservedTarget = agedFile(checkout, "keep.txt", STALE_AGE);

    const staleResume = agedDirectory(temp, "claude-resume-old-session", STALE_AGE);
    const freshResume = agedDirectory(temp, "claude-resume-recent-session", FRESH_AGE);
    const resumeLink = join(temp, "claude-resume-link");
    symlinkSync(preservedTarget, resumeLink);
    const otherTemp = agedDirectory(temp, "other-resume-dir", FRESH_AGE);

    const removed = reclaimSandboxTemps({ checkout, temp }, NOW);

    expect(removed).toEqual(expect.arrayContaining([staleResume, freshResume, resumeLink]));

    expect(
      [staleResume, freshResume, resumeLink, preservedTarget, otherTemp].map((path) =>
        existsSync(path),
      ),
    ).toEqual([false, false, false, true, true]);
  });

  it("does nothing when folders do not exist or are omitted", async (t) => {
    const checkout = await temporaryDirectory(t, "vespin-none-");

    expect(reclaimSandboxTemps({ checkout, home: "", temp: "" }, NOW)).toEqual([]);
  });
});
