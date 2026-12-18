import { utimesSync } from "node:fs";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Duration, Effect } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as PlatformError from "effect/PlatformError";
import { TestClock } from "effect/testing";
import {
  cleanupVmPauseScratch,
  pauseRequiredBytes,
  pruneSmolvmImageSeeds,
  SMOLVM_DISK,
  sweepSmolvmScratch,
} from "./smolvm-disk.js";

const MIB = 1024 ** 2;

const QCOW2_MAGIC = 0x514649fb;

const qcow2WithBacking = (backingPath: string): Uint8Array => {
  const backing = Buffer.from(backingPath, "utf8");
  const backingOffset = 104;
  const image = new Uint8Array(backingOffset + backing.length);
  const view = new DataView(image.buffer);
  view.setUint32(0, QCOW2_MAGIC);
  view.setUint32(4, 3);
  view.setBigUint64(8, BigInt(backingOffset));
  view.setUint32(16, backing.length);
  image.set(backing, backingOffset);

  return image;
};

const setMtime = (target: string, epochMs: number) => {
  const seconds = epochMs / 1000;
  utimesSync(target, seconds, seconds);
};

describe("pauseRequiredBytes", () => {
  it("reserves 3x VM memory plus headroom with a floor", () => {
    expect(pauseRequiredBytes(4096)).toBe(3 * 4096 * MIB + SMOLVM_DISK.PAUSE_HEADROOM_BYTES);
    expect(pauseRequiredBytes(undefined)).toBe(
      3 * SMOLVM_DISK.PAUSE_DEFAULT_MEMORY_MIB * MIB + SMOLVM_DISK.PAUSE_HEADROOM_BYTES,
    );
    expect(pauseRequiredBytes(512)).toBe(SMOLVM_DISK.PAUSE_MIN_FREE_BYTES);
  });
});

