import { open, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { Clock, Duration, Effect, Option } from "effect";
import * as FileSystem from "effect/FileSystem";

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

const NO_ENTRIES: readonly string[] = [];

const QCOW2 = {
  MAGIC: 0x514649fb,
  HEADER_BYTES: 20,
  BACKING_OFFSET_AT: 8,
  BACKING_SIZE_AT: 16,
  MAX_BACKING_BYTES: 4096,
  EXTENSION: ".qcow2",
} as const;

const CACHE_SUBPATHS = [["Library", "Caches", "smolvm"], [".cache", "smolvm"], []] as const;

const SCRATCH = {
  VMS: "vms",
  IMAGE_SEEDS: "image-seeds",
  STAGING_PREFIXES: ["checkpoint-staging-", "checkpoint-transfer-"],
  CAPTURE_PREFIX: "checkpoint-capture-",
  PAUSE_DIR_PREFIX: ".",
  PAUSE_DIR_SUFFIX: ".pause",
  TMP_SUFFIX: ".tmp",
  EVICTING_PREFIX: ".evicting-",
  LOCK_SUFFIX: ".lock",
  PUBLISHED_SEED_FILES: new Set(["storage.qcow2", "storage.raw"]),
  BLOCK_BYTES: 512,
  MAX_SCAN_DEPTH: 4,
} as const;

export const SMOLVM_DISK = {
  PAUSE_HEADROOM_BYTES: 4 * GIB,
  PAUSE_MEMORY_MULTIPLIER: 3,
  PAUSE_DEFAULT_MEMORY_MIB: 4096,
  PAUSE_MIN_FREE_BYTES: 8 * GIB,
  SEED_MIN_FREE_BYTES: 4 * GIB,
  IMAGE_SEED_MAX_BYTES: 8 * GIB,
  STALE_SCRATCH_AGE: Duration.minutes(10),
  SEED_RECENT_AGE: Duration.minutes(10),
} as const;

export type DiskFreeBytes = (folder: string) => Effect.Effect<number | undefined>;

export interface ScratchSweepOptions {
  readonly pausingVms?: ReadonlySet<string> | undefined;
  readonly staleAge?: Duration.Duration | undefined;
}

export interface ImageSeedPruneOptions {
  readonly maxBytes?: number | undefined;
  readonly recentAge?: Duration.Duration | undefined;
}

export function pauseRequiredBytes(memoryMb: number | undefined): number {
  const guestMb =
    memoryMb !== undefined && memoryMb > 0 ? memoryMb : SMOLVM_DISK.PAUSE_DEFAULT_MEMORY_MIB;

  return Math.max(
    SMOLVM_DISK.PAUSE_MIN_FREE_BYTES,
    guestMb * MIB * SMOLVM_DISK.PAUSE_MEMORY_MULTIPLIER + SMOLVM_DISK.PAUSE_HEADROOM_BYTES,
  );
}

const statfsAvailable = (folder: string) =>
  Effect.tryPromise(() => statfs(folder)).pipe(
    Effect.map((stats) => Number(stats.bavail) * Number(stats.bsize)),
  );

export const diskFreeBytes: DiskFreeBytes = (folder) =>
  statfsAvailable(folder).pipe(
    Effect.catch(() => statfsAvailable(path.dirname(folder))),
    Effect.orElseSucceed(() => undefined),
  );

const cacheRootsOf = Effect.fnUntraced(function* (machinesDir: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const roots: string[] = [];

  for (const segments of CACHE_SUBPATHS) {
    const candidate = path.join(machinesDir, ...segments);

    if (yield* fileSystem.exists(candidate).pipe(Effect.orElseSucceed(() => false))) {
      roots.push(candidate);
    }
  }

  return roots;
});

const mtimeMsOf = (info: FileSystem.File.Info): number | undefined =>
  Option.map(info.mtime, (date) => date.getTime()).pipe(Option.getOrUndefined);

const newestMtimeMs = (
  fileSystem: FileSystem.FileSystem,
  target: string,
  depth = 0,
): Effect.Effect<number | undefined> =>
  Effect.gen(function* () {
    const info = yield* fileSystem.stat(target).pipe(Effect.orElseSucceed(() => undefined));

    if (info === undefined) return undefined;
    let newest = mtimeMsOf(info);

    if (info.type !== "Directory" || depth >= SCRATCH.MAX_SCAN_DEPTH) return newest;

    const entries = yield* fileSystem
      .readDirectory(target)
      .pipe(Effect.orElseSucceed(() => NO_ENTRIES));

    for (const entry of entries) {
      const childNewest = yield* newestMtimeMs(fileSystem, path.join(target, entry), depth + 1);

      if (childNewest !== undefined && (newest === undefined || childNewest > newest)) {
        newest = childNewest;
      }
    }

    return newest;
  });

const removedQuietly = (fileSystem: FileSystem.FileSystem, target: string) =>
  fileSystem.remove(target, { recursive: true, force: true }).pipe(
    Effect.as(true),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`could not remove smolVM scratch ${target}: ${String(failure)}`),
        false,
      ),
    ),
  );

