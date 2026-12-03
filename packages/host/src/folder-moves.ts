import { Effect, Path, Predicate, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";

const standing = (fileSystem: FileSystem.FileSystem, folder: string) =>
  fileSystem.exists(folder).pipe(Effect.orElseSucceed(() => false));

export const folderMoves = (
  folder: string,
): Stream.Stream<void, never, FileSystem.FileSystem | Path.Path> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      if (!(yield* standing(fileSystem, folder))) {
        const parent = path.dirname(folder);

        if (parent === folder) return Stream.never;

        return folderMoves(parent).pipe(
          Stream.mapEffect(() => standing(fileSystem, folder)),
          Stream.takeUntil((stands) => stands),
          Stream.filter((stands) => stands),
          Stream.as(undefined),
          Stream.concat(
            Stream.unwrap(
              Effect.map(standing(fileSystem, folder), (stands) =>
                stands ? Stream.suspend(() => folderMoves(folder)) : Stream.empty,
              ),
            ),
          ),
        );
      }

      const name = path.basename(folder);

      return fileSystem.watch(folder).pipe(
        Stream.mapEffect((move) =>
          move.path === name ? Effect.succeed(false) : standing(fileSystem, folder),
        ),
        Stream.catchIf(
          (error) => Predicate.isTagged(error.reason, "NotFound"),
          () => Stream.succeed(false),
        ),
        Stream.catchDefect((defect) =>
          Predicate.hasProperty(defect, "code") && defect.code === "ENOENT"
            ? Stream.succeed(false)
            : Stream.die(defect),
        ),
        Stream.ignore,
        Stream.takeUntil((stays) => !stays),
        Stream.flatMap((stays) =>
          stays
            ? Stream.succeed(undefined)
            : Stream.concat(
                Stream.succeed(undefined),
                Stream.suspend(() => folderMoves(folder)),
              ),
        ),
      );
    }),
  );
