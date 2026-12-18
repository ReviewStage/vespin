import { Array as Arr, Predicate, Schema } from "effect";

export const DROPPED_FILE = {
  FILE: "file",
  ELSEWHERE: "elsewhere",
} as const;

export const DROPPED_FILES_GLOBAL = "droppedFiles";

export const DROPPED_FILES_MOST = 100;

const droppedFileLookSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(DROPPED_FILE.FILE), inCloud: Schema.Boolean }),
  Schema.Struct({ kind: Schema.Literal(DROPPED_FILE.ELSEWHERE) }),
]);

export type DroppedFileLook = typeof droppedFileLookSchema.Type;

export const isDroppedFileLook = Schema.is(droppedFileLookSchema);

export function isDroppedFileBytes(value: unknown): value is Uint8Array | undefined {
  return value === undefined || value instanceof Uint8Array;
}

export function isDroppedPaths(value: unknown): value is readonly string[] {
  return (
    Arr.isArray(value) &&
    value.length <= DROPPED_FILES_MOST &&
    value.every((each) => Predicate.isString(each) && each !== "")
  );
}

export interface DroppedFiles {
  readonly look: (file: File) => Promise<DroppedFileLook>;
  readonly read: (file: File) => Promise<Uint8Array | undefined>;
}
