import { instabox } from "@computesdk/instabox";
import { vercel } from "@computesdk/vercel";
import { assert, it } from "@effect/vitest";
import {
  Sandbox as InstaboxSandbox,
  type Snapshot as InstaboxSnapshot,
} from "@insforge/instabox-sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Effect } from "effect";
import { afterEach, vi } from "vitest";
import { computeSandbox } from "../compute-sandbox.js";
import { onInstance } from "../native-commands.js";
import { SNAPSHOT_PROGRESS, type SnapshotProgress } from "../vocabulary.js";
import { instaboxFileBytes, vercelFileBytes } from "./file-bytes.js";
import { instaboxCommands } from "./instabox-commands.js";
import { instaboxRefusal, vercelRefusal } from "./refusals.js";
import { instaboxSnapshotProgressOf, vercelSnapshotProgressOf } from "./snapshot-progress.js";
import { vercelCommands } from "./vercel-commands.js";

const SANDBOX = "sandbox-fixture";

const SOURCE = "put-away-fixture";

const SNAPSHOT = "sn_fixture";

const instaboxSnapshot = (status: string): InstaboxSnapshot => ({
  id: SNAPSHOT,
  name: SOURCE,
  sourceMachineId: SANDBOX,
  sourceSnapshotSeq: 1,
  template: { id: "universal", version: "1", digest: "sha256:fixture" },
  rootSizeBytes: 1,
  status,
  createdAt: "2026-12-09T12:00:00Z",
});

const vercelSnapshot = (status: "created" | "failed") => ({
  id: SNAPSHOT,
  sourceSessionId: SOURCE,
  region: "iad1",
  status,
  sizeBytes: 1,
  createdAt: 1,
  updatedAt: 1,
});

afterEach(() => {
  vi.restoreAllMocks();
});

it.effect.each([
  {
    said: "an InstaBox snapshot still being saved is taking",
    status: "pending",
    read: { status: SNAPSHOT_PROGRESS.TAKING },
  },
  {
    said: "an InstaBox snapshot saved is taken",
    status: "ready",
    read: { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: SNAPSHOT },
  },
] satisfies readonly { said: string; status: string; read: SnapshotProgress }[])(
  "$said, found by the name its put-away gave it",
  ({ status, read }) =>
    Effect.gen(function* () {
      vi.spyOn(InstaboxSandbox, "connect").mockResolvedValue(
        Object.assign(Object.create(InstaboxSandbox.prototype), { sandboxId: SANDBOX }),
      );
      vi.spyOn(InstaboxSandbox, "listSnapshots").mockResolvedValue([instaboxSnapshot(status)]);

      const api = computeSandbox(instabox({ apiKey: "key-fixture" }), {
        vcpus: 4,
        classify: instaboxRefusal,
        snapshotProgressOf: instaboxSnapshotProgressOf,
        commands: onInstance(instaboxCommands),
        files: instaboxFileBytes,
      });

      assert.deepEqual(
        yield* api.snapshotProgress(SANDBOX, { source: SOURCE, snapshotId: undefined }),
        read,
      );
    }),
);

it.effect.each([
  {
    said: "a Vercel session still snapshotting is taking",
    session: "snapshotting",
    listed: [],
    read: { status: SNAPSHOT_PROGRESS.TAKING },
  },
  {
    said: "a Vercel snapshot created from the put-away's session is taken",
    session: "stopped",
    listed: [vercelSnapshot("created")],
    read: { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: SNAPSHOT },
  },
  {
    said: "a Vercel snapshot that failed is failed",
    session: "stopped",
    listed: [vercelSnapshot("failed")],
    read: { status: SNAPSHOT_PROGRESS.FAILED, snapshotId: SNAPSHOT },
  },
] satisfies readonly {
  said: string;
  session: VercelSandbox["status"];
  listed: readonly ReturnType<typeof vercelSnapshot>[];
  read: SnapshotProgress;
}[])("$said, found by the session its put-away snapshotted", ({ session, listed, read }) =>
  Effect.gen(function* () {
    const box: VercelSandbox = Object.create(VercelSandbox.prototype);
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(VercelSandbox.prototype, "status", "get").mockReturnValue(session);

    vi.spyOn(VercelSandbox.prototype, "currentSession").mockReturnValue(
      Object.assign(Object.create(null), { sessionId: SOURCE }),
    );

    vi.spyOn(VercelSandbox.prototype, "listSnapshots").mockResolvedValue(
      Object.assign(Object.create(null), { toArray: async () => listed }),
    );

    const api = computeSandbox(
      vercel({ token: "token-fixture", teamId: "team-fixture", projectId: "project-fixture" }),
      {
        vcpus: 2,
        classify: vercelRefusal,
        snapshotProgressOf: vercelSnapshotProgressOf,
        commands: onInstance(vercelCommands),
        files: vercelFileBytes,
      },
    );

    assert.deepEqual(
      yield* api.snapshotProgress(SANDBOX, { source: SOURCE, snapshotId: undefined }),
      read,
    );
  }),
);

it.effect("a Vercel snapshot whose sandbox is gone is taken by the id its put-away recorded", () =>
  Effect.gen(function* () {
    const read = yield* Effect.promise(() =>
      vercelSnapshotProgressOf({
        instance: undefined,
        listed: async () => [],
        taking: { source: SOURCE, snapshotId: SNAPSHOT },
      }),
    );

    assert.deepEqual(read, { status: SNAPSHOT_PROGRESS.TAKEN, snapshotId: SNAPSHOT });
  }),
);
