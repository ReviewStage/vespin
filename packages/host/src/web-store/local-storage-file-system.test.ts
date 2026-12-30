import assert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import * as FileSystem from "effect/FileSystem";
import { vi } from "vitest";
import { FILES_KEY, localStorageFileSystem, memoryStorage } from "./local-storage-file-system.js";

const SETTINGS = "/app/settings.json";

const MOVED = "/app/moved.json";

const filesText = (files: Readonly<Record<string, string>>) => JSON.stringify(files);

describe("localStorageFileSystem", () => {
  it.effect("parses what the storage holds once, however many reads and writes follow", () => {
    const storage = memoryStorage();
    storage.setItem(FILES_KEY, filesText({ [SETTINGS]: "one" }));
    const setItem = vi.spyOn(storage, "setItem");

    return Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const parse = vi.spyOn(JSON, "parse");
      yield* Effect.addFinalizer(() => Effect.sync(() => parse.mockRestore()));

      assert.equal(yield* fileSystem.readFileString(SETTINGS), "one");
      yield* fileSystem.writeFileString(SETTINGS, "two");
      yield* fileSystem.rename(SETTINGS, MOVED);
      assert.equal(yield* fileSystem.exists(SETTINGS), false);
      assert.equal(yield* fileSystem.readFileString(MOVED), "two");
      yield* fileSystem.remove(MOVED);

      assert.equal(parse.mock.calls.length, 1);
      assert.equal(setItem.mock.calls.length, 3);
      assert.equal(storage.getItem(FILES_KEY), filesText({}));
    }).pipe(Effect.scoped, Effect.provide(localStorageFileSystem(storage)));
  });

  it.effect("reads and keeps what another tab stored after this one read", () => {
    const storage = memoryStorage();

    return Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      yield* fileSystem.writeFileString(SETTINGS, "ours");

      storage.setItem(FILES_KEY, filesText({ [SETTINGS]: "theirs", [MOVED]: "new" }));
      assert.equal(yield* fileSystem.readFileString(SETTINGS), "theirs");

      yield* fileSystem.writeFileString(SETTINGS, "ours again");
      assert.equal(
        storage.getItem(FILES_KEY),
        filesText({ [SETTINGS]: "ours again", [MOVED]: "new" }),
      );

      storage.removeItem(FILES_KEY);
      assert.equal(yield* fileSystem.exists(SETTINGS), false);
    }).pipe(Effect.provide(localStorageFileSystem(storage)));
  });

  it.effect("still reads what stood where the storage refuses a write", () => {
    const storage = memoryStorage();
    storage.setItem(FILES_KEY, filesText({ [SETTINGS]: "stood" }));
    vi.spyOn(storage, "setItem").mockImplementation(() => {
      throw new Error("full");
    });

    return Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      yield* Effect.flip(fileSystem.writeFileString(SETTINGS, "refused"));

      assert.equal(yield* fileSystem.readFileString(SETTINGS), "stood");
    }).pipe(Effect.provide(localStorageFileSystem(storage)));
  });
});
