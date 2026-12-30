import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  fixedBearer,
  HOSTED_API_ERROR,
  HOSTED_SERVICE_PATH,
  IDEMPOTENCY_KEY,
} from "@repo/features";
import { PRODUCT_ACCOUNT_ACTION, PRODUCT_EVENT } from "@repo/features/analytics";
import { INTEGRATION_CALL_FAILURE } from "@repo/features/integration-view";
import { INTEGRATION_LANDING, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_POLL_URL, LIVE_READ } from "@repo/features/live-wire";
import { SYNC_SWITCHES } from "@repo/features/sync-families";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { WorkspacesLiveAnswer } from "@repo/features/workspace-live";
import { GATEWAY_EVENT, GATEWAY_METHOD } from "@repo/gateway";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import type { KeptName } from "@repo/sync";
import { jsonRoundTrip, type WireValue } from "@repo/wire";
import { type RecordedRequest, recordingHttpClient } from "@repo/wire/testing";
import { Context, Deferred, Effect, Exit, Fiber, Layer, Option, Path, Schema } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { TestClock } from "effect/testing";
import type { AccountSourceHost } from "./account-source.js";
import { hostAssemblyLayer } from "./compose-host.js";
import {
  HostAssemblyTag,
  HostOpeningTag,
  hostStandingBesideOpeningLayer,
  hostStandingLayer,
} from "./effect/host.js";
import { SecretCipher as SecretCipherTag, SignInConsent } from "./effect/seams.js";
import { FirstDrawn } from "./first-drawn.js";
import { KEPT_LIST } from "./kept-lists.js";
import { LocalStoreBackend, queuedWritesKept } from "./local-copy.js";
import { KEPT_KINDS, LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { oauthAccountSourceLayer } from "./oauth-account-source.js";
import { ActPress } from "./open-address.js";
import { POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { EncryptedStorageUnavailable, type SecretCipher } from "./settings-store.js";
import { fixedAccountSource } from "./testing/fixed-account-source.js";
import { machineOver } from "./testing/host-machine.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

const READY_LIST = Schema.Struct({ listStatus: Schema.Literal(TASKS_READ.READY) });

const decodeSyncApplied = Schema.decodeUnknownOption(
  Schema.Struct({ syncApplied: Schema.Array(Schema.String) }),
);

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

  const polled = (
    queries: Readonly<
      Record<
        string,
        { readonly rows?: readonly unknown[]; readonly sync?: { readonly next: string } }
      >
    >,
  ) =>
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
    launch: {
      readonly stateRoot?: string;
      readonly cipher?: SecretCipher;
      readonly renamed?: RenameAnswer;
    } = {},
  ) =>
    Effect.gen(function* () {
      const stateRoot =
        launch.stateRoot ?? (yield* temporaryDirectoryScoped("host-local-database-"));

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
            nodeSqliteDriverLayer,
          ),
        ),
      );

      const built = yield* Layer.build(host);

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
        polled,
        requests: service.requests,
        acts: Context.get(built, HostAssemblyTag).acts,
        queuedWrites: Context.get(built, HostAssemblyTag).queuedWrites,
        syncApplied: Effect.map(
          Context.get(built, HostAssemblyTag).gateway.call(GATEWAY_METHOD.CLIENT_BOOTSTRAP),
          (answer) =>
            answer.ok
              ? Option.getOrUndefined(decodeSyncApplied(answer.result))?.syncApplied
              : undefined,
        ),
        signOut: Effect.suspend(() => gate?.stopCapabilities ?? Effect.die("never opened")),
      };
    });

  it.effect("keeps a list the service answered at sign-in, and is deleted at a sign-out", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const host = yield* signedIn();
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

  it.effect(
    "tells a window every sync family once its storage opens, whatever an older app stored for the account, and none once it signs out",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
          const fileSystem = yield* FileSystem.FileSystem;
          yield* fileSystem.writeFileString(
            `${stateRoot}/settings.json`,
            JSON.stringify({
              version: 2,
              experiments: {
                accountEmail: SIGNED_IN.email,
                choices: Object.fromEntries(SYNC_SWITCHES.map((key) => [key, false])),
              },
            }),
          );

          const host = yield* signedIn({ stateRoot });
          assert.deepEqual(yield* host.syncApplied, SYNC_SWITCHES);

          yield* host.signOut;
          assert.deepEqual(yield* host.syncApplied, []);
        }),
      ).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  const renameSent = (requests: readonly RecordedRequest[]) =>
    Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))).pipe(
      Effect.repeat({ until: () => renameKeys(requests).length > 0, times: 1_000 }),
    );

  const TOKENS = JSON.stringify({ accessToken: "access", refreshToken: "refresh" });

  const CIPHER: SecretCipher = {
    isAvailable: Effect.succeed(true),
    encrypt: (plainText) => Effect.succeed(new TextEncoder().encode(plainText)),
    decrypt: (cipherText) => Effect.succeed(new TextDecoder().decode(cipherText)),
  };

  it.effect("sends a write left waiting at a quit after the relaunch, under its key", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
      const fileSystem = yield* FileSystem.FileSystem;
      const { id, email, provider } = SIGNED_IN;
      yield* fileSystem.writeFileString(
        `${stateRoot}/settings.json`,
        JSON.stringify({
          version: 2,
          account: { id, email, provider, tokenCipher: Buffer.from(TOKENS).toString("base64") },
        }),
      );

      const asked = yield* Effect.scoped(
        Effect.gen(function* () {
          const host = yield* signedIn({ stateRoot, cipher: CIPHER });
          yield* host.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invites" });
          yield* renameSent(host.requests);
          const keys = renameKeys(host.requests);
          assert.equal(yield* host.queuedWrites, 1);

          return keys;
        }),
      );

      const relaunched = yield* Effect.scoped(
        Effect.gen(function* () {
          const host = yield* signedIn({
            stateRoot,
            cipher: CIPHER,
            renamed: SERVICE.WRITTEN,
          });

          yield* renameSent(host.requests);
          const keys = renameKeys(host.requests);
          yield* Effect.repeat(host.queuedWrites, { until: (queued) => queued === 0, times: 100 });
          assert.equal(yield* host.queuedWrites, 0);

          return keys;
        }),
      );

      assert.equal(asked.length, 1);
      assert.deepEqual(relaunched, asked);
    }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  const TOOLS = { tools: [{ name: "list_issues", description: "Lists the team's issues." }] };

  const ACME_ID = "workspace-acme";

  const toolsService = (tools: boolean) =>
    recordingHttpClient((request) => {
      if (request.pathname === HOSTED_SERVICE_PATH.LIVE_WORKSPACES) {
        return polled(WORKSPACES.queries);
      }

      if (request.pathname.endsWith(`/${INTEGRATION_PROVIDER.LINEAR}/tools`) && tools) {
        return Response.json(TOOLS);
      }

      return new Response(null, { status: 503 });
    });

  interface Held {
    readonly reached: Deferred.Deferred<void>;
    readonly laid: Deferred.Deferred<void>;
  }

  const heldOpen = Effect.all({ reached: Deferred.make<void>(), laid: Deferred.make<void>() });

  const OPEN_HELD_AT = {
    BEFORE: "before",
    AFTER: "after",
  } as const;

  type OpenHeldAt = (typeof OPEN_HELD_AT)[keyof typeof OPEN_HELD_AT];

  const heldThrough = (held: Held) =>
    Effect.andThen(Deferred.succeed(held.reached, undefined), Deferred.await(held.laid));

  const tabBackend = (
    stateRoot: string,
    workspacesLaid?: Held,
    openHeld?: Held,
    heldAt: OpenHeldAt = OPEN_HELD_AT.BEFORE,
  ) =>
    Layer.effect(
      LocalStoreBackend,
      Effect.map(sqliteBackend(stateRoot), (backend) => ({
        ...backend,
        open: (accountId: string) =>
          Effect.map(
            openHeld === undefined
              ? backend.open(accountId)
              : heldAt === OPEN_HELD_AT.BEFORE
                ? Effect.andThen(heldThrough(openHeld), backend.open(accountId))
                : Effect.tap(backend.open(accountId), () => heldThrough(openHeld)),
            (opened) => ({
              ...opened,
              rows: {
                ...opened.rows,
                loaded: (read: KeptName) =>
                  workspacesLaid === undefined || read.read !== KEPT_LIST.WORKSPACES.name
                    ? opened.rows.loaded(read)
                    : Deferred.succeed(workspacesLaid.reached, undefined).pipe(
                        Effect.andThen(Deferred.await(workspacesLaid.laid)),
                        Effect.andThen(opened.rows.loaded(read)),
                      ),
              },
            }),
          ),
      })),
    ).pipe(
      Layer.provide(Layer.mergeAll(nodeSqliteDriverLayer, NodeFileSystem.layer, NodePath.layer)),
    );

  const settled = (until: () => boolean) =>
    Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve))).pipe(
      Effect.repeat({ until, times: 1_000 }),
    );

  const heldTold = (told: readonly WireValue[], read: string, key: string) =>
    told.flatMap((payload) => {
      // SAFETY: the host tells each live read's slice whole, under its name, as built.
      const told = payload as {
        readonly read?: string;
        readonly held?: Readonly<
          Record<string, { readonly rows?: unknown; readonly kept?: boolean }>
        >;
      };

      const rows = told.held?.[key];

      return told.read === read && rows !== undefined ? [rows] : [];
    });

  const heldPins = (told: readonly WireValue[], agentId: string) =>
    told.flatMap((payload) => {
      // SAFETY: the host tells the pool rows slice whole, by kind, index, and value, as built.
      const said = payload as {
        readonly read?: string;
        readonly held?: Readonly<
          Record<
            string,
            Readonly<
              Record<
                string,
                Readonly<Record<string, { readonly rows?: unknown; readonly failed?: boolean }>>
              >
            >
          >
        >;
      };

      const rows = said.held?.[POOL_KIND.MESSAGE]?.[POOL_INDEX.PINNED]?.[agentId];

      return said.read === LIVE_READ.POOL_ROWS && rows !== undefined ? [rows] : [];
    });

  const toolsTold = (told: readonly WireValue[]) =>
    told.flatMap((payload) => {
      // SAFETY: the host tells each live read's slice whole, under its name, as built.
      const said = payload as {
        readonly read?: string;
        readonly held?: Readonly<
          Record<
            string,
            Readonly<Record<string, { readonly rows?: unknown; readonly kept?: boolean }>>
          >
        >;
      };

      const rows = said.held?.[ACME_ID]?.[INTEGRATION_PROVIDER.LINEAR];

      return said.read === LIVE_READ.INTEGRATION_TOOLS && rows !== undefined ? [rows] : [];
    });

  const tabOver = <Standing>(
    stores: ReturnType<typeof tabBackend> | typeof Layer.empty,
    stateRoot: string,
    standing: Layer.Layer<Standing, never, HostAssemblyTag>,
    service: ReturnType<typeof recordingHttpClient>,
  ) =>
    Effect.gen(function* () {
      let gate: AccountSourceHost | undefined;

      const built = yield* Layer.build(
        standing.pipe(
          Layer.provideMerge(hostAssemblyLayer([])),
          Layer.provide(
            Layer.mergeAll(
              machineOver(stateRoot, { service: service.layer }),
              fixedAccountSource({
                account: SIGNED_IN,
                opened: (opened) => {
                  gate = opened;
                },
              }),
              stores,
            ),
          ),
        ),
      );

      const assembly = Context.get(built, HostAssemblyTag);
      const told: WireValue[] = [];
      assembly.gateway.on(
        GATEWAY_EVENT.LIVE_READ_CHANGED,
        ({ payload }) => void told.push(jsonRoundTrip(payload) ?? null),
      );

      return {
        built,
        acts: assembly.acts,
        told,
        signOut: Effect.suspend(() => gate?.stopCapabilities ?? Effect.die("never opened")),
        signIn: Effect.suspend(() => gate?.startCapabilities ?? Effect.die("never opened")),
      };
    });

  const tab = <Standing>(
    stateRoot: string,
    standing: Layer.Layer<Standing, never, HostAssemblyTag>,
    service: ReturnType<typeof recordingHttpClient>,
    workspacesLaid?: Held,
    openHeld?: Held,
    heldAt?: OpenHeldAt,
  ) =>
    tabOver(tabBackend(stateRoot, workspacesLaid, openHeld, heldAt), stateRoot, standing, service);

  const RENAME_BODY = Schema.Struct({ name: Schema.String });

  const renamesAs = (requests: readonly RecordedRequest[]) =>
    requests.flatMap((request) => {
      if (request.pathname !== `/api/tasks/${INVITES.id}` || request.body === undefined) return [];
      const sent = Schema.decodeUnknownOption(Schema.fromJsonString(RENAME_BODY))(request.body);

      return Option.isSome(sent) ? [sent.value.name] : [];
    });

  const renamedWhileOpening = (stateRoot: string, renamed: RenameAnswer, name: string) =>
    Effect.gen(function* () {
      const service = recordingHttpClient(answered(renamed));
      const openHeld = yield* heldOpen;

      const launched = yield* tab(
        stateRoot,
        hostStandingBesideOpeningLayer,
        service,
        undefined,
        openHeld,
      );

      const opening = Context.get(launched.built, HostOpeningTag);
      yield* opening.begin;
      yield* Deferred.await(openHeld.reached);
      yield* Effect.forkScoped(launched.acts.TASKS_RENAME({ taskId: INVITES.id, name }));
      yield* Deferred.succeed(openHeld.laid, undefined);
      yield* opening.opened;

      return service.requests;
    });

  it.effect(
    "keeps a write made while the local database opens, and sends it after a relaunch",
    () =>
      Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");

        const asked = yield* Effect.scoped(
          Effect.gen(function* () {
            const requests = yield* renamedWhileOpening(stateRoot, SERVICE.UNANSWERED, "Invites");
            yield* renameSent(requests);

            return new Set(renameKeys(requests));
          }),
        );

        const relaunched = yield* Effect.scoped(
          Effect.gen(function* () {
            const host = yield* signedIn({
              stateRoot,
              renamed: SERVICE.WRITTEN,
            });

            yield* renameSent(host.requests);

            return new Set(renameKeys(host.requests));
          }),
        );

        assert.equal(asked.size, 1);
        assert.deepEqual(relaunched, asked);
      }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect(
    "sends a write left waiting at a quit before a write made while the relaunch opens",
    () =>
      Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");

        yield* Effect.scoped(
          Effect.gen(function* () {
            const host = yield* signedIn({ stateRoot });
            yield* host.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invites" });
            yield* renameSent(host.requests);
          }),
        );

        const sent = yield* Effect.scoped(
          Effect.gen(function* () {
            const requests = yield* renamedWhileOpening(stateRoot, SERVICE.WRITTEN, "Invitations");
            yield* settled(() => renamesAs(requests).length >= 2);

            return renamesAs(requests);
          }),
        );

        assert.deepEqual(sent, ["Invites", "Invitations"]);
      }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect(
    "never sends a write waiting when the account's capabilities stop, and holds the next until they open again",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
          const service = recordingHttpClient(answered(SERVICE.WRITTEN));
          const openHeld = yield* heldOpen;

          const launched = yield* tab(
            stateRoot,
            hostStandingBesideOpeningLayer,
            service,
            undefined,
            openHeld,
          );

          const opening = Context.get(launched.built, HostOpeningTag);
          yield* opening.begin;
          yield* Deferred.await(openHeld.reached);

          const renaming = yield* Effect.forkScoped(
            launched.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invites" }),
          );

          yield* settled(() => renamesAs(service.requests).length > 0);
          yield* launched.signOut;
          yield* Deferred.succeed(openHeld.laid, undefined);
          const renamed = yield* Fiber.await(renaming);

          assert.equal(Exit.hasInterrupts(renamed), true);
          yield* opening.opened;

          const next = yield* Effect.forkScoped(
            launched.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invitations" }),
          );

          yield* settled(() => renamesAs(service.requests).length > 0);
          assert.deepEqual(renamesAs(service.requests), []);

          yield* launched.signIn;
          yield* Fiber.join(next);
          assert.deepEqual(renamesAs(service.requests), ["Invitations"]);
        }),
      ).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect(
    "never sends the outbox of an account whose local database finished opening after its capabilities stopped",
    () =>
      Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");

        yield* Effect.scoped(
          Effect.gen(function* () {
            const host = yield* signedIn({ stateRoot });
            yield* host.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invites" });
            yield* renameSent(host.requests);
          }),
        );

        const sent = yield* Effect.scoped(
          Effect.gen(function* () {
            const service = recordingHttpClient(answered(SERVICE.WRITTEN));
            const openHeld = yield* heldOpen;

            const launched = yield* tab(
              stateRoot,
              hostStandingBesideOpeningLayer,
              service,
              undefined,
              openHeld,
              OPEN_HELD_AT.AFTER,
            );

            const opening = Context.get(launched.built, HostOpeningTag);
            yield* opening.begin;
            yield* Deferred.await(openHeld.reached);
            yield* launched.signOut;
            yield* Deferred.succeed(openHeld.laid, undefined);
            yield* opening.opened;
            yield* settled(() => renamesAs(service.requests).length > 0);

            return renamesAs(service.requests);
          }),
        );

        assert.deepEqual(sent, []);
      }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect("sends writes at once after one waited out a local database that never opens", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
        const service = recordingHttpClient(answered(SERVICE.WRITTEN));
        const openHeld = yield* heldOpen;

        const launched = yield* tab(
          stateRoot,
          hostStandingBesideOpeningLayer,
          service,
          undefined,
          openHeld,
        );

        yield* Context.get(launched.built, HostOpeningTag).begin;
        yield* Deferred.await(openHeld.reached);

        yield* Effect.forkScoped(
          launched.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invites" }),
        );

        yield* settled(() => renamesAs(service.requests).length > 0);
        assert.deepEqual(renamesAs(service.requests), []);

        yield* TestClock.adjust("10 seconds");
        yield* settled(() => renamesAs(service.requests).length > 0);

        yield* Effect.forkScoped(
          launched.acts.TASKS_RENAME({ taskId: INVITES.id, name: "Invitations" }),
        );

        yield* settled(() => renamesAs(service.requests).length > 1);
        assert.deepEqual(renamesAs(service.requests), ["Invites", "Invitations"]);
      }),
    ).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect("starts no live read once the account's capabilities stopped while they opened", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
        const service = recordingHttpClient(answered(SERVICE.WRITTEN));
        const workspacesLaid = yield* heldOpen;

        const launched = yield* tab(
          stateRoot,
          hostStandingBesideOpeningLayer,
          service,
          workspacesLaid,
        );

        const opening = Context.get(launched.built, HostOpeningTag);
        yield* opening.begin;
        yield* Deferred.await(workspacesLaid.reached);
        yield* launched.signOut;
        const before = service.requests.length;
        yield* Deferred.succeed(workspacesLaid.laid, undefined);
        yield* opening.opened;
        yield* settled(() => service.requests.length > before);

        assert.deepEqual(
          service.requests.slice(before).map((request) => request.pathname),
          [],
        );
      }),
    ).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  it.effect("draws a read held before a tab's kept workspaces stood from its kept copy", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
      const linear = { provider: INTEGRATION_PROVIDER.LINEAR, workspaceId: ACME_ID };

      yield* Effect.scoped(
        Effect.gen(function* () {
          const service = toolsService(true);
          const first = yield* tab(stateRoot, hostStandingLayer, service);

          yield* settled(() =>
            service.requests.some(
              (request) =>
                request.searchParams.get("poll") === "true" &&
                request.pathname === HOSTED_SERVICE_PATH.LIVE_WORKSPACES,
            ),
          );

          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* first.acts.INTEGRATIONS_TOOLS_FOLLOW.hold(linear);
              yield* settled(() => toolsTold(first.told).some((tools) => tools.rows !== undefined));
            }),
          );
        }),
      );

      const drawn = yield* Effect.scoped(
        Effect.gen(function* () {
          const workspacesLaid = {
            reached: yield* Deferred.make<void>(),
            laid: yield* Deferred.make<void>(),
          };

          const next = yield* tab(
            stateRoot,
            hostStandingBesideOpeningLayer,
            toolsService(false),
            workspacesLaid,
          );

          const opening = Context.get(next.built, HostOpeningTag);
          yield* opening.begin;
          yield* Deferred.await(workspacesLaid.reached);
          yield* next.acts.INTEGRATIONS_TOOLS_FOLLOW.hold(linear);
          yield* Deferred.succeed(workspacesLaid.laid, undefined);
          yield* opening.opened;
          yield* settled(() => toolsTold(next.told).some((tools) => tools.kept === true));

          return toolsTold(next.told).find((tools) => tools.kept === true)?.rows;
        }),
      );

      assert.deepEqual(drawn, TOOLS);
    }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  const ACME_TASK = { ...INVITES, workspaceId: ACME_ID };
  const ACME_AGENT = { ...agentListRow(ACME_TASK.id, 1_000), workspaceId: ACME_ID };
  const MACHINES = { machines: [] };

  const listedService = (answers: () => boolean) =>
    recordingHttpClient((request) => {
      if (!answers()) return new Response(null, { status: 503 });

      if (request.pathname === HOSTED_SERVICE_PATH.LIVE_WORKSPACES) {
        return polled(WORKSPACES.queries);
      }

      if (request.pathname === HOSTED_SERVICE_PATH.LIVE_TASKS) {
        const sync = { next: "1" };

        return polled({
          tasks: { rows: [ACME_TASK], sync },
          agents: { rows: [ACME_AGENT], sync },
        });
      }

      if (request.pathname === `${HOSTED_SERVICE_PATH.AGENTS}/${ACME_AGENT.id}/workspace-tools`) {
        return Response.json(MACHINES);
      }

      return new Response(null, { status: 503 });
    });

  it.effect("draws an agent's read held before the task list stood from its kept copy", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
      const agent = { agentId: ACME_AGENT.id };

      yield* Effect.scoped(
        Effect.gen(function* () {
          const first = yield* tab(
            stateRoot,
            hostStandingLayer,
            listedService(() => true),
          );

          const toolsOf = () => heldTold(first.told, LIVE_READ.WORKSPACE_TOOLS, ACME_AGENT.id);

          yield* settled(() =>
            first.told.some((payload) => JSON.stringify(payload).includes(ACME_AGENT.id)),
          );

          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* first.acts.AGENTS_WORKSPACE_TOOLS_FOLLOW.hold(agent);
              yield* settled(() => toolsOf().some((tools) => tools.rows !== undefined));
            }),
          );
        }),
      );

      const drawn = yield* Effect.scoped(
        Effect.gen(function* () {
          const workspacesLaid = {
            reached: yield* Deferred.make<void>(),
            laid: yield* Deferred.make<void>(),
          };

          const next = yield* tab(
            stateRoot,
            hostStandingBesideOpeningLayer,
            listedService(() => false),
            workspacesLaid,
          );

          const toolsOf = () => heldTold(next.told, LIVE_READ.WORKSPACE_TOOLS, ACME_AGENT.id);
          const opening = Context.get(next.built, HostOpeningTag);
          yield* opening.begin;
          yield* Deferred.await(workspacesLaid.reached);
          yield* next.acts.AGENTS_WORKSPACE_TOOLS_FOLLOW.hold(agent);
          yield* Deferred.succeed(workspacesLaid.laid, undefined);
          yield* opening.opened;
          yield* settled(() => toolsOf().some((tools) => tools.kept === true));

          return toolsOf().find((tools) => tools.kept === true)?.rows;
        }),
      );

      assert.deepEqual(drawn, MACHINES);
    }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  const keepingEvery = Layer.effect(
    LocalDatabaseDriver,
    Effect.gen(function* () {
      const driver = yield* LocalDatabaseDriver;
      assert.ok(driver.collections);

      return { ...driver, collections: { ...driver.collections, kept: KEPT_KINDS.EVERY } };
    }),
  ).pipe(Layer.provide(nodeSqliteDriverLayer));

  const retiringBackend = (stateRoot: string, retiring: () => void) =>
    Layer.effect(
      LocalStoreBackend,
      Effect.map(sqliteBackend(stateRoot), (backend) => ({
        ...backend,
        open: (accountId: string) =>
          Effect.map(backend.open(accountId), (opened) => ({
            ...opened,
            collections: Effect.map(opened.collections, (kept) =>
              kept === undefined
                ? kept
                : { ...kept, retired: Effect.andThen(Effect.sync(retiring), kept.retired) },
            ),
          })),
      })),
    ).pipe(Layer.provide(Layer.mergeAll(keepingEvery, NodeFileSystem.layer, NodePath.layer)));

  const keptLaunch = (
    stateRoot: string,
    service: ReturnType<typeof recordingHttpClient>,
    retiring: () => void,
    source = fixedAccountSource({ account: SIGNED_IN }),
  ) =>
    Layer.build(
      hostStandingBesideOpeningLayer.pipe(
        Layer.provideMerge(hostAssemblyLayer([])),
        Layer.provide(
          Layer.mergeAll(
            machineOver(stateRoot, { service: service.layer }),
            source,
            retiringBackend(stateRoot, retiring),
            Layer.succeed(FirstDrawn, Effect.void),
          ),
        ),
      ),
    );

  it.effect("tidies the kept store at a relaunch only once the kept task list stood", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");

      yield* Effect.scoped(
        Effect.gen(function* () {
          const listed = yield* Deferred.make<void>();
          const retired = yield* Deferred.make<void>();

          const built = yield* keptLaunch(
            stateRoot,
            listedService(() => true),
            () => {
              Deferred.doneUnsafe(retired, Effect.void);
            },
          );

          Context.get(built, HostAssemblyTag).gateway.on(
            GATEWAY_EVENT.TASKS_CHANGED,
            ({ payload }) => {
              if (JSON.stringify(payload).includes(ACME_TASK.id)) {
                Deferred.doneUnsafe(listed, Effect.void);
              }
            },
          );
          const opening = Context.get(built, HostOpeningTag);
          yield* opening.begin;
          yield* opening.opened;
          yield* Deferred.await(listed);
          yield* Deferred.await(retired);
        }),
      );

      const stood: boolean[] = [];

      yield* Effect.scoped(
        Effect.gen(function* () {
          let listStood = false;
          const retired = yield* Deferred.make<void>();

          const built = yield* keptLaunch(
            stateRoot,
            listedService(() => false),
            () => {
              stood.push(listStood);
              Deferred.doneUnsafe(retired, Effect.void);
            },
          );

          Context.get(built, HostAssemblyTag).gateway.on(
            GATEWAY_EVENT.TASKS_CHANGED,
            ({ payload }) => {
              listStood ||= Schema.is(READY_LIST)(payload);
            },
          );
          const opening = Context.get(built, HostOpeningTag);
          yield* opening.begin;
          yield* opening.opened;
          yield* Deferred.await(retired);
        }),
      );

      assert.deepEqual(stood, [true]);
    }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  const keepsTask = (stateRoot: string, accountId: string, text: string = ACME_TASK.id) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = path.join(stateRoot, "accounts", accountId);

      if (!(yield* fileSystem.exists(folder))) return undefined;
      const files = yield* fileSystem.readDirectory(folder);

      const texts = yield* Effect.forEach(files, (file) =>
        Effect.map(fileSystem.readFile(path.join(folder, file)), (bytes) =>
          Buffer.from(bytes).toString("latin1"),
        ),
      );

      return texts.some((kept) => kept.includes(text));
    });

  it.effect("another account signed in on the same host gets none of the first's kept rows", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
      let another = false;
      const answering = { now: true };
      const told: string[] = [];
      let retired = 0;
      let gate: AccountSourceHost | undefined;

      yield* Effect.scoped(
        Effect.gen(function* () {
          const built = yield* keptLaunch(
            stateRoot,
            listedService(() => answering.now),
            () => {
              retired += 1;
            },
            fixedAccountSource({
              account: {
                ...SIGNED_IN,
                get id() {
                  return another ? "user-sam" : SIGNED_IN.id;
                },
                get email() {
                  return another ? "sam@example.com" : SIGNED_IN.email;
                },
              },
              opened: (opened) => {
                gate = opened;
              },
            }),
          );

          Context.get(built, HostAssemblyTag).gateway.on(
            GATEWAY_EVENT.TASKS_CHANGED,
            ({ payload }) => void told.push(JSON.stringify(payload)),
          );

          const opening = Context.get(built, HostOpeningTag);
          yield* opening.begin;
          yield* opening.opened;
          yield* settled(
            () => retired === 1 && told.some((payload) => payload.includes(ACME_TASK.id)),
          );
          assert.equal(yield* keepsTask(stateRoot, SIGNED_IN.id), true);

          assert.ok(gate);
          yield* gate.stopCapabilities;
          answering.now = false;
          another = true;
          told.length = 0;
          yield* gate.startCapabilities;
          yield* settled(() => retired === 2);

          assert.deepEqual(
            {
              first: yield* keepsTask(stateRoot, SIGNED_IN.id),
              second: yield* keepsTask(stateRoot, "user-sam"),
              drawn: told.some((payload) => payload.includes(ACME_TASK.id)),
            },
            { first: undefined, second: false, drawn: false },
          );
        }),
      );
    }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );

  interface SentCount {
    readonly authorization: string | null;
    readonly body: string;
  }

  const promptAccountService =
    (revoked: string[], counted: SentCount[] = []): typeof globalThis.fetch =>
    async (input, init) => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);

      if (pathname.endsWith("/oauth2/token"))
        return Response.json({ access_token: "access-sam", refresh_token: "refresh-sam" });

      if (pathname.endsWith("/oauth2/userinfo"))
        return request.headers.get("authorization") === "Bearer access-sam"
          ? Response.json({ sub: "user-sam", email: "sam@example.com" })
          : Response.json({ sub: SIGNED_IN.id, email: SIGNED_IN.email });

      if (pathname.endsWith("/oauth2/revoke")) revoked.push(await request.text());

      if (pathname === HOSTED_SERVICE_PATH.EVENTS)
        counted.push({
          authorization: request.headers.get("authorization"),
          body: await request.text(),
        });

      return new Response(null, { status: 200 });
    };

  const openedAt = (built: Context.Context<HostAssemblyTag | HostOpeningTag>) =>
    Effect.gen(function* () {
      const { acts, gateway, drain } = Context.get(built, HostAssemblyTag);
      const told: string[] = [];
      const statuses: string[] = [];
      gateway.on(
        GATEWAY_EVENT.TASKS_CHANGED,
        ({ payload }) => void told.push(JSON.stringify(payload)),
      );
      gateway.on(
        GATEWAY_EVENT.ACCOUNT_CHANGED,
        ({ payload }) => void statuses.push(JSON.stringify(payload)),
      );
      const opening = Context.get(built, HostOpeningTag);
      yield* opening.begin;
      yield* opening.opened;

      return {
        acts,
        drain,
        told,
        statuses,
        holdsTask: () => told.at(-1)?.includes(ACME_TASK.id) === true,
        signedOut: () => statuses.some((each) => each.includes(ACCOUNT_STATUS.SIGNED_OUT)),
      };
    });

  const waitingAtPrompt = (
    stateRoot: string,
    retiring: () => void,
    { decryptRenewed = CIPHER.decrypt }: { readonly decryptRenewed?: SecretCipher["decrypt"] } = {},
  ) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const { id, email, provider } = SIGNED_IN;
      yield* fileSystem.writeFileString(
        `${stateRoot}/settings.json`,
        JSON.stringify({
          version: 2,
          usageData: true,
          account: { id, email, provider, tokenCipher: Buffer.from(TOKENS).toString("base64") },
        }),
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          let kept = false;

          const first = yield* openedAt(
            yield* keptLaunch(
              stateRoot,
              listedService(() => true),
              () => {
                kept = true;
              },
              fixedAccountSource({ account: SIGNED_IN, tokenCipher: CIPHER }),
            ),
          );

          yield* settled(() => kept && first.holdsTask());
        }),
      );
      assert.equal(yield* keepsTask(stateRoot, id), true);

      const prompt = yield* Deferred.make<string, EncryptedStorageUnavailable>();

      const service = listedService(() => false);

      const cipher = Layer.succeed(SecretCipherTag, {
        ...CIPHER,
        decrypt: (sealed) =>
          Effect.flatMap(CIPHER.decrypt(sealed), (plain) =>
            plain === TOKENS ? Deferred.await(prompt) : decryptRenewed(sealed),
          ),
      });

      const consent = Layer.succeed(SignInConsent, {
        open: (options) => ({
          signInEffect: () =>
            options.exchange({
              code: "code",
              state: "state",
              redirectUri: "http://127.0.0.1:1/callback",
              codeVerifier: "verifier",
            }),
          cancel: () => undefined,
          reopen: () => undefined,
        }),
      });

      const host = yield* openedAt(
        yield* keptLaunch(
          stateRoot,
          service,
          retiring,
          oauthAccountSourceLayer.pipe(Layer.provide(Layer.merge(cipher, consent))),
        ),
      );

      yield* settled(host.holdsTask);
      assert.equal(host.holdsTask(), true);
      yield* Effect.forkScoped(host.acts.TASKS_RENAME({ taskId: ACME_TASK.id, name: "Later" }));

      yield* Effect.forkScoped(
        host.acts.AGENTS_MESSAGE({
          agentId: ACME_AGENT.id,
          text: "Deploy to staging",
          clientKey: "a3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
        }),
      );
      yield* settled(() => host.told.some((each) => each.includes("Later")));

      const written = () =>
        service.requests.filter(
          (request) =>
            request.body !== undefined &&
            [ACME_TASK.id, ACME_AGENT.id].some((acme) => request.pathname.includes(acme)),
        );

      assert.equal(written().length, 0);

      const sentAs = (token: string) =>
        service.requests.some(
          (request) => request.headers.get("authorization") === `Bearer ${token}`,
        );

      return { ...host, prompt, written, sentAs };
    });

  it.effect("sends what was written while the Keychain prompt waited once it is allowed", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
      const host = yield* waitingAtPrompt(stateRoot, () => undefined);
      yield* Deferred.succeed(host.prompt, TOKENS);
      yield* settled(() => host.written().length === 2);

      assert.deepEqual(
        host.written().map((request) => request.headers.get("authorization")),
        ["Bearer access", "Bearer access"],
      );
      assert.equal(host.holdsTask(), true);
      assert.equal(host.signedOut(), false);
    }).pipe(
      Effect.provideService(FetchHttpClient.Fetch, promptAccountService([])),
      Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
    ),
  );

  it.effect("sends an ordinary sign-out's count before the account goes", () => {
    const counted: SentCount[] = [];

    return Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
      const host = yield* waitingAtPrompt(stateRoot, () => undefined);
      yield* Deferred.succeed(host.prompt, TOKENS);
      yield* settled(() => host.written().length === 2);
      yield* host.acts.ACCOUNT_SIGN_OUT(undefined);

      assert.deepEqual(
        counted.flatMap(({ authorization, body }) =>
          body.includes(PRODUCT_ACCOUNT_ACTION.SIGN_OUT) ? [authorization] : [],
        ),
        ["Bearer access"],
      );
    }).pipe(
      Effect.provideService(FetchHttpClient.Fetch, promptAccountService([], counted)),
      Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
    );
  });

  it.effect("quits without waiting for the Keychain prompt", () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
      const host = yield* waitingAtPrompt(stateRoot, () => undefined);
      const quitting = yield* Effect.forkScoped(host.drain());
      yield* settled(() => quitting.pollUnsafe() !== undefined);
      assert.equal(quitting.pollUnsafe() !== undefined, true);
      assert.equal((yield* Fiber.join(quitting)).settled, true);
    }).pipe(
      Effect.provideService(FetchHttpClient.Fetch, promptAccountService([])),
      Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
    ),
  );

  it.effect("a token read that fails after one opened leaves the store open to queued writes", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
        let failedReads = 0;

        const host = yield* waitingAtPrompt(stateRoot, () => undefined, {
          decryptRenewed: () =>
            Effect.suspend(() => {
              failedReads += 1;

              return Effect.fail(new EncryptedStorageUnavailable());
            }),
        });

        yield* Deferred.succeed(host.prompt, TOKENS);
        yield* settled(() => host.written().length === 2);
        assert.equal(host.written().length, 2);

        const fileSystem = yield* FileSystem.FileSystem;
        const settingsFile = `${stateRoot}/settings.json`;
        const sealed = (tokens: string) => Buffer.from(tokens).toString("base64");
        const settings = yield* fileSystem.readFileString(settingsFile);
        const savedElsewhere = settings.replace(sealed(TOKENS), sealed("saved elsewhere"));
        assert.notEqual(savedElsewhere, settings);
        yield* fileSystem.writeFileString(settingsFile, savedElsewhere);
        yield* host.acts.SETTING_UPDATE({ field: "theme", value: "dark" });
        yield* host.acts.AGENTS_WORKSPACE_TOOLS_FOLLOW.hold({ agentId: ACME_AGENT.id });
        yield* settled(() => failedReads > 0);
        assert.equal(failedReads > 0, true);

        yield* Effect.forkScoped(
          host.acts.AGENTS_MESSAGE({
            agentId: ACME_AGENT.id,
            text: "Then to production",
            clientKey: "b4a2d3e5-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
          }),
        );

        const later = keepsTask(stateRoot, SIGNED_IN.id, "Then to production");
        yield* Effect.repeat(later, { until: (kept) => kept === true, times: 200 });
        assert.equal(yield* later, true);
        assert.equal(host.holdsTask(), true);
        assert.equal(host.signedOut(), false);
      }),
    ).pipe(
      Effect.provideService(FetchHttpClient.Fetch, promptAccountService([])),
      Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
    ),
  );

  it.effect(
    "keeps the second person signed in when the first's prompt is allowed afterwards",
    () => {
      const revoked: string[] = [];
      const counted: SentCount[] = [];

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
        const fileSystem = yield* FileSystem.FileSystem;
        const { id, provider } = SIGNED_IN;
        const host = yield* waitingAtPrompt(stateRoot, () => undefined);
        const signingOut = yield* Effect.forkScoped(host.acts.ACCOUNT_SIGN_OUT(undefined));
        yield* settled(host.signedOut);
        const kept = fileSystem.exists(`${stateRoot}/accounts/${id}`);
        yield* Effect.repeat(kept, { until: (exists) => !exists, times: 1_000 });
        yield* settled(() => !host.holdsTask());
        assert.equal(host.holdsTask(), false);
        host.told.length = 0;
        host.statuses.length = 0;

        const signedIn = yield* host.acts.ACCOUNT_BEGIN_SIGN_IN({ provider });
        assert.equal(JSON.stringify(signedIn).includes("sam@example.com"), true);
        assert.equal(revoked.length, 0);

        yield* Deferred.succeed(host.prompt, TOKENS);
        yield* Fiber.join(signingOut);

        assert.equal(revoked.length, 1);
        assert.equal(revoked[0]?.includes("refresh-sam"), false);
        assert.equal(host.statuses.at(-1)?.includes("sam@example.com"), true);
        yield* host.drain();
        assert.equal(counted.length > 0, true);

        assert.deepEqual(
          counted.filter(
            ({ body }) =>
              body.includes(PRODUCT_ACCOUNT_ACTION.SIGN_OUT) ||
              body.includes(PRODUCT_EVENT.APP_LAUNCH),
          ),
          [],
        );
        const stored = yield* fileSystem.readFileString(`${stateRoot}/settings.json`);
        assert.equal(stored.includes("sam@example.com"), true);

        assert.deepEqual(
          {
            first: yield* keepsTask(stateRoot, id),
            drawn: host.told.some((each) => each.includes(ACME_TASK.id)),
            sent: host.written().length,
          },
          { first: undefined, drawn: false, sent: 0 },
        );
      }).pipe(
        Effect.provideService(FetchHttpClient.Fetch, promptAccountService(revoked, counted)),
        Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
      );
    },
  );

  const PROMPT_ANSWER = { DENY: "a Deny", SIGN_OUT: "a sign-out" } as const;

  it.effect.each([[PROMPT_ANSWER.DENY], [PROMPT_ANSWER.SIGN_OUT]] as const)(
    "%s while the Keychain prompt waits closes the first person's rows before another signs in",
    ([answer]) => {
      const revoked: string[] = [];

      return Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");
        const fileSystem = yield* FileSystem.FileSystem;
        const { id, email, provider } = SIGNED_IN;
        let opened = 0;

        const host = yield* waitingAtPrompt(stateRoot, () => {
          opened += 1;
        });

        if (answer === PROMPT_ANSWER.DENY) {
          yield* Deferred.fail(host.prompt, new EncryptedStorageUnavailable());
          yield* settled(host.signedOut);
          assert.equal(yield* keepsTask(stateRoot, id), true);
        } else {
          const signingOut = yield* Effect.forkScoped(host.acts.ACCOUNT_SIGN_OUT(undefined));
          const kept = fileSystem.exists(`${stateRoot}/accounts/${id}`);
          yield* Effect.repeat(kept, { until: (exists) => !exists, times: 1_000 });
          yield* settled(() => !host.holdsTask());
          assert.equal(host.holdsTask(), false);

          const stored = fileSystem.readFileString(`${stateRoot}/settings.json`);
          yield* Effect.repeat(stored, { until: (text) => !text.includes(email), times: 1_000 });
          assert.equal((yield* stored).includes(email), false);
          assert.equal(yield* keepsTask(stateRoot, id), undefined);
          assert.equal(revoked.length, 0);
          yield* Deferred.succeed(host.prompt, TOKENS);
          yield* Fiber.join(signingOut);
          assert.equal(revoked.length, 1);
        }

        yield* settled(() => !host.holdsTask());
        assert.equal(host.holdsTask(), false);
        host.told.length = 0;
        const keptBefore = yield* keepsTask(stateRoot, id);
        const openedBefore = opened;
        yield* host.acts.ACCOUNT_BEGIN_SIGN_IN({ provider });
        yield* settled(() => opened > openedBefore && host.sentAs("access-sam"));
        assert.equal(host.sentAs("access-sam"), true);

        assert.deepEqual(
          {
            opened: opened - openedBefore,
            first: yield* keepsTask(stateRoot, id),
            second: yield* keepsTask(stateRoot, "user-sam"),
            drawn: host.told.some((each) => each.includes(ACME_TASK.id)),
            sent: host.written().length,
          },
          { opened: 1, first: keptBefore, second: false, drawn: false, sent: 0 },
        );

        if (answer === PROMPT_ANSWER.DENY) {
          const backend = yield* sqliteBackend(stateRoot).pipe(
            Effect.provide(nodeSqliteDriverLayer),
          );

          assert.equal(yield* queuedWritesKept(backend, id), 2);
        }
      }).pipe(
        Effect.provideService(FetchHttpClient.Fetch, promptAccountService(revoked)),
        Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
      );
    },
  );

  it.effect.each([
    ["on a host with a store", true],
    ["on a host with no store", false],
  ] as const)(
    "draws a Manager the service no longer finds with no pinned threads, %s",
    ([, stored]) =>
      Effect.gen(function* () {
        const stateRoot = yield* temporaryDirectoryScoped("host-local-database-");

        const manager = {
          kind: POOL_KIND.MESSAGE,
          index: POOL_INDEX.PINNED,
          value: "manager-gone",
        };

        const service = recordingHttpClient((request) => {
          if (request.pathname === HOSTED_SERVICE_PATH.LIVE_WORKSPACES) {
            return polled(WORKSPACES.queries);
          }

          if (request.pathname === HOSTED_SERVICE_PATH.LIVE_MESSAGES) {
            return Response.json({ error: HOSTED_API_ERROR.NOT_FOUND }, { status: 404 });
          }

          return new Response(null, { status: 503 });
        });

        const drawn = yield* Effect.scoped(
          Effect.gen(function* () {
            const host = yield* tabOver(
              stored ? tabBackend(stateRoot) : Layer.empty,
              stateRoot,
              hostStandingLayer,
              service,
            );

            const pinsOf = () => heldPins(host.told, manager.value);

            yield* host.acts.POOL_ROWS_FOLLOW.hold(manager);
            yield* settled(() => pinsOf().length > 0);

            return pinsOf();
          }),
        );

        assert.deepEqual(drawn, [{ rows: [] }]);
      }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
  );
});

