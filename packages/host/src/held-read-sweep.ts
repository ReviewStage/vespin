import { Schema } from "effect";
import type { LocalDatabaseRow } from "./local-database.js";

export interface HeldSwept {
  readonly milliseconds: number;
  readonly characters: number;
  readonly evicted: number;
}

export const HELD_READ_OVER_ROOM_GONE = `DELETE FROM held_read WHERE (read, key) IN (
  SELECT read, key FROM (
    SELECT read, key, SUM(size) OVER (ORDER BY at DESC, read, key) AS total FROM held_read
  ) WHERE total > ?
) RETURNING size`;

export const HELD_READ_LEFT = "SELECT COALESCE(SUM(size), 0) AS size FROM held_read";

const decodeSizes = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ size: Schema.Number })));

export function heldSweptOf(
  gone: readonly LocalDatabaseRow[],
  left: readonly LocalDatabaseRow[],
  milliseconds: number,
): HeldSwept {
  const evicted = decodeSizes(gone);

  return {
    milliseconds,
    characters: [...evicted, ...decodeSizes(left)].reduce((total, { size }) => total + size, 0),
    evicted: evicted.length,
  };
}