const isStagingName = (name: string) =>
  SCRATCH.STAGING_PREFIXES.some((prefix) => name.startsWith(prefix));

const pauseDirOwner = (name: string): string | undefined =>
  name.startsWith(SCRATCH.PAUSE_DIR_PREFIX) &&
  name.endsWith(SCRATCH.PAUSE_DIR_SUFFIX) &&
  name.length > SCRATCH.PAUSE_DIR_PREFIX.length + SCRATCH.PAUSE_DIR_SUFFIX.length
    ? name.slice(SCRATCH.PAUSE_DIR_PREFIX.length, -SCRATCH.PAUSE_DIR_SUFFIX.length)
    : undefined;

const cleanPauseDirTmp = Effect.fnUntraced(function* (
  fileSystem: FileSystem.FileSystem,
  pauseDir: string,
  cutoffMs: number | undefined,
) {
  const entries = yield* fileSystem
    .readDirectory(pauseDir)
    .pipe(Effect.orElseSucceed(() => NO_ENTRIES));

  let removed = 0;

  for (const name of entries) {
    if (!name.endsWith(SCRATCH.TMP_SUFFIX)) continue;
    const file = path.join(pauseDir, name);

    if (cutoffMs !== undefined) {
      const mtime = yield* newestMtimeMs(fileSystem, file);

      if (mtime === undefined || mtime > cutoffMs) continue;
    }

    if (yield* removedQuietly(fileSystem, file)) removed += 1;
  }

  return removed;
});

const cleanVmCaptureDirs = Effect.fnUntraced(function* (
  fileSystem: FileSystem.FileSystem,
  vmDir: string,
  cutoffMs: number | undefined,
) {
  const entries = yield* fileSystem
    .readDirectory(vmDir)
    .pipe(Effect.orElseSucceed(() => NO_ENTRIES));

  let removed = 0;

  for (const name of entries) {
    if (!name.startsWith(SCRATCH.CAPTURE_PREFIX)) continue;
    const captureDir = path.join(vmDir, name);

    if (cutoffMs !== undefined) {
      const mtime = yield* newestMtimeMs(fileSystem, captureDir);

      if (mtime === undefined || mtime > cutoffMs) continue;
    }

    if (yield* removedQuietly(fileSystem, captureDir)) removed += 1;
  }

  return removed;
});