it.effect("a browser that cannot open fails a sign-in and leaves an integration not opened", () =>
  Effect.gen(function* () {
    const stateRoot = yield* temporaryDirectoryScoped("host-open-external-");
    const consentUrl = "https://linear.example.com/consent";
    const asked: (string | undefined)[][] = [];
    let source: AccountSourceHost | undefined;

    const service = recordingHttpClient((request) =>
      request.pathname.endsWith(`/${INTEGRATION_PROVIDER.LINEAR}/connect`)
        ? Response.json({ url: consentUrl })
        : new Response(null, { status: 503 }),
    );

    const built = yield* Layer.build(
      hostStandingLayer.pipe(
        Layer.provideMerge(hostAssemblyLayer([])),
        Layer.provide(
          Layer.mergeAll(
            machineOver(stateRoot, {
              service: service.layer,
              openExternal: async (url, landing, press) => {
                asked.push([url, landing, press]);
                throw new Error("no browser");
              },
            }),
            fixedAccountSource({
              account: {
                status: ACCOUNT_STATUS.SIGNED_IN,
                id: "user-dana",
                email: "dana@example.com",
                provider: ACCOUNT_PROVIDER.GITHUB,
              },
              credential: fixedBearer("token-fixture"),
              opened: (opened) => {
                source = opened;
              },
            }),
            nodeSqliteDriverLayer,
          ),
        ),
      ),
    );

    const { acts } = Context.get(built, HostAssemblyTag);

    const connected = acts
      .INTEGRATIONS_CONNECT({ provider: INTEGRATION_PROVIDER.LINEAR })
      .pipe(Effect.provideService(ActPress, "press-1"));

    expect(yield* connected).toEqual({ failure: INTEGRATION_CALL_FAILURE.NOT_OPENED });
    expect(asked).toEqual([
      [consentUrl, expect.stringMatching(`${INTEGRATION_LANDING.PATH}$`), "press-1"],
    ]);

    yield* Effect.promise(() =>
      expect(source?.openExternal("https://vespin.dev/sign-in")).rejects.toThrow("no browser"),
    );
  }).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer))),
);
