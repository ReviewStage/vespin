import { utimesSync } from "node:fs";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Duration, Effect } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as PlatformError from "effect/PlatformError";
import { TestClock } from "effect/testing";
import { pruneSmolvmImageSeeds, sweepSmolvmScratch } from "./smolvm-disk.js";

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

describe("sweepSmolvmScratch", () => {
  it.effect(
    "removes leftover checkpoint, pause, capture, staging, and transfer files while skipping actively pausing VMs",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const machines = yield* temporaryDirectoryScoped();

        const macCache = path.join(machines, "Library", "Caches", "smolvm");
        const staging = path.join(macCache, "checkpoint-staging-1");
        const stagingMem = path.join(staging, "checkpoint", "memory.bin");
        const transfer = path.join(macCache, "checkpoint-transfer-1");
        const rootCheckpoint = path.join(macCache, "leftover.smolcheckpoint");

        const idleCapture = path.join(macCache, "vms", "vm-idle", "checkpoint-capture-1");
        const idleCaptureMem = path.join(idleCapture, "memory.bin");
        const idleVmCheckpoint = path.join(macCache, "vms", "vm-idle", "old.smolcheckpoint");
        const idleVmDisk = path.join(macCache, "vms", "vm-idle", "storage.qcow2");
        const pausingCapture = path.join(macCache, "vms", "vm-pausing", "checkpoint-capture-1");

        const idlePauseDir = path.join(macCache, "vms", ".vm-idle.pause");
        const staleTmp = path.join(idlePauseDir, "pause-1.smolcheckpoint.tmp");
        const finalized = path.join(idlePauseDir, "pause-2.smolcheckpoint");

        const pausingDir = path.join(macCache, "vms", ".vm-pausing.pause");
        const pausingTmp = path.join(pausingDir, "pause-active.smolcheckpoint.tmp");

        for (const dir of [
          path.dirname(stagingMem),
          transfer,
          idleCapture,
          pausingCapture,
          idlePauseDir,
          pausingDir,
        ]) {
          yield* fileSystem.makeDirectory(dir, { recursive: true });
        }

        yield* fileSystem.writeFileString(stagingMem, "ram");
        yield* fileSystem.writeFileString(rootCheckpoint, "checkpoint");
        yield* fileSystem.writeFileString(idleCaptureMem, "capture");
        yield* fileSystem.writeFileString(idleVmCheckpoint, "vm-checkpoint");
        yield* fileSystem.writeFileString(idleVmDisk, "disk");
        yield* fileSystem.writeFileString(staleTmp, "tmp");
        yield* fileSystem.writeFileString(finalized, "good-checkpoint");
        yield* fileSystem.writeFileString(pausingTmp, "active-tmp");

        const result = yield* sweepSmolvmScratch(machines, {
          pausingVms: new Set(["vm-pausing"]),
        });

        expect(result.removed).toBe(3);
        expect(yield* fileSystem.exists(idleCapture)).toBe(false);
        expect(yield* fileSystem.exists(idleVmCheckpoint)).toBe(false);
        expect(yield* fileSystem.exists(idlePauseDir)).toBe(false);
        expect(yield* fileSystem.exists(idleVmDisk)).toBe(true);
        expect(yield* fileSystem.exists(staging)).toBe(true);
        expect(yield* fileSystem.exists(transfer)).toBe(true);
        expect(yield* fileSystem.exists(rootCheckpoint)).toBe(true);
        expect(yield* fileSystem.exists(pausingCapture)).toBe(true);
        expect(yield* fileSystem.exists(pausingDir)).toBe(true);

        const second = yield* sweepSmolvmScratch(machines);

        expect(second.removed).toBe(5);
        expect(yield* fileSystem.exists(staging)).toBe(false);
        expect(yield* fileSystem.exists(transfer)).toBe(false);
        expect(yield* fileSystem.exists(rootCheckpoint)).toBe(false);
        expect(yield* fileSystem.exists(pausingCapture)).toBe(false);
        expect(yield* fileSystem.exists(pausingDir)).toBe(false);
        expect(yield* fileSystem.exists(idleVmDisk)).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});

describe("pruneSmolvmImageSeeds", () => {
  it.effect(
    "keeps only the single newest published seed, referenced seeds, and recent builds, removing all other unreferenced seeds immediately",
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
        const olderUnreferencedDir = path.join(seedsRoot, "seed-older-unreferenced");
        const referencedSeedDir = path.join(seedsRoot, "seed-referenced");
        const newestSeedDir = path.join(seedsRoot, "seed-newest");
        const activeBuildDir = path.join(seedsRoot, "seed-building");

        for (const dir of [
          evicting,
          oldestSeedDir,
          olderUnreferencedDir,
          referencedSeedDir,
          newestSeedDir,
          activeBuildDir,
          path.join(vmsRoot, "vm-1"),
        ]) {
          yield* fileSystem.makeDirectory(dir, { recursive: true });
        }

        const payload = new Uint8Array(1024);
        const oldestDisk = path.join(oldestSeedDir, "storage.qcow2");
        const olderDisk = path.join(olderUnreferencedDir, "storage.qcow2");
        const referencedDisk = path.join(referencedSeedDir, "storage.qcow2");
        const newestDisk = path.join(newestSeedDir, "storage.qcow2");
        const buildingDisk = path.join(activeBuildDir, "storage.qcow2.9999");

        yield* fileSystem.writeFile(oldestDisk, payload);
        yield* fileSystem.writeFile(olderDisk, payload);
        yield* fileSystem.writeFile(referencedDisk, payload);
        yield* fileSystem.writeFile(newestDisk, payload);
        yield* fileSystem.writeFile(buildingDisk, payload);

        const vmDisk = path.join(vmsRoot, "vm-1", "storage.qcow2");
        yield* fileSystem.writeFile(vmDisk, qcow2WithBacking(referencedDisk));

        setMtime(evicting, oldest);
        setMtime(oldestDisk, oldest);
        setMtime(oldestSeedDir, oldest);
        setMtime(olderDisk, older);
        setMtime(olderUnreferencedDir, older);
        setMtime(referencedDisk, oldest);
        setMtime(referencedSeedDir, oldest);
        setMtime(newestDisk, older + 1000);
        setMtime(newestSeedDir, older + 1000);
        setMtime(buildingDisk, recent);
        setMtime(activeBuildDir, recent);

        const result = yield* pruneSmolvmImageSeeds(machines);

        expect(result.removed).toBe(3);
        expect(yield* fileSystem.exists(evicting)).toBe(false);
        expect(yield* fileSystem.exists(oldestSeedDir)).toBe(false);
        expect(yield* fileSystem.exists(olderUnreferencedDir)).toBe(false);
        expect(yield* fileSystem.exists(referencedSeedDir)).toBe(true);
        expect(yield* fileSystem.exists(newestSeedDir)).toBe(true);
        expect(yield* fileSystem.exists(activeBuildDir)).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("skips seed eviction when the VM directory cannot be read", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const machines = yield* temporaryDirectoryScoped();
      const now = 1_800_000_000_000;
      const old = now - Duration.toMillis(Duration.hours(3));
      const newer = now - Duration.toMillis(Duration.hours(2));
      yield* TestClock.setTime(now);

      const cache = path.join(machines, "Library", "Caches", "smolvm");
      const oldSeedDir = path.join(cache, "image-seeds", "seed-old");
      const newSeedDir = path.join(cache, "image-seeds", "seed-new");
      const vmsDir = path.join(cache, "vms");
      yield* fileSystem.makeDirectory(oldSeedDir, { recursive: true });
      yield* fileSystem.makeDirectory(newSeedDir, { recursive: true });
      yield* fileSystem.makeDirectory(vmsDir, { recursive: true });
      const oldDisk = path.join(oldSeedDir, "storage.qcow2");
      const newDisk = path.join(newSeedDir, "storage.qcow2");
      yield* fileSystem.writeFile(oldDisk, new Uint8Array(1024));
      yield* fileSystem.writeFile(newDisk, new Uint8Array(1024));
      setMtime(oldDisk, old);
      setMtime(oldSeedDir, old);
      setMtime(newDisk, newer);
      setMtime(newSeedDir, newer);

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

      const result = yield* pruneSmolvmImageSeeds(machines).pipe(
        Effect.provideService(FileSystem.FileSystem, failingFs),
      );

      expect(result.removed).toBe(0);
      expect(yield* fileSystem.exists(oldSeedDir)).toBe(true);
      expect(yield* fileSystem.exists(newSeedDir)).toBe(true);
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

        const result = yield* pruneSmolvmImageSeeds(machines);

        expect(result.removed).toBe(1);
        expect(yield* fileSystem.exists(abandonedDir)).toBe(false);
        expect(yield* fileSystem.exists(onlyPublishedDir)).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