describe("sweepSmolvmScratch", () => {
  it.effect(
    "removes stale staging, capture, and pause tmp files while keeping fresh, pausing, and finalized ones",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const machines = yield* temporaryDirectoryScoped();
        const now = 1_800_000_000_000;
        const old = now - Duration.toMillis(Duration.minutes(20));
        const fresh = now - Duration.toMillis(Duration.minutes(1));
        yield* TestClock.setTime(now);

        const macCache = path.join(machines, "Library", "Caches", "smolvm");
        const staleStaging = path.join(macCache, "checkpoint-staging-old");
        const staleStagingMem = path.join(staleStaging, "checkpoint", "memory.bin");
        const freshStaging = path.join(macCache, "checkpoint-staging-live");
        const freshStagingMem = path.join(freshStaging, "checkpoint", "memory.bin");
        const staleTransfer = path.join(macCache, "checkpoint-transfer-old");

        const idleCapture = path.join(macCache, "vms", "vm-idle", "checkpoint-capture-old");
        const idleCaptureMem = path.join(idleCapture, "memory.bin");
        const pausingCapture = path.join(macCache, "vms", "vm-pausing", "checkpoint-capture-old");

        const idlePauseDir = path.join(macCache, "vms", ".vm-idle.pause");
        const staleTmp = path.join(idlePauseDir, "pause-1.smolcheckpoint.tmp");
        const finalized = path.join(idlePauseDir, "pause-2.smolcheckpoint");
        const freshTmp = path.join(idlePauseDir, "pause-3.smolcheckpoint.tmp");

        const pausingDir = path.join(macCache, "vms", ".vm-pausing.pause");
        const pausingTmp = path.join(pausingDir, "pause-active.smolcheckpoint.tmp");

        for (const dir of [
          path.dirname(staleStagingMem),
          path.dirname(freshStagingMem),
          staleTransfer,
          idleCapture,
          pausingCapture,
          idlePauseDir,
          pausingDir,
        ]) {
          yield* fileSystem.makeDirectory(dir, { recursive: true });
        }

        yield* fileSystem.writeFileString(staleStagingMem, "old-ram");
        yield* fileSystem.writeFileString(freshStagingMem, "live-ram");
        yield* fileSystem.writeFileString(idleCaptureMem, "old-capture");
        yield* fileSystem.writeFileString(staleTmp, "old-tmp");
        yield* fileSystem.writeFileString(finalized, "good-checkpoint");
        yield* fileSystem.writeFileString(freshTmp, "fresh-tmp");
        yield* fileSystem.writeFileString(pausingTmp, "active-tmp");

        for (const entry of [
          staleStagingMem,
          path.dirname(staleStagingMem),
          staleStaging,
          staleTransfer,
          idleCaptureMem,
          idleCapture,
          pausingCapture,
          staleTmp,
          finalized,
          pausingTmp,
        ]) {
          setMtime(entry, old);
        }

        setMtime(freshStaging, old);
        setMtime(path.dirname(freshStagingMem), old);
        setMtime(freshStagingMem, fresh);
        setMtime(freshTmp, fresh);

        const result = yield* sweepSmolvmScratch(machines, {
          pausingVms: new Set(["vm-pausing"]),
        });

        expect(result.removed).toBe(2);
        expect(yield* fileSystem.exists(idleCapture)).toBe(false);
        expect(yield* fileSystem.exists(staleTmp)).toBe(false);
        expect(yield* fileSystem.exists(staleStaging)).toBe(true);
        expect(yield* fileSystem.exists(freshStaging)).toBe(true);
        expect(yield* fileSystem.exists(finalized)).toBe(true);
        expect(yield* fileSystem.exists(freshTmp)).toBe(true);
        expect(yield* fileSystem.exists(pausingCapture)).toBe(true);
        expect(yield* fileSystem.exists(pausingTmp)).toBe(true);

        const second = yield* sweepSmolvmScratch(machines);

        expect(second.removed).toBe(4);
        expect(yield* fileSystem.exists(staleStaging)).toBe(false);
        expect(yield* fileSystem.exists(staleTransfer)).toBe(false);
        expect(yield* fileSystem.exists(pausingCapture)).toBe(false);
        expect(yield* fileSystem.exists(pausingTmp)).toBe(false);
        expect(yield* fileSystem.exists(freshStaging)).toBe(true);
        expect(yield* fileSystem.exists(finalized)).toBe(true);
        expect(yield* fileSystem.exists(freshTmp)).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});

describe("cleanupVmPauseScratch", () => {
  it.effect("cleans only the failed VM's scratch and optionally staging dirs", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const machines = yield* temporaryDirectoryScoped();
      const linuxCache = path.join(machines, ".cache", "smolvm");
      const staging = path.join(linuxCache, "checkpoint-staging-1");
      const failedCapture = path.join(linuxCache, "vms", "vm-a", "checkpoint-capture-1");
      const otherCapture = path.join(linuxCache, "vms", "vm-b", "checkpoint-capture-1");
      const failedPause = path.join(linuxCache, "vms", ".vm-a.pause");
      const failedTmp = path.join(failedPause, "pause-1.smolcheckpoint.tmp");
      const failedGood = path.join(failedPause, "pause-0.smolcheckpoint");

      for (const dir of [staging, failedCapture, otherCapture, failedPause]) {
        yield* fileSystem.makeDirectory(dir, { recursive: true });
      }

      yield* fileSystem.writeFileString(failedTmp, "tmp");
      yield* fileSystem.writeFileString(failedGood, "good");

      yield* cleanupVmPauseScratch(machines, "vm-a", { includeStaging: false });

      expect(yield* fileSystem.exists(failedCapture)).toBe(false);
      expect(yield* fileSystem.exists(failedTmp)).toBe(false);
      expect(yield* fileSystem.exists(failedGood)).toBe(true);
      expect(yield* fileSystem.exists(otherCapture)).toBe(true);
      expect(yield* fileSystem.exists(staging)).toBe(true);

      yield* cleanupVmPauseScratch(machines, "vm-a", { includeStaging: true });

      expect(yield* fileSystem.exists(staging)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});

describe("pruneSmolvmImageSeeds", () => {
  it.effect(
    "evicts oldest unreferenced seeds over budget while preserving referenced and recent ones",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const machines = yield* temporaryDirectoryScoped();
        const now = 1_800_000_000_000;
        const oldest = now - Duration.toMillis(Duration.hours(3));
        const older = now - Duration.toMillis(Duration.hours(2));
        const recent = now - Duration.toMillis(Duration.minutes(1));
        yield* TestClock.setTime(now);

        const cache = path.join(machines, "Library", "Caches", "smolvm");
        const seedsRoot = path.join(cache, "image-seeds");
        const vmsRoot = path.join(cache, "vms");

        const evicting = path.join(seedsRoot, ".evicting-abandoned");
        const oldestSeedDir = path.join(seedsRoot, "seed-oldest");
        const referencedSeedDir = path.join(seedsRoot, "seed-referenced");
        const recentSeedDir = path.join(seedsRoot, "seed-recent");
        const keptSeedDir = path.join(seedsRoot, "seed-kept");

        for (const dir of [
          evicting,
          oldestSeedDir,
          referencedSeedDir,
          recentSeedDir,
          keptSeedDir,
          path.join(vmsRoot, "vm-1"),
        ]) {
          yield* fileSystem.makeDirectory(dir, { recursive: true });
        }

        const payload = new Uint8Array(1024);
        const oldestDisk = path.join(oldestSeedDir, "storage.qcow2");
        const referencedDisk = path.join(referencedSeedDir, "storage.qcow2");
        const recentDisk = path.join(recentSeedDir, "storage.qcow2");
        const keptDisk = path.join(keptSeedDir, "storage.qcow2");

        yield* fileSystem.writeFile(oldestDisk, payload);
        yield* fileSystem.writeFile(referencedDisk, payload);
        yield* fileSystem.writeFile(recentDisk, payload);
        yield* fileSystem.writeFile(keptDisk, payload);

        const vmDisk = path.join(vmsRoot, "vm-1", "storage.qcow2");
        yield* fileSystem.writeFile(vmDisk, qcow2WithBacking(referencedDisk));

        setMtime(evicting, oldest);
        setMtime(oldestDisk, oldest);
        setMtime(oldestSeedDir, oldest);
        setMtime(referencedDisk, oldest);
        setMtime(referencedSeedDir, oldest);
        setMtime(keptDisk, older);
        setMtime(keptSeedDir, older);
        setMtime(recentDisk, recent);
        setMtime(recentSeedDir, recent);

        const result = yield* pruneSmolvmImageSeeds(machines, { maxBytes: 12 * 1024 + 1 });

        expect(result.removed).toBe(2);
        expect(yield* fileSystem.exists(evicting)).toBe(false);
        expect(yield* fileSystem.exists(oldestSeedDir)).toBe(false);
        expect(yield* fileSystem.exists(referencedSeedDir)).toBe(true);
        expect(yield* fileSystem.exists(recentSeedDir)).toBe(true);
        expect(yield* fileSystem.exists(keptSeedDir)).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("skips seed eviction when the VM directory cannot be read", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const machines = yield* temporaryDirectoryScoped();
      const now = 1_800_000_000_000;
      const old = now - Duration.toMillis(Duration.hours(3));
      yield* TestClock.setTime(now);

      const cache = path.join(machines, "Library", "Caches", "smolvm");
      const seedDir = path.join(cache, "image-seeds", "seed-old");
      const vmsDir = path.join(cache, "vms");
      yield* fileSystem.makeDirectory(seedDir, { recursive: true });
      yield* fileSystem.makeDirectory(vmsDir, { recursive: true });
      const disk = path.join(seedDir, "storage.qcow2");
      yield* fileSystem.writeFile(disk, new Uint8Array(1024));
      setMtime(disk, old);
      setMtime(seedDir, old);

      const failingFs = FileSystem.make({
        ...fileSystem,
        readDirectory: (target, options) =>
          target === vmsDir
            ? Effect.fail(
                PlatformError.badArgument({
                  module: "FileSystem",
                  method: "readDirectory",
                  description: target,
                }),
              )
            : fileSystem.readDirectory(target, options),
      });

      const result = yield* pruneSmolvmImageSeeds(machines, { maxBytes: 100 }).pipe(
        Effect.provideService(FileSystem.FileSystem, failingFs),
      );

      expect(result.removed).toBe(0);
      expect(yield* fileSystem.exists(seedDir)).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect(
    "removes abandoned unpublished seed staging dirs and always keeps the single newest published seed",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const machines = yield* temporaryDirectoryScoped();
        const now = 1_800_000_000_000;
        const old = now - Duration.toMillis(Duration.hours(3));
        yield* TestClock.setTime(now);

        const cache = path.join(machines, "Library", "Caches", "smolvm");
        const abandonedDir = path.join(cache, "image-seeds", "seed-abandoned");
        const onlyPublishedDir = path.join(cache, "image-seeds", "seed-only");
        yield* fileSystem.makeDirectory(abandonedDir, { recursive: true });
        yield* fileSystem.makeDirectory(onlyPublishedDir, { recursive: true });

        const abandonedStaging = path.join(abandonedDir, "storage.qcow2.12345");
        const publishedDisk = path.join(onlyPublishedDir, "storage.qcow2");
        yield* fileSystem.writeFile(abandonedStaging, new Uint8Array(1024));
        yield* fileSystem.writeFile(publishedDisk, new Uint8Array(1024));

        setMtime(abandonedStaging, old);
        setMtime(abandonedDir, old);
        setMtime(publishedDisk, old);
        setMtime(onlyPublishedDir, old);

        const result = yield* pruneSmolvmImageSeeds(machines, { maxBytes: 1 });

        expect(result.removed).toBe(1);
        expect(yield* fileSystem.exists(abandonedDir)).toBe(false);
        expect(yield* fileSystem.exists(onlyPublishedDir)).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
