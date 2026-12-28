export const DROPPED_FILES_GLOBAL = "droppedFiles";

export const DROPPED_FILES_MOST = 100;

export function isDroppedFileBytes(value: unknown): value is Uint8Array | undefined {
  return value === undefined || value instanceof Uint8Array;
}

export interface DroppedFiles {
  readonly read: (file: File) => Promise<Uint8Array | undefined>;
}
