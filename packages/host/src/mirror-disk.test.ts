import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, it } from "@effect/vitest";
import { MIRROR_FILE_MODE } from "@repo/features/sandbox-mirror-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import { mirrorWritten } from "./mirror-disk.js";

const encoder = new TextEncoder();

const disk = Layer.merge(NodeFileSystem.layer, NodePath.layer);

describe("mirror-disk", () => {
  it.effect("writes a file inside the mirror and refuses every path that leaves it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* temporaryDirectoryScoped("mirror-escape-");
      const root = path.join(folder, "repository");
      const outside = path.join(folder, "outside");
      yield* fileSystem.makeDirectory(root);
      yield* fileSystem.makeDirectory(outside);
      yield* fileSystem.symlink(outside, path.join(root, "out"));
      const bytes = encoder.encode("hello");
      const mode = MIRROR_FILE_MODE.EXECUTABLE;

      for (const refused of [
        path.join(outside, "x"),
        "../outside/x",
        "a/../../x",
        ".git/config",
        "out/x",
      ]) {
        assert.equal(yield* mirrorWritten(root, { path: refused, mode, bytes }), false, refused);
      }

      // Note that a link the checkout holds beside the target is never written through.
      yield* fileSystem.makeDirectory(path.join(root, "bin"));
      yield* fileSystem.symlink(path.join(outside, "x"), path.join(root, "bin", "run.mirroring"));
      assert.equal(yield* mirrorWritten(root, { path: "bin/run", mode, bytes }), true);
      assert.deepEqual(yield* fileSystem.readDirectory(outside), []);
      const written = path.join(root, "bin", "run");
      assert.equal(yield* fileSystem.readFileString(written), "hello");
      assert.equal((yield* fileSystem.stat(written)).mode & 0o777, 0o755);
    }).pipe(Effect.provide(disk)),
  );
});
