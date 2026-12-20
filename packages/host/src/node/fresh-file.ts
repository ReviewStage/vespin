import { open } from "node:fs/promises";
import { Effect } from "effect";
import { FreshFileFailed } from "../fresh-file-failed.js";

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