export const cleanupVmPauseScratch = Effect.fnUntraced(function* (
  machinesDir: string,
  vmName: string,
  options?: { readonly includeStaging?: boolean | undefined },
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const roots = yield* cacheRootsOf(machinesDir);
  let removed = 0;

  for (const root of roots) {
    const vmsDir = path.join(root, SCRATCH.VMS);
    removed += yield* cleanVmCaptureDirs(fileSystem, path.join(vmsDir, vmName), undefined);
    removed += yield* cleanPauseDirTmp(
      fileSystem,
      path.join(vmsDir, `${SCRATCH.PAUSE_DIR_PREFIX}${vmName}${SCRATCH.PAUSE_DIR_SUFFIX}`),
      undefined,
    );

    if (options?.includeStaging === true) {
      const entries = yield* fileSystem
        .readDirectory(root)
        .pipe(Effect.orElseSucceed(() => NO_ENTRIES));

      for (const name of entries) {
        if (!isStagingName(name)) continue;

        if (yield* removedQuietly(fileSystem, path.join(root, name))) removed += 1;
      }
    }
  }

  return { removed };
});

export const sweepSmolvmScratch = Effect.fnUntraced(function* (
  machinesDir: string,
  options?: ScratchSweepOptions,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const now = yield* Clock.currentTimeMillis;
  const staleMs = Duration.toMillis(options?.staleAge ?? SMOLVM_DISK.STALE_SCRATCH_AGE);
  const cutoffMs = now - staleMs;
  const pausingVms = options?.pausingVms ?? new Set<string>();
  const roots = yield* cacheRootsOf(machinesDir);
  let removed = 0;

  for (const root of roots) {
    if (pausingVms.size === 0) {
      const entries = yield* fileSystem
        .readDirectory(root)
        .pipe(Effect.orElseSucceed(() => NO_ENTRIES));

      for (const name of entries) {
        if (!isStagingName(name)) continue;
        const target = path.join(root, name);
        const mtime = yield* newestMtimeMs(fileSystem, target);

        if (mtime === undefined || mtime > cutoffMs) continue;

        if (yield* removedQuietly(fileSystem, target)) removed += 1;
      }
    }

    const vmsDir = path.join(root, SCRATCH.VMS);

    const vmEntries = yield* fileSystem
      .readDirectory(vmsDir)
      .pipe(Effect.orElseSucceed(() => NO_ENTRIES));

    for (const name of vmEntries) {
      const pauseOwner = pauseDirOwner(name);

      if (pauseOwner !== undefined) {
        if (pausingVms.has(pauseOwner)) continue;
        removed += yield* cleanPauseDirTmp(fileSystem, path.join(vmsDir, name), cutoffMs);
        continue;
      }

      if (name.startsWith(".") || pausingVms.has(name)) continue;
      removed += yield* cleanVmCaptureDirs(fileSystem, path.join(vmsDir, name), cutoffMs);
    }
  }

  return { removed };
});

const readQcow2BackingPath = (filePath: string) =>
  Effect.tryPromise(async (): Promise<string | undefined> => {
    const handle = await open(filePath, "r");

    try {
      const header = Buffer.alloc(QCOW2.HEADER_BYTES);
      const readHeader = await handle.read(header, 0, QCOW2.HEADER_BYTES, 0);

      if (readHeader.bytesRead < QCOW2.HEADER_BYTES) return undefined;

      if (header.readUInt32BE(0) !== QCOW2.MAGIC) return undefined;
      const backingOffset = Number(header.readBigUInt64BE(QCOW2.BACKING_OFFSET_AT));
      const backingSize = header.readUInt32BE(QCOW2.BACKING_SIZE_AT);

      if (backingOffset === 0 || backingSize === 0 || backingSize > QCOW2.MAX_BACKING_BYTES) {
        return undefined;
      }

      const backing = Buffer.alloc(backingSize);
      const readBacking = await handle.read(backing, 0, backingSize, backingOffset);

      if (readBacking.bytesRead < backingSize) return undefined;

      return backing.toString("utf8");
    } finally {
      await handle.close();
    }
  });

const canonicalPath = (fileSystem: FileSystem.FileSystem, target: string) =>
  fileSystem.realPath(target).pipe(Effect.orElseSucceed(() => path.resolve(target)));

