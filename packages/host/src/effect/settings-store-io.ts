import { Effect, Path, Predicate } from "effect";
import * as FileSystem from "effect/FileSystem";
import type { PlatformError } from "effect/PlatformError";
import { WholeFileWrites } from "./whole-file-writes.js";

const SETTINGS_FILE_NAME = "settings.json";

const TEMPORARY_FILE_NAME = `${SETTINGS_FILE_NAME}.tmp`;

const SETTINGS_FILE_MODE = 0o600;

function isIgnorableReadFailure(error: PlatformError): boolean {
  const reason = error.reason;

  if (Predicate.isTagged(reason, "BadArgument")) return false;
  const cause = reason.cause;

  return (
    cause instanceof Error &&
    "code" in cause &&
    (cause.code === "ENOENT" ||
      cause.code === "ENOTDIR" ||
      cause.code === "EACCES" ||
      cause.code === "EPERM")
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
      .pipe(Effect.catchIf(isIgnorableReadFailure, () => Effect.succeed(undefined)));
  },
);

export const writeSettingsFileAtomic = /* @__PURE__ */ Effect.fn("host/writeSettingsFileAtomic")(
  function* (
    directory: string,
    contents: string,
  ): Effect.fn.Return<void, PlatformError, FileSystem.FileSystem | Path.Path> {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const settingsPath = path.join(directory, SETTINGS_FILE_NAME);
    yield* fileSystem.makeDirectory(directory, { recursive: true });

    if (yield* WholeFileWrites) return yield* fileSystem.writeFileString(settingsPath, contents);

    const temporaryPath = path.join(directory, TEMPORARY_FILE_NAME);
    yield* Effect.gen(function* () {
      yield* fileSystem.writeFileString(temporaryPath, contents, { mode: SETTINGS_FILE_MODE });
      yield* fileSystem.chmod(temporaryPath, SETTINGS_FILE_MODE);
      yield* fileSystem.rename(temporaryPath, settingsPath);
    }).pipe(Effect.onError(() => Effect.ignore(fileSystem.remove(temporaryPath, { force: true }))));
  },
);
