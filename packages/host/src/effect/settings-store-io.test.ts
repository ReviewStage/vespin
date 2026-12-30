import assert from "node:assert/strict";
import path from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer, type Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import type { PlatformError } from "effect/PlatformError";
import { vi } from "vitest";
import {
  FILES_KEY,
  localStorageFileSystem,
  memoryStorage,
} from "../web-store/local-storage-file-system.js";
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

  it.effect("writes the browser's storage once, with no other file in between", () =>
    Effect.gen(function* () {
      const storage = memoryStorage();
      const setItem = vi.spyOn(storage, "setItem");

      yield* writeSettingsFileAtomic("/app", '{"version":2}\n').pipe(
        Effect.provide(Layer.merge(localStorageFileSystem(storage), NodePath.layer)),
      );

      assert.deepEqual(setItem.mock.calls, [
        [FILES_KEY, JSON.stringify({ "/app/settings.json": '{"version":2}\n' })],
      ]);
    }),
  );
});
