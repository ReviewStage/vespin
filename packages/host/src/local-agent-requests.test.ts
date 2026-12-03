import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  DEVICE_AGENT_REQUEST_KIND,
  type DeviceAgentLayout,
  deviceAgentAttachmentsFolder,
  deviceAgentLayoutIn,
  deviceAgentsFolder,
  deviceAgentTempFolder,
} from "@repo/features/device-agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
import { answeredLocalAgentRequest } from "./local-agent-requests.js";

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

const read = (layout: DeviceAgentLayout, path: string) =>
  answeredLocalAgentRequest(layout, BOX, {
    kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
    args: { path, maxBytes: 1_024 },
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
        const answer = yield* read(layout, `${layout.sharedFiles}/notes.txt`);
        assert.deepStrictEqual(answer, { kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE, bytes: null });
      }).pipe(Effect.scoped, Effect.provide(NODE)),
  );
});
