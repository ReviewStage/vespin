import type { KeptFileSizes } from "@repo/host/storage-telemetry";

export const KEPT_FILE_SUFFIX = { DATABASE: "", WAL: "-wal", SHM: "-shm" } as const;

export type FileBytes = (path: string) => number;

export const keptFilesSized = (
  bytesOf: FileBytes | undefined,
  file: string,
): (() => KeptFileSizes) | undefined =>
  bytesOf === undefined
    ? undefined
    : () => ({
        databaseBytes: bytesOf(`${file}${KEPT_FILE_SUFFIX.DATABASE}`),
        walBytes: bytesOf(`${file}${KEPT_FILE_SUFFIX.WAL}`),
        shmBytes: bytesOf(`${file}${KEPT_FILE_SUFFIX.SHM}`),
      });