const collectBackingReferences = Effect.fnUntraced(function* (
  fileSystem: FileSystem.FileSystem,
  dir: string,
  found: Set<string>,
  depth = 0,
): Effect.fn.Return<boolean> {
  if (depth > SCRATCH.MAX_SCAN_DEPTH) return true;

  if (!(yield* fileSystem.exists(dir).pipe(Effect.orElseSucceed(() => false)))) return true;
  const entries = yield* fileSystem.readDirectory(dir).pipe(Effect.orElseSucceed(() => undefined));

  if (entries === undefined) return false;

  for (const name of entries) {
    const full = path.join(dir, name);
    const info = yield* fileSystem.stat(full).pipe(Effect.orElseSucceed(() => undefined));

    if (info === undefined) {
      if (yield* fileSystem.exists(full).pipe(Effect.orElseSucceed(() => true))) return false;
      continue;
    }

    if (info.type === "Directory") {
      const ok = yield* collectBackingReferences(fileSystem, full, found, depth + 1);

      if (!ok) return false;
      continue;
    }

    if (info.type !== "File" || !name.endsWith(QCOW2.EXTENSION)) continue;

    const backing = yield* readQcow2BackingPath(full).pipe(
      Effect.map((value) => ({ ok: true as const, value })),
      Effect.orElseSucceed(() => ({ ok: false as const, value: undefined })),
    );

    if (!backing.ok) return false;

    if (backing.value === undefined) continue;

    const resolved = path.isAbsolute(backing.value)
      ? backing.value
      : path.resolve(dir, backing.value);

    found.add(path.resolve(resolved));
    found.add(yield* canonicalPath(fileSystem, resolved));
  }

  return true;
});

interface SeedEntry {
  readonly key: string;
  readonly dir: string;
  readonly bytes: number;
  readonly mtimeMs: number;
  readonly files: readonly string[];
  readonly hasPublishedDisk: boolean;
}

const allocatedBytesOf = (filePath: string, fallbackSize: number) =>
  Effect.tryPromise(() => stat(filePath)).pipe(
    Effect.map((stats) =>
      stats.blocks > 0 ? stats.blocks * SCRATCH.BLOCK_BYTES : Math.max(fallbackSize, stats.size),
    ),
    Effect.orElseSucceed(() => fallbackSize),
  );

const inspectSeedDir = Effect.fnUntraced(function* (
  fileSystem: FileSystem.FileSystem,
  key: string,
  dir: string,
) {
  const entries = yield* fileSystem.readDirectory(dir).pipe(Effect.orElseSucceed(() => NO_ENTRIES));

  let bytes = 0;
  let mtimeMs = 0;
  let hasPublishedDisk = false;
  const files: string[] = [];

  for (const name of entries) {
    const full = path.join(dir, name);
    const info = yield* fileSystem.stat(full).pipe(Effect.orElseSucceed(() => undefined));

    if (info === undefined || info.type !== "File") continue;

    if (SCRATCH.PUBLISHED_SEED_FILES.has(name)) hasPublishedDisk = true;
    bytes += yield* allocatedBytesOf(full, Number(info.size));
    const modified = mtimeMsOf(info);

    if (modified !== undefined && modified > mtimeMs) mtimeMs = modified;
    files.push(path.resolve(full));
    files.push(yield* canonicalPath(fileSystem, full));
  }

  if (mtimeMs === 0) {
    const dirInfo = yield* fileSystem.stat(dir).pipe(Effect.orElseSucceed(() => undefined));
    mtimeMs = dirInfo === undefined ? 0 : (mtimeMsOf(dirInfo) ?? 0);
  }

  return { key, dir, bytes, mtimeMs, files, hasPublishedDisk } satisfies SeedEntry;
});

