import { Effect, Path, Predicate } from "effect";
import * as FileSystem from "effect/FileSystem";
import type { PlatformError } from "effect/PlatformError";

const SETTINGS_FILE_NAME = "settings.json";

function temporaryFileName(writer: string | undefined): string {
  return writer === undefined ? `${SETTINGS_FILE_NAME}.tmp` : `${SETTINGS_FILE_NAME}.${writer}.tmp`;
}

const SETTINGS_FILE_MODE = 0o600;

interface SettingsFileWrite {
  readonly writer?: string | undefined;
  readonly keepOldAs?: string | undefined;
}

function isAbsent(error: PlatformError): boolean {
  const reason = error.reason;

  if (Predicate.isTagged(reason, "BadArgument")) return false;
  const cause = reason.cause;

  return (
    cause instanceof Error &&
    "code" in cause &&
    (cause.code === "ENOENT" || cause.code === "ENOTDIR")
  );
}

export const readSettingsFileText = /* @__PURE__ */ Effect.fn("host/readSettingsFileText")(
  function* (
    directory: string,
  ): Effect.fn.Return<string | undefined, PlatformError, FileSystem.FileSystem | Path.Path> {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    return yield* fileSystem
      .readFileString(path.join(directory, SETTINGS_FILE_NAME))
      .pipe(Effect.catchIf(isAbsent, () => Effect.succeed(undefined)));
  },
);

export const writeSettingsFileAtomic = /* @__PURE__ */ Effect.fn("host/writeSettingsFileAtomic")(
  function* (
    directory: string,
    contents: string,
    { writer, keepOldAs }: SettingsFileWrite = {},
  ): Effect.fn.Return<void, PlatformError, FileSystem.FileSystem | Path.Path> {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const settingsPath = path.join(directory, SETTINGS_FILE_NAME);
    const temporaryPath = path.join(directory, temporaryFileName(writer));
    yield* fileSystem.makeDirectory(directory, { recursive: true });
    yield* Effect.gen(function* () {
      yield* fileSystem.writeFileString(temporaryPath, contents, { mode: SETTINGS_FILE_MODE });
      yield* fileSystem.chmod(temporaryPath, SETTINGS_FILE_MODE);
      const replace = fileSystem.rename(temporaryPath, settingsPath);

      if (keepOldAs === undefined) return yield* replace;
      const keptPath = path.join(directory, keepOldAs);
      yield* fileSystem
        .rename(settingsPath, keptPath)
        .pipe(
          Effect.andThen(
            Effect.onError(replace, () => Effect.ignore(fileSystem.rename(keptPath, settingsPath))),
          ),
          Effect.uninterruptible,
        );
    }).pipe(Effect.onError(() => Effect.ignore(fileSystem.remove(temporaryPath, { force: true }))));
  },
);
