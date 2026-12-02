import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH, IDEMPOTENCY_KEY } from "@repo/features";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import type { WorkspacesLiveAnswer } from "@repo/features/workspace-live";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type RecordedRequest, recordingHttpClient } from "@repo/wire/testing";
import { Context, Effect, ErrorReporter, Layer, Path } from "effect";
import * as FileSystem from "effect/FileSystem";
import type { AccountSourceHost } from "./account-source.js";
import { hostAssemblyLayer } from "./compose-host.js";
import { HostAssemblyTag, hostStandingLayer } from "./effect/host.js";
import type { LocalStoreBackend } from "./local-copy.js";
import type { LocalDatabaseDriver } from "./local-database.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import type { SecretCipher as SecretCipherType } from "./settings-store.js";
import { fixedAccountSource } from "./testing/fixed-account-source.js";
import { machineOver } from "./testing/host-machine.js";
import { planListRow } from "./testing/task-list-rows.js";

describe("the account's local database", () => {
  const SIGNED_IN = {
    status: ACCOUNT_STATUS.SIGNED_IN,
    id: "user-dana",
    email: "dana@example.com",
    provider: ACCOUNT_PROVIDER.GITHUB,
  } as const;

  const WORKSPACES: WorkspacesLiveAnswer = {
    url: LIVE_POLL_URL,
    queries: {
      workspaces: {
        capability: "",
        queryFingerprint: "",
        expiresAt: Number.MAX_SAFE_INTEGER,
        digest: "w1",
        rows: [
          {
            id: "workspace-acme",
            name: "Acme",
            slug: "acme",
            own: true,
            personal: true,
            role: "owner",
            memberCount: 1,
            photoVersion: null,
            ownerImage: null,
          },
        ],
      },
      installations: {
        capability: "",
        queryFingerprint: "",
        expiresAt: Number.MAX_SAFE_INTEGER,
        digest: "i1",
        rows: [],
      },
      experiments: {
        capability: "",
        queryFingerprint: "",
        expiresAt: Number.MAX_SAFE_INTEGER,
        digest: "e1",
        rows: [],
      },
    },
  };

  const INVITES = planListRow("7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10", "Teammate invitations");

  const polled = (queries: Readonly<Record<string, { readonly rows?: readonly unknown[] }>>) =>
    Response.json({
      url: LIVE_POLL_URL,
      queries: Object.fromEntries(
        Object.entries(queries).map(([part, query]) => [
          part,
          {
            capability: "",
            queryFingerprint: "",
            expiresAt: Number.MAX_SAFE_INTEGER,
            digest: part,
            ...query,
            rows: JSON.stringify(query.rows ?? []),
          },
        ]),
      ),
    });

  const SERVICE = {
    UNANSWERED: "unanswered",
    WRITTEN: "written",
  } as const;

  type RenameAnswer = (typeof SERVICE)[keyof typeof SERVICE];

  const answered = (renamed: RenameAnswer) => (request: RecordedRequest) => {
    if (request.pathname === HOSTED_SERVICE_PATH.LIVE_WORKSPACES) return polled(WORKSPACES.queries);

    if (request.pathname === HOSTED_SERVICE_PATH.LIVE_TASKS) {
      return polled({ tasks: { rows: [INVITES] }, agents: {} });
    }

    if (request.pathname === `/api/tasks/${INVITES.id}` && renamed === SERVICE.WRITTEN) {
      return Response.json({ error: HOSTED_API_ERROR.ALREADY_WRITTEN }, { status: 409 });
    }

    return new Response(null, { status: 503 });
  };

  const renameKeys = (requests: readonly RecordedRequest[]) =>
    requests.flatMap((request) =>
      request.pathname === `/api/tasks/${INVITES.id}`
        ? [request.headers.get(IDEMPOTENCY_KEY.HEADER)]
        : [],
    );

  const signedIn = (
    driver: Layer.Layer<LocalDatabaseDriver> | Layer.Layer<LocalStoreBackend>,
    launch: {
      readonly stateRoot?: string;
      readonly cipher?: SecretCipherType;
      readonly renamed?: RenameAnswer;
    } = {},
  ) =>
    Effect.gen(function* () {
      const stateRoot =
        launch.stateRoot ?? (yield* temporaryDirectoryScoped("host-local-database-"));

      const reported: unknown[] = [];
      let gate: AccountSourceHost | undefined;

      const service = recordingHttpClient(answered(launch.renamed ?? SERVICE.UNANSWERED));

      const host = hostStandingLayer.pipe(
        Layer.provideMerge(hostAssemblyLayer([])),
        Layer.provide(
          Layer.mergeAll(
            machineOver(stateRoot, { service: service.layer }),
            fixedAccountSource({
              account: SIGNED_IN,
              ...(launch.cipher === undefined ? undefined : { tokenCipher: launch.cipher }),
              opened: (opened) => {
                gate = opened;
              },
            }),
            driver,
          ),
        ),
      );

      const built = yield* Layer.build(host).pipe(
        Effect.provide(
          ErrorReporter.layer([
            ErrorReporter.make(({ error, attributes }) => {
              reported.push({ message: error.message, ...attributes });
            }),
          ]),
        ),
      );

      const polled = () =>
        service.requests.some(
          (request) =>
            request.searchParams.get("poll") === "true" &&
            request.pathname === HOSTED_SERVICE_PATH.LIVE_WORKSPACES,
        );

      yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))).pipe(
        Effect.repeat({ until: polled, times: 1_000 }),
      );
      const folder = (yield* Path.Path).join(stateRoot, "accounts", SIGNED_IN.id);

      return {
        folder,
        reported,
        polled,
        requests: service.requests,
        acts: Context.get(built, HostAssemblyTag).acts,
        signOut: Effect.suspend(() => gate?.stopCapabilities ?? Effect.die("never opened")),
      };
    });

  it.effect("keeps a list the service answered at sign-in, and is deleted at a sign-out", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const host = yield* signedIn(nodeSqliteDriverLayer);
        const fileSystem = yield* FileSystem.FileSystem;
        const database = new DatabaseSync(`${host.folder}/local.sqlite`, { readOnly: true });

        const kept = database
          .prepare("SELECT read, key FROM held WHERE kind = 'workspace'")
          .all()
          .map((row) => ({ read: row.read, key: row.key }));

        database.close();
        assert.deepEqual(kept, [{ read: "workspaces", key: "workspace-acme" }]);

        yield* host.signOut;
        assert.equal(yield* fileSystem.exists(host.folder), false);
      }),
    ).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  const renameSent = (requests: readonly RecordedRequest[]) =>
    Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))).pipe(
      Effect.repeat({ until: () => renameKeys(requests).length > 0, times: 1_000 }),
    );

  it.effect("sends a write left waiting at a quit after the relaunch, under its key", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");

      const asked = yield* Effect.scoped(
        Effect.gen(function* () {
          const host = yield* signedIn(nodeSqliteDriverLayer, { stateRoot });
          yield* host.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invites" });
          yield* renameSent(host.requests);

          return renameKeys(host.requests);
        }),
      );

      const relaunched = yield* Effect.scoped(
        Effect.gen(function* () {
          const host = yield* signedIn(nodeSqliteDriverLayer, {
            stateRoot,
            renamed: SERVICE.WRITTEN,
          });

          yield* renameSent(host.requests);

          return renameKeys(host.requests);
        }),
      );

      assert.equal(asked.length, 1);
      assert.deepEqual(relaunched, asked);
    }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );
});
