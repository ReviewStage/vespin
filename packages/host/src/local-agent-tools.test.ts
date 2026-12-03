import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import type { AgentToolPart, AgentToolPin } from "@repo/agent-runner/pins";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import * as FileSystem from "effect/FileSystem";
import { localAgentTool } from "./local-agent-tools.js";

const NODE = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

/** A release of the test's own: `tool-1.0/bin/tool` and a file beside it no member names, gzipped, pinned by its own size and digest. */
const release = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const scratch = yield* temporaryDirectoryScoped("agent-tool-release-");
  yield* fileSystem.makeDirectory(`${scratch}/tool-1.0/bin`, { recursive: true });
  yield* fileSystem.writeFileString(`${scratch}/tool-1.0/bin/tool`, "#!/bin/sh\necho tool\n", {
    mode: 0o755,
  });
  yield* fileSystem.writeFileString(`${scratch}/tool-1.0/unpinned.txt`, "left in the archive");
  execFileSync("tar", ["-czf", `${scratch}/tool.tgz`, "-C", scratch, "tool-1.0"]);
  const archive = readFileSync(`${scratch}/tool.tgz`);

  const pin: AgentToolPin = {
    NAME: "tool",
    VERSION: "1.0",
    ARCHIVE: "https://releases.test/tool-1.0.tgz",
    SHA256: createHash("sha256").update(archive).digest("hex"),
    BYTES: archive.length,
    ROOT: "tool-1.0",
    MEMBERS: ["bin/tool"],
    BINARY: "bin/tool",
  };

  return { archive, pin };
});

/** A part of the test's own: `package/index.js`, gzipped, pinned by its own size and digest, kept at `node_modules/part`. */
const part = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const scratch = yield* temporaryDirectoryScoped("agent-tool-part-");
  yield* fileSystem.makeDirectory(`${scratch}/package`, { recursive: true });
  yield* fileSystem.writeFileString(`${scratch}/package/index.js`, "export {};\n");
  execFileSync("tar", ["-czf", `${scratch}/part.tgz`, "-C", scratch, "package"]);
  const archive = readFileSync(`${scratch}/part.tgz`);

  const pinned: AgentToolPart = {
    ARCHIVE: "https://releases.test/part-1.0.tgz",
    SHA256: createHash("sha256").update(archive).digest("hex"),
    BYTES: archive.length,
    ROOT: "package",
    INTO: "node_modules/part",
  };

  return { archive, pinned };
});

/** Answers the build's archive or its part's, by the address asked. */
const answering = (build: Uint8Array<ArrayBuffer>, piece: Uint8Array<ArrayBuffer>) =>
  fakeHttpClientLayer((url) => new Response(url.includes("part-") ? piece : build));

describe("localAgentTool", () => {
  it.effect(
    "keeps nothing of an archive whose SHA-256 is not the pin's, not even the part it streamed, and answers no binary",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const root = yield* temporaryDirectoryScoped("agent-tools-");
        const { archive, pin } = yield* release;
        const tampered = Uint8Array.from(archive);
        tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;

        const found = yield* localAgentTool(root, pin).pipe(
          Effect.provide(fakeHttpClientLayer(() => new Response(tampered))),
        );

        assert.isTrue(Option.isNone(found));
        assert.deepStrictEqual(yield* fileSystem.readDirectory(`${root}/agent-tools/tool`), []);
      }).pipe(Effect.scoped, Effect.provide(NODE)),
  );

  it.effect("keeps nothing of a build one of whose parts is not its pin's SHA-256", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const root = yield* temporaryDirectoryScoped("agent-tools-");
      const { archive, pin } = yield* release;
      const { archive: piece, pinned } = yield* part;
      const tampered = Uint8Array.from(piece);
      tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;

      const found = yield* localAgentTool(root, { ...pin, PARTS: [pinned] }).pipe(
        Effect.provide(answering(archive, tampered)),
      );

      assert.isTrue(Option.isNone(found));
      assert.deepStrictEqual(yield* fileSystem.readDirectory(`${root}/agent-tools/tool`), []);
    }).pipe(Effect.scoped, Effect.provide(NODE)),
  );
});