export const pruneSmolvmImageSeeds = Effect.fnUntraced(function* (
  machinesDir: string,
  options?: ImageSeedPruneOptions,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const now = yield* Clock.currentTimeMillis;
  const maxBytes = options?.maxBytes ?? SMOLVM_DISK.IMAGE_SEED_MAX_BYTES;
  const recentCutoff = now - Duration.toMillis(options?.recentAge ?? SMOLVM_DISK.SEED_RECENT_AGE);
  const roots = yield* cacheRootsOf(machinesDir);
  let removed = 0;
  let freedBytes = 0;

  for (const root of roots) {
    const seedsRoot = path.join(root, SCRATCH.IMAGE_SEEDS);

    const entries = yield* fileSystem
      .readDirectory(seedsRoot)
      .pipe(Effect.orElseSucceed(() => NO_ENTRIES));

    if (entries.length === 0) continue;

    const seeds: SeedEntry[] = [];

    for (const name of entries) {
      const target = path.join(seedsRoot, name);

      if (name.startsWith(SCRATCH.EVICTING_PREFIX)) {
        const mtime = yield* newestMtimeMs(fileSystem, target);

        if (mtime !== undefined && mtime <= recentCutoff) {
          if (yield* removedQuietly(fileSystem, target)) removed += 1;
        }

        continue;
      }

      if (name.startsWith(".") || name.endsWith(SCRATCH.LOCK_SUFFIX)) continue;
      const info = yield* fileSystem.stat(target).pipe(Effect.orElseSucceed(() => undefined));

      if (info === undefined || info.type !== "Directory") continue;
      seeds.push(yield* inspectSeedDir(fileSystem, name, target));
    }

    let nonce = 0;
    const published: SeedEntry[] = [];

    for (const seed of seeds) {
      if (seed.hasPublishedDisk) {
        published.push(seed);
        continue;
      }

      if (seed.mtimeMs > recentCutoff) continue;

      const lockPath = path.join(seedsRoot, `${seed.key}${SCRATCH.LOCK_SUFFIX}`);
      const lockMtime = yield* newestMtimeMs(fileSystem, lockPath);

      if (lockMtime !== undefined && lockMtime > recentCutoff) continue;

      nonce += 1;
      const evicting = path.join(seedsRoot, `${SCRATCH.EVICTING_PREFIX}${seed.key}-${nonce}`);

      const renamed = yield* fileSystem.rename(seed.dir, evicting).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );

      if (!renamed) continue;
      freedBytes += seed.bytes;
      removed += 1;
      yield* removedQuietly(fileSystem, evicting);
    }

    let totalBytes = published.reduce((sum, seed) => sum + seed.bytes, 0);

    if (totalBytes <= maxBytes || published.length <= 1) continue;

    const referenced = new Set<string>();

    const scanComplete = yield* collectBackingReferences(
      fileSystem,
      path.join(root, SCRATCH.VMS),
      referenced,
    );

    if (!scanComplete) continue;

    published.sort((left, right) => left.mtimeMs - right.mtimeMs);
    const newestKey = published.at(-1)?.key;

    for (const seed of published) {
      if (totalBytes <= maxBytes) break;

      if (seed.key === newestKey || seed.mtimeMs > recentCutoff) continue;

      const lockPath = path.join(seedsRoot, `${seed.key}${SCRATCH.LOCK_SUFFIX}`);
      const lockMtime = yield* newestMtimeMs(fileSystem, lockPath);

      if (lockMtime !== undefined && lockMtime > recentCutoff) continue;

      if (seed.files.some((file) => referenced.has(file))) continue;

      nonce += 1;
      const evicting = path.join(seedsRoot, `${SCRATCH.EVICTING_PREFIX}${seed.key}-${nonce}`);

      const renamed = yield* fileSystem.rename(seed.dir, evicting).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );

      if (!renamed) continue;
      totalBytes = Math.max(0, totalBytes - seed.bytes);
      freedBytes += seed.bytes;
      removed += 1;
      yield* removedQuietly(fileSystem, evicting);
    }
  }

  return { removed, freedBytes };
});
