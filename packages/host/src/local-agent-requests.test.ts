import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  DEVICE_AGENT_REQUEST_KIND,
  deviceAgentAttachmentsFolder,
  deviceAgentLayoutIn,
  deviceAgentsFolder,
  deviceAgentTempFolder,
} from "@repo/features/device-agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
import { answeredLocalAgentRequest, writtenAgentFile } from "./local-agent-requests.js";
import { freshFileWritten } from "./node/fresh-file.js";

const AGENT = "6f1c2b9e-1d3a-4c55-9a0e-2f6b8c1d0e11";

const NODE = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

/** The box a request is answered on: the test's own PATH, and git told to read no system config. */
const BOX = {
  env: { PATH: process.env.PATH ?? "/usr/bin:/bin", GIT_CONFIG_NOSYSTEM: "1" },
  gh: "/usr/local/bin/gh",
};

/** The agent's layout on a device whose home, machine temp, and state folders stand under the root given. */
const layoutUnder = (root: string) =>
  deviceAgentLayoutIn(
    {
      agentsFolder: deviceAgentsFolder(`${root}/home`),
      tempFolder: deviceAgentTempFolder(`${root}/tmp`),
      attachmentsFolder: deviceAgentAttachmentsFolder(`${root}/state`),
    },
    AGENT,
  );

/** The folders the host trusts on that device: its home, its state folder, and its machine temp. */
const anchorsUnder = (root: string) => [`${root}/home`, `${root}/state`, `${root}/tmp`];

/** Another agent of the machine, whose shared files stand beside this one's in the machine's temp folder. */
const OTHER_AGENT = "0b2d4f6a-8c1e-4a3b-9d5f-7e9a1c3b5d70";

/**
 * A home, a machine temp folder, and a state folder, with one agent's
 * worktree, attachments, and shared files each holding a file, a secret
 * beside the home, another agent's shared file, and a symlink in the
 * worktree pointing at the secret.
 */
const staged = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* temporaryDirectoryScoped("local-agent-");
  const layout = layoutUnder(root);

  for (const place of [layout.checkoutPath, layout.attachments, layout.sharedFiles]) {
    yield* fileSystem.makeDirectory(place, { recursive: true });
    yield* fileSystem.writeFileString(`${place}/notes.txt`, "the agent's own");
  }

  yield* fileSystem.writeFileString(`${root}/secret.txt`, "the developer's own");
  yield* fileSystem.makeDirectory(`${root}/tmp/vespin/${OTHER_AGENT}`, { recursive: true });
  yield* fileSystem.writeFileString(`${root}/tmp/vespin/${OTHER_AGENT}/notes.txt`, "another's");
  yield* fileSystem.symlink(`${root}/secret.txt`, `${layout.checkoutPath}/escape.txt`);

  return { root, layout };
});

const read = (root: string, path: string) =>
  answeredLocalAgentRequest(layoutUnder(root), anchorsUnder(root), BOX, {
    kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
    args: { path, maxBytes: 1_024 },
  });

const write = (root: string, path: string, fresh: string) =>
  writtenAgentFile(
    layoutUnder(root),
    anchorsUnder(root),
    { path, mode: 0o666, contents: new TextEncoder().encode("from the service") },
    { name: fresh, write: freshFileWritten },
  );

describe("writtenAgentFile", () => {
  it.effect(
    "writes a file into a place that has no folder yet, with exactly the mode asked whatever the umask, and leaves nothing beside it",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const { root } = yield* staged;
        const device = `${root}/fresh`;
        const layout = layoutUnder(device);
        const target = `${layout.attachments}/description/spec.pdf`;

        for (const anchor of anchorsUnder(device))
          yield* fileSystem.makeDirectory(anchor, { recursive: true });

        assert.isTrue(yield* write(device, target, "fresh-1"));
        assert.strictEqual(yield* fileSystem.readFileString(target), "from the service");
        assert.strictEqual((yield* fileSystem.stat(target)).mode & 0o777, 0o666);
        assert.deepStrictEqual(
          yield* fileSystem.readDirectory(`${layout.attachments}/description`),
          ["spec.pdf"],
        );
      }).pipe(Effect.scoped, Effect.provide(NODE)),
  );

  it.effect(
    "writes nothing outside the agent's places through a link it left in them: a linked file, a linked folder, its own folder a link, the agents' folder above it a link, or a second name of a file outside",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const { root, layout } = yield* staged;
        yield* fileSystem.makeDirectory(`${root}/outside`);
        yield* fileSystem.symlink(`${root}/outside`, `${layout.checkoutPath}/planted`);
        yield* fileSystem.link(`${root}/secret.txt`, `${layout.checkoutPath}/named.txt`);

        const linkedFile = yield* write(root, `${layout.checkoutPath}/escape.txt`, "fresh-1");
        const linkedFolder = yield* write(root, `${layout.checkoutPath}/planted/k`, "fresh-2");
        const secondName = yield* write(root, `${layout.checkoutPath}/named.txt`, "fresh-3");

        yield* fileSystem.rename(layout.folder, `${root}/moved`);
        yield* fileSystem.symlink(`${root}/outside`, layout.folder);
        const linkedPlace = yield* write(root, `${layout.folder}/notes.md`, "fresh-4");

        const agents = layout.folder.slice(0, layout.folder.lastIndexOf("/"));
        yield* fileSystem.rename(agents, `${root}/moved-agents`);
        yield* fileSystem.symlink(`${root}/outside`, agents);
        const linkedRoot = yield* write(root, `${layout.folder}/notes.md`, "fresh-5");

        assert.deepStrictEqual(
          [linkedFile, linkedFolder, linkedPlace, linkedRoot],
          [false, false, false, false],
        );
        assert.isTrue(secondName);
        assert.strictEqual(
          yield* fileSystem.readFileString(`${root}/secret.txt`),
          "the developer's own",
        );
        assert.deepStrictEqual(yield* fileSystem.readDirectory(`${root}/outside`), []);
      }).pipe(Effect.scoped, Effect.provide(NODE)),
  );
});

describe("answeredLocalAgentRequest", () => {
  it.effect(
    "refuses a read in its shared files once their root is a link someone else left in the machine's temp folder",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const { root, layout } = yield* staged;
        yield* fileSystem.rename(`${root}/tmp/vespin`, `${root}/planted`);
        yield* fileSystem.symlink(`${root}/planted`, `${root}/tmp/vespin`);
        const answer = yield* read(root, `${layout.sharedFiles}/notes.txt`);
        assert.deepStrictEqual(answer, { kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE, bytes: null });
      }).pipe(Effect.scoped, Effect.provide(NODE)),
  );
});
