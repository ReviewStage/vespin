import { existsSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { Cause, Data, Effect, Layer, Option, Predicate, Queue, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as PlatformError from "effect/PlatformError";

const WatchEvent = Data.taggedEnum<FileSystem.WatchEvent>();

export const armedWatchLayer = Layer.succeed(FileSystem.WatchBackend, {
  register: (path, info, options) => {
    const directory = info.type === "Directory" ? path : dirname(path);
    const watcher = watch(path, { recursive: options?.recursive ?? false });
    const held: FileSystem.WatchEvent[] = [];
    let failure: PlatformError.PlatformError | undefined;

    let heard:
      | Queue.Queue<FileSystem.WatchEvent, PlatformError.PlatformError | Cause.Done>
      | undefined;

    const tell = (move: FileSystem.WatchEvent) =>
      heard === undefined ? held.push(move) : Queue.offerUnsafe(heard, move);

    const fail = (error: PlatformError.PlatformError) => {
      if (heard === undefined) failure = error;
      else Queue.failCauseUnsafe(heard, Cause.fail(error));
    };

    watcher.on("change", (event, name) => {
      if (!Predicate.isString(name)) return tell(WatchEvent.Update({ path: "" }));
      const stands = existsSync(join(directory, name));
      tell(
        WatchEvent[event !== "rename" ? "Update" : stands ? "Create" : "Remove"]({ path: name }),
      );
    });
    watcher.on("error", (cause) =>
      fail(
        PlatformError.systemError({
          // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
          _tag: "Unknown",
          module: "FileSystem",
          method: "watch",
          pathOrDescriptor: path,
          cause,
        }),
      ),
    );
    watcher.on("close", () => (heard === undefined ? undefined : Queue.endUnsafe(heard)));

    return Option.some(
      Stream.callback<FileSystem.WatchEvent, PlatformError.PlatformError>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            heard = queue;

            for (const move of held.splice(0)) Queue.offerUnsafe(queue, move);
            Queue.offerUnsafe(queue, WatchEvent.Update({ path: "" }));

            if (failure !== undefined) Queue.failCauseUnsafe(queue, Cause.fail(failure));
          }),
          () => Effect.sync(() => watcher.close()),
        ),
      ),
    );
  },
});
