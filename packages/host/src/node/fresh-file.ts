/**
 * fresh-file.ts -- a new file written on this machine with exactly the mode asked, set on the open file rather than by its name.
 */
import { open } from "node:fs/promises";
import { Data, Effect } from "effect";

/** A fresh file that could not be made, written, or given its mode. */
export class FreshFileFailed extends Data.TaggedError("FreshFileFailed")<{
  readonly cause: unknown;
}> {}

/**
 * Writes `contents` to a file at `path` that this call makes and no one
 * else held (`wx`), first private (`0o600`), then given `mode` on the open
 * descriptor, so the process's umask cannot narrow it and no link put at
 * the name between the write and the mode is followed.
 */
export const freshFileWritten = (
  path: string,
  contents: Uint8Array,
  mode: number,
): Effect.Effect<void, FreshFileFailed> =>
  Effect.tryPromise({
    try: async () => {
      const file = await open(path, "wx", 0o600);

      try {
        await file.writeFile(contents);
        await file.chmod(mode);
      } finally {
        await file.close();
      }
    },
    catch: (cause) => new FreshFileFailed({ cause }),
  });
