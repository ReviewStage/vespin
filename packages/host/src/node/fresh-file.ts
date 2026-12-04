import { open } from "node:fs/promises";
import { Data, Effect } from "effect";

export class FreshFileFailed extends Data.TaggedError("FreshFileFailed")<{
  readonly cause: unknown;
}> {}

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
