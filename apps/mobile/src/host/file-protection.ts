import type { LocalDatabaseDriverSeam } from "@repo/host/local-database";
import { type NativeModule, requireNativeModule } from "expo";

const SIDECARS = ["", "-wal", "-shm"] as const;

declare class FileProtectionModule extends NativeModule {
  protectUntilFirstUnlock(paths: readonly string[]): number;
}

type ProtectUntilFirstUnlock = (paths: readonly string[]) => number;

function placeOf(file: string): readonly string[] {
  const folder = file.slice(0, file.lastIndexOf("/"));

  return [folder, ...SIDECARS.map((suffix) => `${file}${suffix}`)];
}

export function keptFilesProtected(
  driver: LocalDatabaseDriverSeam,
  protect: ProtectUntilFirstUnlock,
): LocalDatabaseDriverSeam {
  const opened = async <Opened>(file: string, opening: Promise<Opened>) => {
    protect(placeOf(file));
    const database = await opening;
    protect(placeOf(file));

    return database;
  };

  const { collections, words } = driver;

  return {
    ...driver,
    ...(collections === undefined
      ? undefined
      : { collections: { ...collections, open: (file) => opened(file, collections.open(file)) } }),
    ...(words === undefined ? undefined : { words: (file) => opened(file, words(file)) }),
  };
}

export const protectUntilFirstUnlock: ProtectUntilFirstUnlock = (paths) =>
  requireNativeModule<FileProtectionModule>("FileProtection").protectUntilFirstUnlock(paths);
