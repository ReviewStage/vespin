import assert from "node:assert/strict";
import path from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer, type Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import { type PlatformError, systemError } from "effect/PlatformError";
import { writeSettingsFileAtomic } from "./settings-store-io.js";

const SETTINGS_FILE_NAME = "settings.json";
const SETTINGS_FILE_MODE = 0o600;

const withDirectory = <A, E>(
  run: (directory: string) => Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>,
): Effect.Effect<A, E | PlatformError> =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped();

    return yield* run(directory);
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)));

describe("writeSettingsFileAtomic", () => {
  it.effect(
    "leaves only the settings file behind, at the owner-only mode, holding the latest write",
    () =>
      withDirectory((directory) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          yield* writeSettingsFileAtomic(directory, '{"version":2}\n');
          yield* writeSettingsFileAtomic(directory, '{"version":3}\n');

          const entries = yield* fileSystem.readDirectory(directory);
          assert.deepEqual([...entries].sort(), [SETTINGS_FILE_NAME]);
          assert.equal(
            yield* fileSystem.readFileString(path.join(directory, SETTINGS_FILE_NAME)),
            '{"version":3}\n',
          );

          const info = yield* fileSystem.stat(path.join(directory, SETTINGS_FILE_NAME));
          assert.equal(Number(info.mode) & 0o777, SETTINGS_FILE_MODE);
        }),
      ),
  );

  it.effect("a replacement that cannot be put in place leaves the old file where it was", () =>
    withDirectory((directory) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const settingsPath = path.join(directory, SETTINGS_FILE_NAME);
        yield* fileSystem.writeFileString(settingsPath, "corrupt");

        const refusesReplacement: FileSystem.FileSystem = {
          ...fileSystem,
          rename: (from, to) =>
            from.endsWith(".tmp")
              ? Effect.fail(
                  systemError({
                    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
                    _tag: "Unknown",
                    module: "FileSystem",
                    method: "rename",
                    pathOrDescriptor: from,
                  }),
                )
              : fileSystem.rename(from, to),
        };

        yield* writeSettingsFileAtomic(directory, "{}", { keepOldAs: "kept.json" }).pipe(
          Effect.provideService(FileSystem.FileSystem, refusesReplacement),
          Effect.flip,
        );

        assert.deepEqual(yield* fileSystem.readDirectory(directory), [SETTINGS_FILE_NAME]);
        assert.equal(yield* fileSystem.readFileString(settingsPath), "corrupt");
      }),
    ),
  );

  it.effect("two writers' overlapping writes both land, leaving only the settings file", () =>
    withDirectory((directory) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        const writes = Array.from({ length: 8 }, (_, index) =>
          writeSettingsFileAtomic(directory, `{"version":${index}}\n`, { writer: `tab-${index}` }),
        );

        yield* Effect.all(writes, { concurrency: "unbounded" });

        const entries = yield* fileSystem.readDirectory(directory);
        assert.deepEqual([...entries].sort(), [SETTINGS_FILE_NAME]);
      }),
    ),
  );
});
