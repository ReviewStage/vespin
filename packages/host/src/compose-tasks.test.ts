import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { HOSTED_API_ERROR, HostedTaskClient } from "@repo/features";
import { AGENT_BRIEF, AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { DESCRIPTION_EDIT_REFUSAL } from "@repo/features/description-edit";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { WRITE_UNTAKEN } from "@repo/features/keyed-write";
import {
  LIVE_POLL_URL,
  LIVE_READ,
  type LiveRead,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { READ_MARK } from "@repo/features/read-mark";
import { revisionsOf } from "@repo/features/task-history-live";
import {
  PERSON_PAGE_TASKS,
  SETTLED_PAGE_SIZE,
  TASK_LIST_READ,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
} from "@repo/features/task-list-live";
import {
  DESCRIPTION_ACTOR,
  DESCRIPTION_HISTORY_BOUNDS,
  TASK_CREATE_RELATION_KIND,
  TASK_PRIORITY,
  TASK_STATUS,
} from "@repo/features/task-wire";
import {
  COMMENT_SUBJECT,
  HOST_LIVE,
  TASK_CALL_FAILURE,
  TASKS_READ,
} from "@repo/features/tasks-view";
import { GATEWAY_METHOD } from "@repo/gateway";
import {
  ForegroundClock,
  foregroundClockOver,
  type StoppingForegroundClock,
} from "@repo/runtime/effect";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type EntityPool, entityPool } from "@repo/sync";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Predicate,
  Schema,
  Scope,
} from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { type AppDescriptionComments, type AppState, AT_HEAD, NO_REPOSITORY } from "./app-state.js";
import { CommentSubjectKey, descriptionCommentReads } from "./description-comment-reads.js";
import type { DraftStore } from "./description-drafts.js";
import { DESCRIPTION_DRAFT } from "./description-drafts.js";
import { DEVICE_KEPT_KINDS, DEVICE_STORED } from "./device-stored.js";
import type { HeldKeptStore } from "./held-kept.js";
import { KEPT_LIST } from "./kept-lists.js";
import {
  DESKTOP_COLLECTIONS_BUDGET_BYTES,
  keptCollectionsOver,
  keptSqliteStore,
  type SqlitePrimitives,
} from "./kept-sqlite.js";
import { localCopy } from "./local-copy.js";
import {
  type LocalDatabaseConnection,
  LocalDatabaseDriver,
  type LocalDatabaseValue,
} from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer, nodeSqlitePrimitives } from "./node/index.js";
import { PLAN } from "./task-list-collections.js";
import { memoryKept } from "./testing/memory-kept.js";
import { polledLive } from "./testing/polled-live.js";
import { agentListRow } from "./testing/task-list-rows.js";
import {
  ACME,
  answered,
  BILLING,
  EDITED_AT,
  type FakeService,
  fakeService,
  followSettled,
  type HistoryRefusal,
  INVITES,
  INVITES_TEXT,
  NOT_FOUND_LIVE,
  PERSONAL,
  type RecordPart,
  rowOfTask,
  subject,
  task,
} from "./testing/tasks-subject.js";

const LOCAL_PLATFORM = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

const SYNCED_PLATFORM = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  Layer.effect(
    LocalDatabaseDriver,
    Effect.gen(function* () {
      const driver = yield* LocalDatabaseDriver;
      const { collections } = driver;
      assert.ok(collections);

      return { ...driver, collections: { ...collections, kept: DEVICE_KEPT_KINDS } };
    }),
  ).pipe(Layer.provide(nodeSqliteDriverLayer)),
);

const ROW_READ = /^SELECT key, value, metadata, row_version FROM "[^"]+"/;

interface RestoreGate {
  readonly arrive: () => void;
  readonly released: Promise<void>;
  readonly key: string;
}

let restoreGate: RestoreGate | undefined;

const heldRestores = (primitives: SqlitePrimitives): SqlitePrimitives => ({
  ...primitives,
  all: async (sql, params) => {
    const gate = restoreGate;

    const restoring =
      gate !== undefined &&
      ROW_READ.test(sql.trim()) &&
      params.some((param) => String(param).includes(gate.key));

    if (gate !== undefined && restoring) {
      gate.arrive();
      await gate.released;
    }

    return primitives.all(sql, params);
  },
});

const RESTORES_HELD_PLATFORM = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  Layer.effect(
    LocalDatabaseDriver,
    Effect.map(LocalDatabaseDriver, (driver) => ({
      ...driver,
      collections: {
        open: async (file) =>
          keptCollectionsOver(
            await keptSqliteStore(heldRestores(nodeSqlitePrimitives(file)), {
              budgetBytes: DESKTOP_COLLECTIONS_BUDGET_BYTES,
            }),
          ),
        kept: DEVICE_KEPT_KINDS,
      },
    })),
  ).pipe(Layer.provide(nodeSqliteDriverLayer)),
);

interface ArchivedGate {
  reads?: Promise<void> | undefined;
}

const EXPORT = "5d2e8b17-9f43-4c6a-8e01-2b7c9d4f6a38";

const ARCHIVED_ID = "4a7e0c3d-2b1f-4e5a-9c8d-";

const KEYED_READ = Schema.fromJsonString(
  Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
);

const archivedAlone = (parameter: LocalDatabaseValue): boolean => {
  const keyed = Schema.decodeUnknownOption(KEYED_READ)(parameter);

  return (
    Option.isSome(keyed) &&
    keyed.value.length > 0 &&
    keyed.value.every(([, key]) => key.startsWith(ARCHIVED_ID))
  );
};

const archivedHeld = (
  connection: LocalDatabaseConnection,
  gate: ArchivedGate,
): LocalDatabaseConnection => ({
  ...connection,
  allAsync: async (sql, parameters) => {
    const held = gate.reads;

    if (held !== undefined && parameters.some(archivedAlone)) await held;

    return connection.prepare(sql).all(...parameters);
  },
});

const archivedHeldPlatform = (gate: ArchivedGate) =>
  Layer.mergeAll(
    NodeFileSystem.layer,
    NodePath.layer,
    Layer.effect(
      LocalDatabaseDriver,
      Effect.gen(function* () {
        const driver = yield* LocalDatabaseDriver;

        return { ...driver, open: (file: string) => archivedHeld(driver.open(file), gate) };
      }),
    ).pipe(Layer.provide(nodeSqliteDriverLayer)),
  );

const PLATFORMS = [
  ["on the local store", LOCAL_PLATFORM],
  ["with the tasks family synced", SYNCED_PLATFORM],
] as const;

const launchedOver = (directory: string, ...keys: readonly [string, ...string[]]) =>
  Effect.gen(function* () {
    const copy = yield* localCopy(yield* sqliteBackend(directory));
    let minted = 0;

    const pool = yield* entityPool({
      mintKey: () => keys[Math.min(minted++, keys.length - 1)] ?? keys[0],
      replayRefused: Effect.void,
      store: copy.store,
    });

    const waiting = (yield* copy.open("user-dana")) ?? [];

    return { pool, waiting, held: copy.held, drafts: copy.drafts };
  });

function toldLast<Read extends LiveRead & keyof AppState>(
  launch: { readonly pushed: readonly (readonly [unknown, unknown])[] },
  read: Read,
) {
  const told = launch.pushed.findLast(([kind]) => kind === read)?.[1];

  // SAFETY: the host tells a held read whole under its read's name (`liveTold`).
  return told as AppState[Read] | undefined;
}

it.effect.each(PLATFORMS)(
  "a rename the service did not answer stays drawn through a relaunch on the same disk, and is sent once more under its key, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-queue-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      service.renameUntaken = WRITE_UNTAKEN.UNANSWERED;
      const launched = launchedOver(directory, "rename-key");

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);
      const first = yield* Scope.provide(quit)(subject(service, { pool: before.pool }));
      yield* first.call("TASKS_REFRESH", undefined);
      yield* first.listed();

      const answered = yield* first.call("TASKS_RENAME", {
        taskId: INVITES,
        name: "Invitations",
      });

      yield* Scope.close(quit, Exit.void);

      const { pool, waiting } = yield* launched;
      const relaunched = yield* subject(service, { pool });
      yield* pool.requeue(waiting, relaunched.tasks.queueable);
      service.renameUntaken = undefined;
      yield* relaunched.call("TASKS_REFRESH", undefined);
      yield* relaunched.listed();
      yield* relaunched.settled;

      assert.deepEqual(answered, true);
      assert.deepEqual(
        relaunched.last()?.tasks.map((each) => each.name),
        ["Invitations"],
      );
      assert.deepEqual(service.renameKeys, ["rename-key", "rename-key"]);
      assert.deepEqual(pool.queued(), []);
    }).pipe(Effect.provide(platform)),
);

function onForegroundClock<A, E, R>(
  use: (front: StoppingForegroundClock) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  return Effect.flatMap(Clock.Clock, (clock) => {
    const front = foregroundClockOver(() => clock.currentTimeMillisUnsafe(), true);

    return Effect.provideService(use(front), ForegroundClock, front);
  });
}

it.effect(
  "reads that fail while the app is away, or for a moment as it opens, never say catching up",
  () =>
    onForegroundClock((front) =>
      Effect.gen(function* () {
        const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
        const tasks = yield* subject(service);
        yield* tasks.call("TASKS_REFRESH", undefined);
        yield* tasks.listed();

        const { listLive } = service;
        let failed = 0;

        service.listLive = () =>
          Effect.sync(() => {
            failed += 1;

            return { failure: TASK_CALL_FAILURE.UNANSWERED };
          });
        front.away();
        service.live.list.refuse({ failure: TASK_CALL_FAILURE.UNANSWERED });
        yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 30 });
        front.back();
        const away = failed;
        yield* Effect.repeat(TestClock.adjust("1 second"), { times: 6 });
        assert.ok(away > 2 && failed > away, "reads failed both away and in front");

        service.listLive = listLive;
        service.live.list.refuse(undefined);
        yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 3 });
        assert.ok(tasks.told.every((view) => view.live !== HOST_LIVE.CATCHING_UP));
      }),
    ),
);

it.effect(
  "the list is said whole only once its last page has landed, and no longer once a read fails",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      const lastPage = yield* Deferred.make<void>();

      const answer = (agents: readonly unknown[], page?: string) => {
        const part = (rows: readonly unknown[]): SealedLiveQueryWire => ({
          capability: LIVE_POLL_URL,
          queryFingerprint: LIVE_POLL_URL,
          expiresAt: 0,
          rows,
          sync: { next: "10", ...(page === undefined ? undefined : { page }) },
        });

        return { url: LIVE_POLL_URL, queries: { tasks: part([]), agents: part(agents) } };
      };

      service.listLive = (_userId, sync, _hold, page) => {
        if (page === "10/1") return Effect.as(Deferred.await(lastPage), answer([]));

        return sync === "10" ? Effect.never : Effect.succeed(answer([], "10/1"));
      };

      const tasks = yield* subject(service);
      yield* tasks.call("TASKS_REFRESH", undefined);
      yield* TestClock.adjust("1 second");
      yield* tasks.settled;
      assert.equal(tasks.last()?.listAnswered, true);
      assert.equal(tasks.last()?.listWhole, undefined);

      yield* Deferred.succeed(lastPage, undefined);
      yield* TestClock.adjust("1 second");
      yield* tasks.settled;
      assert.equal(tasks.last()?.listWhole, true);

      service.listLive = () => Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED });
      yield* tasks.call(GATEWAY_METHOD.TASKS_REGAINED);
      yield* TestClock.adjust("1 second");
      yield* tasks.settled;
      assert.equal(tasks.last()?.listStatus, TASKS_READ.FAILED);
      assert.equal(tasks.last()?.listWhole, undefined, "a failed read leaves nothing said whole");
    }),
);

it.effect("the list catches up again after a reconnect whose token could not be renewed", () =>
  onForegroundClock(() =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const { listLive } = service;
      const tasks = yield* subject(service);
      yield* tasks.call("TASKS_REFRESH", undefined);
      yield* tasks.listed();
      assert.equal(tasks.last()?.live, HOST_LIVE.LIVE);

      service.live.list.refuse({ failure: TASK_CALL_FAILURE.UNANSWERED });
      yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 6 });
      assert.equal(tasks.last()?.live, HOST_LIVE.CATCHING_UP);

      const unrenewed = recordingHttpClient(() =>
        jsonResponse({ error: HOSTED_API_ERROR.INVALID_TOKEN }, HTTP_STATUS.UNAUTHORIZED),
      );

      const client = new HostedTaskClient({
        serviceBaseUrl: "https://app.test",
        credential: { authorization: () => Effect.succeed("Bearer lapsed") },
      });

      service.listLive = (userId, sync) =>
        Effect.provide(
          client.liveRead(TASK_LIST_READ, { userId: userId ?? "", sync: sync ?? "" }),
          unrenewed.layer,
        );
      service.live.list.refuse(undefined);
      yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 6 });
      assert.ok(unrenewed.requests.length > 1, "the refused read is asked again");

      service.listLive = listLive;
      yield* Effect.repeat(TestClock.adjust("10 seconds"), { times: 6 });
      yield* tasks.settled;
      assert.equal(tasks.last()?.live, HOST_LIVE.LIVE);
    }),
  ),
);

it.effect.each(PLATFORMS)(
  "at a relaunch the kept tasks draw before their agents, the list is said drawn only once its agents are, and a change made elsewhere reaches it by its follow, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-kept-agents-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const agent = agentListRow(INVITES, 20);
      const launched = launchedOver(directory, "agents-key");

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);
      const first = yield* Scope.provide(quit)(subject(service, { pool: before.pool }));
      yield* first.call("TASKS_REFRESH", undefined);
      yield* first.listed([agent]);
      yield* Scope.close(quit, Exit.void);
      const resumedFrom: (string | undefined)[] = [];
      const { listLive } = service;

      service.listLive = (userId, sync) => {
        resumedFrom.push(sync);

        return listLive(userId, sync);
      };

      const { pool } = yield* launched;
      const relaunched = yield* subject(service, { pool });
      yield* relaunched.settled;

      const said = relaunched.told.filter((view) => view.listed === true);
      assert.ok(said.length > 0, "the kept list is said drawn");
      assert.deepEqual(
        said[0]?.tasks.map((each) => each.name),
        ["Teammate invitations"],
      );

      for (const view of said) {
        assert.deepEqual(
          view.taskAgents?.map((each) => each.id),
          [agent.id],
          "a list said drawn carries its kept agent",
        );
      }

      yield* relaunched.open;
      const [invites] = service.tasks;
      assert.ok(invites);
      service.tasks = [
        { ...invites, name: "Invitations, resent", status: TASK_STATUS.IN_PROGRESS },
      ];
      yield* relaunched.listed([agent]);

      assert.deepEqual(
        relaunched.told.at(-1)?.tasks.map(({ name, status }) => ({ name, status })),
        [{ name: "Invitations, resent", status: TASK_STATUS.IN_PROGRESS }],
        "a rename and a status made elsewhere reach the kept list",
      );
      assert.ok(resumedFrom.length > 0);
      assert.ok(
        resumedFrom.every((sync) => sync !== undefined && sync !== ""),
        "by the list's follow from the kept cursor, with no whole read",
      );
    }).pipe(Effect.provide(platform)),
);

it.effect(
  "at a relaunch from a sync id the service no longer knows, the list is answered whole and a kept task gone since is dropped",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-lost-sync-");
      const invites = task(INVITES, "Teammate invitations", "# Invites", 10);
      const launched = launchedOver(directory, "lost-sync-key");
      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);

      const first = yield* Scope.provide(quit)(
        subject(fakeService([invites, task(BILLING, "Billing export", "# Billing", 20)]), {
          pool: before.pool,
        }),
      );

      yield* first.call("TASKS_REFRESH", undefined);
      yield* first.listed();
      yield* Scope.close(quit, Exit.void);

      const service = fakeService([invites]);
      service.live.list.move();
      service.live.list.set({ tasks: [rowOfTask(invites)], agents: [], issues: [] });
      const asked: (string | undefined)[] = [];
      const { listLive } = service;

      service.listLive = (userId, sync) => {
        asked.push(sync);

        return listLive(userId, sync);
      };

      const { pool } = yield* launched;
      const relaunched = yield* subject(service, { pool });
      yield* relaunched.settled;
      assert.deepEqual(
        relaunched.told
          .find((view) => view.listed === true)
          ?.tasks.map((each) => each.name)
          .toSorted(),
        ["Billing export", "Teammate invitations"],
        "the kept list draws first",
      );

      yield* relaunched.open;
      yield* relaunched.settled;

      assert.deepEqual(
        relaunched.last()?.tasks.map((each) => each.name),
        ["Teammate invitations"],
      );
      assert.ok(
        asked.length > 0 && asked.every((sync) => sync !== undefined && sync !== ""),
        "by the follow from the kept sync id, with no whole read asked for",
      );
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "at a relaunch whose stored versions moved but still read the kept rows, the kept list draws first, and the whole read behind it fills in a new field and drops a task gone since",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-version-moved-");
      const invites = task(INVITES, "Teammate invitations", "# Invites", 10);
      const audit = task(EXPORT, "Audit log export", "# Export", 30);
      const agent = agentListRow(INVITES, 20);
      const goneAgent = { ...agentListRow(BILLING, 25), id: `${ARCHIVED_ID}000000000901` };
      const launched = launchedOver(directory, "version-moved-key");
      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);

      const first = yield* Scope.provide(quit)(
        subject(fakeService([invites, task(BILLING, "Billing export", "# Billing", 20), audit]), {
          pool: before.pool,
        }),
      );

      yield* first.call("TASKS_REFRESH", undefined);
      yield* first.listed([agent, goneAgent]);
      yield* Scope.close(quit, Exit.void);

      const file = join(directory, "accounts", "user-dana", "collections.sqlite");

      const keptRows = (name: string) => {
        const database = new DatabaseSync(file);

        const table = database
          .prepare(
            "SELECT table_name AS name FROM cache_generation JOIN collection_registry ON collection_id = physical_id WHERE logical_id = ? AND retired = 0",
          )
          .get(name)?.name;

        const rows = database.prepare(`SELECT value FROM "${table}"`).all();
        database.close();

        return rows.map(({ value }) => JSON.parse(String(value)));
      };

      const database = new DatabaseSync(file);

      for (const { name, readsFrom } of [DEVICE_STORED.PLAN, DEVICE_STORED.AGENT]) {
        const { changes } = database
          .prepare(
            "UPDATE collection_registry SET schema_version = ? WHERE collection_id IN (SELECT physical_id FROM cache_generation WHERE logical_id = ?)",
          )
          .run(readsFrom, name);

        assert.equal(Number(changes), 1);
      }

      database.close();

      const originRun = { runId: "run-1", automationId: "auto-1", name: "Alerts", firedAt: 5 };
      const service = fakeService([]);
      const lastPage = yield* Deferred.make<void>();
      const asked: (string | undefined)[] = [];

      const answer = (tasks: readonly unknown[], agents: readonly unknown[], page?: string) => {
        const part = (rows: readonly unknown[]): SealedLiveQueryWire => ({
          capability: LIVE_POLL_URL,
          queryFingerprint: LIVE_POLL_URL,
          expiresAt: 0,
          rows,
          sync: { next: "10", ...(page === undefined ? undefined : { page }) },
        });

        return { url: LIVE_POLL_URL, queries: { tasks: part(tasks), agents: part(agents) } };
      };

      service.listLive = (_userId, sync, _hold, page) => {
        if (page === "10/1") {
          return Effect.as(Deferred.await(lastPage), answer([rowOfTask(audit)], []));
        }

        if (sync === "10") return Effect.never;
        asked.push(sync);

        return Effect.succeed(
          answer([{ ...rowOfTask(invites), originRun }], [{ ...agent, originRun }], "10/1"),
        );
      };

      const { pool } = yield* launched;
      const relaunched = yield* subject(service, { pool });
      yield* relaunched.settled;

      const names = () =>
        relaunched
          .last()
          ?.tasks.map((each) => each.name)
          .toSorted();

      const every = ["Audit log export", "Billing export", "Teammate invitations"];
      assert.equal(relaunched.last()?.listed, true);
      assert.equal(relaunched.last()?.listAnswered, undefined);
      assert.deepEqual(names(), every, "the kept list draws before the service answers");

      yield* relaunched.open;
      yield* TestClock.adjust("1 second");
      yield* relaunched.settled;
      assert.deepEqual(asked, [""], "the list is read whole, once");
      assert.deepEqual(names(), every, "the first page takes no kept task off the list");

      yield* Deferred.succeed(lastPage, undefined);
      yield* TestClock.adjust("1 second");
      yield* relaunched.settled;
      assert.deepEqual(names(), ["Audit log export", "Teammate invitations"]);
      assert.deepEqual(
        relaunched.last()?.taskAgents?.map((each) => [each.id, each.originRun]),
        [[agent.id, originRun]],
      );

      assert.deepEqual(
        keptRows(DEVICE_STORED.PLAN.name)
          .map((row) => [row.name, row.originRun])
          .toSorted(),
        [
          ["Audit log export", undefined],
          ["Teammate invitations", originRun],
        ],
      );
      assert.deepEqual(
        keptRows(DEVICE_STORED.AGENT.name).map((row) => [row.id, row.originRun]),
        [[agent.id, originRun]],
      );
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "at a relaunch over a large kept store, the kept list is said drawn with its unarchived agent before the archived agents behind it are read",
  () => {
    const gate: ArchivedGate = {};

    return Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-kept-archived-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const working = agentListRow(INVITES, 20);

      const archived = Array.from({ length: 300 }, (_, at) => ({
        ...agentListRow(INVITES, 30 + at),
        id: `${ARCHIVED_ID}${at.toString(16).padStart(12, "0")}`,
        brief: AGENT_BRIEF.BLANK,
        archivedAt: 1_000 + at,
      }));

      const launched = launchedOver(directory, "archived-key");
      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);
      const first = yield* Scope.provide(quit)(subject(service, { pool: before.pool }));
      yield* first.call("TASKS_REFRESH", undefined);
      yield* first.listed([working, ...archived]);
      yield* Scope.close(quit, Exit.void);

      const released = Promise.withResolvers<void>();
      gate.reads = released.promise;

      const { pool } = yield* launched;

      const relaunched = yield* subject(service, { pool });
      yield* relaunched.settled;
      const said = relaunched.told.find((view) => view.listed === true);
      const saidAgents = said?.taskAgents?.map((each) => each.id) ?? [];
      gate.reads = undefined;
      released.resolve();

      assert.ok(
        saidAgents.includes(working.id),
        "the list is said drawn with its unarchived agent",
      );
      assert.ok(
        saidAgents.length < archived.length,
        "while the archived agents behind it are still unread",
      );
    }).pipe(Effect.provide(archivedHeldPlatform(gate)));
  },
);

it.effect(
  "at a relaunch over a kept list with a row that no longer reads, the list is read whole at once and kept whole again, so the next launch reads it clean",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-kept-corrupt-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const working = agentListRow(INVITES, 20);

      const archived = Array.from({ length: 300 }, (_, at) => ({
        ...agentListRow(INVITES, 30 + at),
        id: `${ARCHIVED_ID}${at.toString(16).padStart(12, "0")}`,
        brief: AGENT_BRIEF.BLANK,
        archivedAt: 1_000 + at,
      }));

      const corrupt = archived[250]?.id ?? "";
      const fresh = { ...agentListRow(INVITES, 400), id: `${ARCHIVED_ID}fresh0000000` };

      const launch = (steps: (pool: EntityPool) => Effect.Effect<void, never, Scope.Scope>) =>
        Effect.gen(function* () {
          const quit = yield* Scope.make();
          const { pool } = yield* Scope.provide(quit)(launchedOver(directory, "corrupt-key"));
          yield* Scope.provide(quit)(steps(pool));
          yield* Scope.close(quit, Exit.void);
        });

      yield* launch((pool) =>
        Effect.gen(function* () {
          const first = yield* subject(service, { pool });
          yield* first.call("TASKS_REFRESH", undefined);
          yield* first.listed([working, ...archived]);
        }),
      );

      const keptAgents = Effect.scoped(
        Effect.gen(function* () {
          const copy = yield* localCopy(yield* sqliteBackend(directory));
          yield* copy.open("user-dana");
          const { name, kind } = KEPT_LIST.TASK_LIST_AGENTS;

          return yield* copy.store.rows?.loaded({ read: name, kind, workspace: undefined }) ??
            Effect.undefined;
        }),
      );

      const firstCursor = (yield* keptAgents)?.cursor;
      const database = new DatabaseSync(join(directory, "accounts", "user-dana", "local.sqlite"));
      database.prepare("UPDATE row SET row = '{' WHERE key = ?").run(corrupt);
      database.close();

      const syncs: (string | undefined)[] = [];
      const { listLive } = service;

      service.listLive = (userId, sync) => {
        syncs.push(sync);

        return listLive(userId, sync);
      };

      yield* launch((pool) =>
        Effect.gen(function* () {
          const relaunched = yield* subject(service, { pool });
          yield* relaunched.settled;
          yield* relaunched.open;
          yield* relaunched.listed([working, ...archived, fresh]);
          yield* relaunched.settled;
        }),
      );

      const kept = yield* keptAgents;

      const keptIds = new Set(
        (kept?.rows ?? []).flatMap((row) =>
          Predicate.hasProperty(row, "id") && Predicate.isString(row.id) ? [row.id] : [],
        ),
      );

      assert.ok(
        syncs.some((sync) => sync === undefined || sync === ""),
        "the relaunch reads the list whole",
      );
      assert.ok(keptIds.has(corrupt), "the row that no longer read is kept whole again");
      assert.ok(keptIds.has(fresh.id), "a row the whole read brought is kept");
      assert.ok(firstCursor !== undefined, "the first launch keeps a cursor");
      assert.notDeepEqual(kept?.cursor, firstCursor, "the whole read keeps its own cursor");
      assert.ok(kept?.cursor !== undefined, "and keeps one");
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect("with nothing kept, a list the service answers empty is said drawn", () =>
  Effect.gen(function* () {
    const { call, listed, last } = yield* subject(fakeService([]));
    yield* call("TASKS_REFRESH", undefined);
    yield* listed();

    assert.deepEqual(last()?.taskAgents ?? [], []);
    assert.equal(last()?.listed, true);
  }),
);

it.effect.each(PLATFORMS)(
  "a read mark the service did not answer is let go at a relaunch, never sent late, and leaves nothing kept, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-queue-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      service.markUntaken = WRITE_UNTAKEN.UNANSWERED;
      const launched = launchedOver(directory, "read-key");

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);
      const first = yield* Scope.provide(quit)(subject(service, { pool: before.pool }));
      yield* first.call("TASKS_REFRESH", undefined);
      yield* first.listed();
      yield* first.call("TASKS_MARK_READ", { taskId: INVITES, readMark: READ_MARK.READ });
      yield* Scope.close(quit, Exit.void);

      const again = yield* Scope.make();
      const { pool, waiting } = yield* Scope.provide(again)(launched);
      const relaunched = yield* Scope.provide(again)(subject(service, { pool }));
      yield* pool.requeue(waiting, relaunched.tasks.queueable);
      service.markUntaken = undefined;
      yield* relaunched.call("TASKS_REFRESH", undefined);
      yield* relaunched.listed();
      yield* relaunched.settled;
      yield* Scope.close(again, Exit.void);

      const { waiting: kept } = yield* launched;

      assert.deepEqual(
        service.markKeys,
        ["read-key"],
        "a late mark would read through what landed since",
      );
      assert.deepEqual(kept, []);
    }).pipe(Effect.provide(platform)),
);

it.effect.each(PLATFORMS)(
  "a start the service did not answer stays drawn and open through a relaunch, and is sent once more under its key, opening nothing, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-queue-");
      const billing = task(BILLING, "Billing export", "# Billing", 20);
      const service = fakeService([billing]);
      service.createAnswer = {
        ok: false,
        failure: TASK_CALL_FAILURE.UNANSWERED,
        untaken: WRITE_UNTAKEN.UNANSWERED,
      };
      const launched = launchedOver(directory, "start-key");

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);
      const first = yield* Scope.provide(quit)(subject(service, { pool: before.pool }));
      yield* first.call("TASKS_REFRESH", undefined);
      yield* first.listed();

      const answered = yield* first.call("TASKS_START", {
        name: "Invitation expiry",
        workspaceId: billing.workspaceId,
      });

      const waiting = first.last();
      yield* Scope.close(quit, Exit.void);

      const { pool, waiting: kept } = yield* launched;
      const relaunched = yield* subject(service, { pool });
      yield* pool.requeue(kept, relaunched.tasks.queueable);
      const made = { ...task(INVITES, "Invitation expiry", "", 30), createdAt: 3_000 };
      service.tasks = [...service.tasks, made];
      service.createAnswer = { ok: true, answer: { task: made } };
      yield* relaunched.call("TASKS_REFRESH", undefined);
      yield* relaunched.listed();
      yield* relaunched.settled;

      assert.deepEqual(answered, { taskId: INVITES, waiting: true });
      assert.equal(waiting?.activeTaskId, INVITES, "the task stands open while it waits");
      assert.equal(
        waiting?.tasks.some((row) => row.id === INVITES),
        true,
        "its row is drawn",
      );
      assert.deepEqual(service.createKeys, ["start-key", "start-key"]);
      assert.equal(relaunched.last()?.activeTaskId, undefined, "sent again, it opens nothing");
      assert.deepEqual(
        relaunched.last()?.tasks.map((row) => row.id),
        [INVITES, BILLING],
      );
      assert.deepEqual(pool.queued(), []);
    }).pipe(Effect.provide(platform)),
);

it.effect(
  "a start reaches the service whole: its workspace, brief, planning, standing, and the device its agents run on, under the id the host minted",
  () =>
    Effect.gen(function* () {
      const service = fakeService([]);
      const { call } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      service.createAnswer = { ok: true, answer: { task: task(INVITES, "Rate limit", "", 10) } };

      const asked = {
        name: "Rate limit",
        brief: "Rate limit search.",
        repository: "acme/ledger",
        workspaceId: "workspace-acme",
        planning: false,
        status: TASK_STATUS.BACKLOG,
        priority: TASK_PRIORITY.HIGH,
        assigneeId: "user-ada",
        runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: "6f0c1d0e-6b1a-4d43-9a49-2b7b6f1f0a11" },
      } as const;

      const answered = yield* call("TASKS_START", { ...asked, quiet: true });

      assert.deepEqual(answered, { taskId: INVITES });
      assert.deepEqual(service.createRequests, [{ ...asked, id: INVITES }]);
    }),
);

it.effect.each(PLATFORMS)(
  "a sub-task started naming no assignee or Manager is drawn under its parent's, as the service writes it, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const manager = {
        agentId: "5d2e7f10-8a3b-4c6d-9e1f-2a4b6c8d0e13",
        name: "Rollout",
        face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL },
      };

      const billing = {
        ...task(BILLING, "Billing export", "# Billing", 20),
        assignee: { userId: "user-ada", name: "Ada Lovelace" },
        manager,
      };

      const service = fakeService([billing]);
      service.createAnswer = {
        ok: false,
        failure: TASK_CALL_FAILURE.UNANSWERED,
        untaken: WRITE_UNTAKEN.UNANSWERED,
      };
      const directory = yield* temporaryDirectoryScoped("tasks-start-");
      const { pool } = yield* launchedOver(directory, "start-key");
      const { call, listed, last } = yield* subject(service, { pool });
      yield* call("TASKS_REFRESH", undefined);
      yield* listed();

      yield* call("TASKS_START", {
        name: "Invoice totals",
        workspaceId: billing.workspaceId,
        parentTaskId: BILLING,
      });

      const drawn = last()?.tasks.find((row) => row.id === INVITES);
      assert.deepEqual(drawn?.assignee, { userId: "user-ada", name: "Ada Lovelace" });
      assert.deepEqual(drawn?.manager, manager);
    }).pipe(Effect.provide(platform)),
);

it.effect(
  "a task no one is on moved into progress is drawn as its mover's, as the service assigns it",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const { call, listed, last, settled } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      yield* listed();

      yield* Effect.forkChild(
        call("TASKS_SET_STANDING", { taskId: INVITES, status: TASK_STATUS.IN_PROGRESS }),
      );
      yield* settled;

      const drawn = last()?.tasks.find((row) => row.id === INVITES);
      assert.deepEqual(drawn?.assignee, { userId: "user-dana", name: "Dana" });
    }),
);

it.effect(
  "a task moved to another workspace is drawn under no Manager and with its blocks left behind, as the service moves it",
  () =>
    Effect.gen(function* () {
      const billing = {
        ...task(BILLING, "Billing export", "# Billing", 20),
        manager: {
          agentId: "5d2e7f10-8a3b-4c6d-9e1f-2a4b6c8d0e13",
          name: "Rollout",
          face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL },
        },
        blockedBy: [INVITES],
      };

      const invites = {
        ...task(INVITES, "Teammate invitations", "# Invites", 10),
        blocks: [BILLING],
      };

      const service = fakeService([billing, invites]);
      service.memberships = [PERSONAL, ACME];
      const { call, listed, last, settled } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      yield* listed();

      yield* Effect.forkChild(call("TASKS_MOVE", { taskId: BILLING, workspaceId: ACME.id }));
      yield* settled;

      const rows = last()?.tasks;
      const moved = rows?.find((row) => row.id === BILLING);
      assert.deepEqual(
        { manager: moved?.manager, blockedBy: moved?.blockedBy },
        { manager: undefined, blockedBy: [] },
      );
      assert.deepEqual(rows?.find((row) => row.id === INVITES)?.blocks, []);
    }),
);

it.effect(
  "a task moved to the workspace it already stands in leaves the blocks of the tasks blocked with it, as the service does",
  () =>
    Effect.gen(function* () {
      const billing = { ...task(BILLING, "Billing export", "# Billing", 20), blockedBy: [INVITES] };

      const invites = {
        ...task(INVITES, "Teammate invitations", "# Invites", 10),
        blocks: [BILLING],
      };

      const service = fakeService([billing, invites]);
      const { call, listed, last, settled } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      yield* listed();

      yield* Effect.forkChild(call("TASKS_MOVE", { taskId: BILLING, workspaceId: PERSONAL.id }));
      yield* settled;

      assert.deepEqual(last()?.tasks.find((row) => row.id === INVITES)?.blocks, [BILLING]);
    }),
);

it.effect.each(PLATFORMS)(
  "a task started waiting on a task the host does not hold is not drawn blocked, as the service counts no blocker it cannot reach, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const service = fakeService([task(BILLING, "Billing export", "# Billing", 20)]);
      service.createAnswer = {
        ok: false,
        failure: TASK_CALL_FAILURE.UNANSWERED,
        untaken: WRITE_UNTAKEN.UNANSWERED,
      };
      const directory = yield* temporaryDirectoryScoped("tasks-start-blocked-");
      const { pool } = yield* launchedOver(directory, "start-blocked-key");
      const { call, listed, last } = yield* subject(service, { pool });
      yield* call("TASKS_REFRESH", undefined);
      yield* listed();

      yield* call("TASKS_START", {
        name: "Invoice totals",
        workspaceId: PERSONAL.id,
        relations: [
          {
            kind: TASK_CREATE_RELATION_KIND.BLOCKED_BY,
            taskId: "0c8b1d52-7e43-4a9f-b6d1-3f2e5a7c9b04",
          },
        ],
      });

      const drawn = last()?.tasks.find((row) => row.id === INVITES);
      assert.deepEqual(
        { name: drawn?.name, blocked: drawn?.blocked },
        { name: "Invoice totals", blocked: undefined },
      );
    }).pipe(Effect.provide(platform)),
);

it.effect(
  "a task deleted here lets go of what the device held and kept of it, its description, its history, and its files alike, so none is written back as its window lets it go",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("tasks-deleted-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const history = polledLive<"revisions", HistoryRefusal>(["revisions"]);
      service.historyLives[INVITES] = history;

      const quit = yield* Scope.make();
      const local = yield* localCopy(yield* sqliteBackend(root)).pipe(Scope.provide(quit));
      service.files["src/seats.ts"] = {
        file: {
          path: "src/seats.ts",
          repository: "acme/relay",
          branch: "main",
          commit: "0123456789abcdef0123456789abcdef01234567",
          firstLine: 1,
          lineCount: 1,
          lines: ["const seats = 3;"],
        },
      };

      const harness = yield* subject(service, { held: local.held }).pipe(Scope.provide(quit));

      yield* local.open("user-dana").pipe(Scope.provide(quit));
      yield* harness.call("TASKS_REFRESH", undefined);
      yield* harness.listed();
      yield* harness.holdDescription(INVITES);
      yield* harness.follow("TASKS_HISTORY_FOLLOW", { taskId: INVITES });
      yield* harness.follow("TASKS_FILE_FOLLOW", { taskId: INVITES, path: "src/seats.ts" });
      yield* followSettled;
      yield* answered(() => history.set({ revisions: [historyRow(1, 1_000)] }));
      const fileKey = JSON.stringify([true, INVITES, NO_REPOSITORY, AT_HEAD, "src/seats.ts"]);
      yield* TestClock.adjust("11 seconds");
      yield* followSettled;
      const keptFile = local.held.loaded({ read: "repositoryFile", version: 1, key: fileKey });
      assert.notEqual(yield* keptFile, undefined, "the file is kept while its task stands");

      assert.equal(yield* harness.call("TASKS_DELETE", { taskId: INVITES }), true);
      yield* followSettled;
      assert.deepEqual(harness.held(INVITES)?.rows, { gone: true });
      yield* harness.unfollow("TASKS_HELD_FOLLOW", { taskId: INVITES });
      yield* harness.unfollow("TASKS_HISTORY_FOLLOW", { taskId: INVITES });
      yield* harness.unfollow("TASKS_FILE_FOLLOW", { taskId: INVITES, path: "src/seats.ts" });
      yield* followSettled;
      yield* Scope.close(quit, Exit.void);

      const next = yield* localCopy(yield* sqliteBackend(root));
      yield* next.open("user-dana");
      const kept = (read: string, key = INVITES) => next.held.loaded({ read, version: 1, key });
      assert.equal(yield* kept("taskDescription"), undefined);
      assert.equal(yield* kept("taskHistory"), undefined);
      assert.equal(yield* kept("repositoryFile", fileKey), undefined);
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect("a repository file's follow streams its read as it opens, then each answer", () =>
  Effect.gen(function* () {
    const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
    const harness = yield* subject(service);
    const file = { taskId: INVITES, path: "src/seats.ts" };

    const holding = (line: string) => ({
      file: {
        path: file.path,
        repository: "acme/relay",
        branch: "main",
        commit: line,
        firstLine: 1,
        lineCount: 1,
        lines: [line],
      },
    });

    service.files[file.path] = holding("const seats = 3;");
    const live = harness.tasks.acts.TASKS_FILE_FOLLOW.live?.(file);
    assert.ok(live);
    assert.equal(live.slice, LIVE_READ.REPOSITORY_FILE);
    assert.equal(live.read, undefined);

    const streamed: unknown[] = [];
    live.subscribe(() => streamed.push(live.read));

    const toldNow = () =>
      toldLast(harness, LIVE_READ.REPOSITORY_FILE)?.[INVITES]?.[NO_REPOSITORY]?.[AT_HEAD]?.[
        file.path
      ];

    yield* harness.follow("TASKS_FILE_FOLLOW", file);
    yield* followSettled;
    const first = toldNow();
    assert.ok(first?.rows !== undefined);
    assert.match(JSON.stringify(first), /seats = 3/);
    assert.deepEqual(streamed, [first]);

    service.files[file.path] = holding("const seats = 5;");
    yield* harness.retry("TASKS_FILE_FOLLOW", file);
    yield* followSettled;
    assert.match(JSON.stringify(live.read), /seats = 5/);
    assert.deepEqual(streamed, [first, toldNow()]);
  }),
);

it.effect(
  "a path list kept from a launch before whose read fails stands kept and failed, so a callback waiting past the kept copy takes it rather than waiting for good",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("tasks-paths-kept-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);

      const listing = {
        folder: {
          path: "",
          repository: "acme/relay",
          branch: "main",
          entries: [{ name: "README.md", kind: "file" as const }],
          truncated: false,
        },
      };

      const launch = (scope: Scope.Scope) =>
        Effect.gen(function* () {
          const local = yield* localCopy(yield* sqliteBackend(root)).pipe(Scope.provide(scope));

          const harness = yield* subject(service, { held: local.held }).pipe(Scope.provide(scope));

          yield* local.open("user-dana").pipe(Scope.provide(scope));
          yield* harness.call("TASKS_REFRESH", undefined);
          yield* harness.listed();
          yield* harness.follow("TASKS_PATHS_FOLLOW", { taskId: INVITES });
          yield* followSettled;

          return harness;
        });

      service.folders[""] = listing;
      const first = yield* Scope.make();
      const before = yield* launch(first);
      yield* TestClock.adjust("11 seconds");
      yield* before.unfollow("TASKS_PATHS_FOLLOW", { taskId: INVITES });
      yield* followSettled;
      yield* Scope.close(first, Exit.void);

      delete service.folders[""];
      const after = yield* launch(yield* Scope.make());
      const paths = toldLast(after, LIVE_READ.REPOSITORY_PATHS)?.[INVITES]?.[NO_REPOSITORY];

      assert.deepEqual(paths, { rows: listing, kept: true, failed: true });

      service.tasks = [];
      const lost = yield* launch(yield* Scope.make());
      const lostPaths = toldLast(lost, LIVE_READ.REPOSITORY_PATHS)?.[INVITES]?.[NO_REPOSITORY];

      assert.equal(lostPaths?.kept, undefined, "nothing kept is drawn for a task the list lost");
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect("behind a closed account gate nothing is read and nothing starts", () =>
  Effect.gen(function* () {
    const service = fakeService([task(INVITES, "Teammate invitations", "# Draft", 10)]);
    const { call, told, open } = yield* subject(service, { signedIn: false });

    yield* open;
    yield* call("TASKS_REFRESH", undefined);
    const started = yield* call("TASKS_START", { name: "Teammate invitations" });

    assert.deepEqual(started, { failure: TASK_CALL_FAILURE.UNANSWERED });
    assert.deepEqual(told, []);
    assert.deepEqual(service.reads, []);
  }),
);

it.effect("a sign-out drops the view the window drew", () =>
  Effect.gen(function* () {
    const service = fakeService([task(INVITES, "Teammate invitations", "# Draft", 10)]);
    const { call, last, openTask, descriptions, reset } = yield* subject(service);
    yield* call("TASKS_REFRESH", undefined);
    yield* openTask(INVITES);

    yield* reset;

    assert.deepEqual(last(), { tasks: [], listStatus: TASKS_READ.IDLE, workspaces: [] });
    assert.deepEqual(
      descriptions(),
      {},
      "the descriptions held for the session are dropped with it",
    );
  }),
);

it.effect("a listed task opens with its description's file types", () =>
  Effect.gen(function* () {
    const fileTypes = { "seats.png": "image/png" };
    const invites = { ...task(INVITES, "Teammate invitations", "# Invites", 10), fileTypes };
    const { call, listed, openTask, description } = yield* subject(fakeService([invites]));
    yield* call("TASKS_REFRESH", undefined);
    yield* listed();
    yield* openTask(INVITES);

    assert.deepEqual(description(INVITES)?.fileTypes, fileTypes);
  }),
);

function polledRecord(service: FakeService, taskId: string, described = true) {
  return polledLive<RecordPart, typeof NOT_FOUND_LIVE>(
    ["description", "pages", "calls", "code"],
    () => ({
      description: service.tasks
        .filter((each) => each.id === taskId)
        .map((each) => ({
          taskId,
          savedAt: each.updatedAt,
          ...(described && {
            body: each.description.body,
            edits: Object.fromEntries(
              Object.entries({
                fileTypes: each.fileTypes,
                agentEdits: each.agentEdits,
                lastEdit: each.lastEdit,
                sectionEdits: each.sectionEdits,
              }).filter(([, value]) => value !== undefined),
            ),
          }),
        })),
      pages: [],
      calls: [],
      code: [],
    }),
  );
}

function openedForEdits({
  mintKey = () => "edit-key",
  drafts,
}: {
  readonly mintKey?: () => string;
  readonly drafts?: DraftStore;
} = {}) {
  return Effect.gen(function* () {
    const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
    const pool = yield* entityPool({ mintKey, replayRefused: Effect.void });

    const { call, openTask, description, tasks } = yield* subject(service, {
      pool,
      ...(drafts === undefined ? undefined : { drafts }),
    });

    yield* openTask(INVITES);
    yield* followSettled;

    return {
      service,
      pool,
      tasks,
      call,
      description,
      base: description(INVITES)?.description.body ?? "",
    };
  });
}

const typedOver = (base: string, value: string) => ({
  taskId: INVITES,
  edit: { description: { base, value } },
});

it.effect(
  "an edit the service did not answer fails at once with its words kept as the draft, and sending it again saves them and lets the draft go",
  () =>
    Effect.gen(function* () {
      const { service, pool, call, description, base } = yield* openedForEdits();
      const mine = `${base}\n\nInvites expire.`;
      service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;

      assert.deepEqual(yield* call("TASKS_EDIT", typedOver(base, mine)), {
        failure: TASK_CALL_FAILURE.UNANSWERED,
      });
      yield* followSettled;
      assert.equal(description(INVITES)?.description.body, base);
      assert.deepEqual(pool.row(DESCRIPTION_DRAFT, INVITES), {
        id: INVITES,
        draft: mine,
        base,
        current: base,
      });

      service.editUntaken = undefined;
      assert.deepEqual(yield* call("TASKS_EDIT", typedOver(base, mine)), { saved: true });
      yield* followSettled;
      assert.equal(description(INVITES)?.description.body, mine);
      assert.equal(pool.row(DESCRIPTION_DRAFT, INVITES), undefined);
    }),
);

it.effect("a later save from the same words lets the draft of the one before it go", () =>
  Effect.gen(function* () {
    const { service, pool, call, base } = yield* openedForEdits();
    const typed = `${base}\n\nInvites expire.`;
    service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;
    yield* call("TASKS_EDIT", typedOver(base, typed));
    service.editUntaken = undefined;
    yield* call("TASKS_EDIT", typedOver(base, `${typed}\n\nAdmins can resend them.`));
    yield* followSettled;
    assert.equal(pool.row(DESCRIPTION_DRAFT, INVITES), undefined);
  }),
);

it.effect.each([
  "still on its way",
  "typed while another was on its way",
  "left in an earlier build's outbox",
] as const)("an edit %s when the app quit is saved on relaunch", (left) =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("tasks-edit-");
    const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
    const quit = yield* Scope.make();
    const before = yield* Scope.provide(quit)(launchedOver(directory, "edit-key"));

    const first = yield* Scope.provide(quit)(
      subject(service, { pool: before.pool, drafts: before.drafts }),
    );

    yield* first.openTask(INVITES);
    yield* followSettled;
    const base = first.description(INVITES)?.description.body ?? "";
    const typed = `${base}\n\nInvites expire.`;
    const typedMore = `${typed}\n\nAdmins can resend them.`;

    if (left === "still on its way") {
      service.editAnswered = Effect.never;
      yield* Effect.forkIn(first.call("TASKS_EDIT", typedOver(base, typedMore)), quit);
      yield* followSettled;
    }

    if (left === "typed while another was on its way") {
      service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;
      service.editAnswered = Effect.never;
      yield* Effect.forkIn(first.call("TASKS_EDIT", typedOver(base, typed)), quit);
      yield* followSettled;
      yield* first.call("TASKS_DESCRIPTION_DRAFT_KEEP", typedOver(typed, typedMore));
    }

    yield* Scope.close(quit, Exit.void);
    service.editAnswered = Effect.void;
    service.editUntaken = undefined;
    const relaunch = yield* launchedOver(directory, "draft-key");

    const relaunched = yield* subject(service, {
      pool: relaunch.pool,
      drafts: relaunch.drafts,
    });

    yield* relaunched.tasks.draftsOpened(
      left === "left in an earlier build's outbox"
        ? [typedOver(base, typed), typedOver(typed, typedMore)].map((input, at) => ({
            name: "tasks.editDescription",
            key: `earlier-${at}`,
            input,
            laidAt: 0,
          }))
        : [],
    );
    yield* relaunched.tasks.draftsResent;
    yield* followSettled;

    assert.equal(service.tasks.find((each) => each.id === INVITES)?.description.body, typedMore);
    assert.equal(relaunch.pool.row(DESCRIPTION_DRAFT, INVITES), undefined);
    assert.deepEqual(yield* relaunch.drafts?.restored ?? Effect.succeed([]), []);
  }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect("words typed while an edit is sent again stay as the draft once that edit saves", () =>
  Effect.gen(function* () {
    const { service, pool, call, base } = yield* openedForEdits();
    const typed = `${base}\n\nInvites expire.`;
    const typedMore = `${typed}\n\nAdmins can resend them.`;
    service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;
    yield* call("TASKS_EDIT", typedOver(base, typed));
    service.editUntaken = undefined;
    const answers = yield* Deferred.make<void>();
    service.editAnswered = Deferred.await(answers);
    const sending = yield* Effect.forkChild(call("TASKS_EDIT", typedOver(base, typed)));
    yield* followSettled;
    yield* call("TASKS_DESCRIPTION_DRAFT_KEEP", typedOver(typed, typedMore));
    yield* Deferred.succeed(answers, undefined);
    assert.deepEqual(yield* Fiber.join(sending), { saved: true });

    assert.deepEqual(pool.row(DESCRIPTION_DRAFT, INVITES), {
      id: INVITES,
      draft: typedMore,
      base: typed,
      current: typed,
    });

    yield* call("TASKS_EDIT", typedOver(typed, typedMore));
    yield* followSettled;
    assert.equal(pool.row(DESCRIPTION_DRAFT, INVITES), undefined);
  }),
);

it.effect("typing back to the edit on its way keeps only that edit stored", () =>
  Effect.gen(function* () {
    const stored = new Map<string, string>();

    const drafts: DraftStore = {
      kept: (draft) => Effect.sync(() => stored.set(draft.id, draft.draft).size > 0),
      settled: (taskId) => Effect.sync(() => stored.delete(taskId)),
      restored: Effect.succeed([]),
    };

    const { service, call, base } = yield* openedForEdits({ drafts });
    const typed = `${base}\n\nInvites expire.`;
    const typedMore = `${typed}\n\nAdmins can resend them.`;
    const answers = yield* Deferred.make<void>();
    service.editAnswered = Deferred.await(answers);
    const sending = yield* Effect.forkChild(call("TASKS_EDIT", typedOver(base, typed)));
    yield* followSettled;
    yield* call("TASKS_DESCRIPTION_DRAFT_KEEP", typedOver(typed, typedMore));
    assert.equal(stored.get(INVITES), typedMore);
    yield* call("TASKS_DESCRIPTION_DRAFT_SETTLE", { taskId: INVITES, draft: typedMore });
    assert.equal(stored.get(INVITES), typed);
    yield* Deferred.succeed(answers, undefined);
    yield* Fiber.join(sending);
    assert.equal(stored.size, 0);
  }),
);

it.effect("an edit that fails after the account changed keeps nothing for the next account", () =>
  Effect.gen(function* () {
    const asked: string[] = [];

    const drafts: DraftStore = {
      kept: (draft) => Effect.sync(() => asked.push(draft.draft) > 0),
      settled: (taskId) => Effect.sync(() => asked.push(taskId) > 0),
      restored: Effect.succeed([]),
    };

    const { service, pool, tasks, call, base } = yield* openedForEdits({ drafts });
    const answers = yield* Deferred.make<void>();
    service.editAnswered = Deferred.await(answers);
    service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;

    const sending = yield* Effect.forkChild(
      call("TASKS_EDIT", typedOver(base, `${base}\n\nInvites expire.`)),
    );

    yield* followSettled;
    yield* tasks.draftsForgotten;
    yield* Deferred.succeed(answers, undefined);
    yield* Fiber.join(sending);

    assert.deepEqual(asked, [`${base}\n\nInvites expire.`]);
    assert.equal(pool.row(DESCRIPTION_DRAFT, INVITES), undefined);
  }),
);

it.effect.each([
  ["saves itself when nothing moved the description", false, false],
  ["opens as a draft over the teammate's words when one edited it", true, false],
  ["saves once when their own save was the one left waiting", false, true],
] as const)(
  "words typed while a save waited, kept through a quit mid-outage, %s",
  ([, edited, followQueued]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-waiting-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launchedOver(directory, "edit-key"));

      const first = yield* Scope.provide(quit)(
        subject(service, { pool: before.pool, drafts: before.drafts }),
      );

      yield* first.openTask(INVITES);
      yield* followSettled;
      const base = first.description(INVITES)?.description.body ?? "";
      const typed = `${base}\n\nInvites expire.`;
      const typedMore = `${typed}\n\nAdmins can resend them.`;
      const theirs = `${base}\n\nOnly owners invite.`;
      service.editUntaken = followQueued ? undefined : TASK_CALL_FAILURE.UNANSWERED;

      yield* Effect.forkIn(
        first.call("TASKS_EDIT", {
          taskId: INVITES,
          edit: { description: { base, value: typed } },
        }),
        quit,
      );
      yield* followSettled;
      yield* first.call("TASKS_DESCRIPTION_DRAFT_KEEP", {
        taskId: INVITES,
        edit: { description: { base: typed, value: typedMore } },
      });

      if (followQueued) {
        service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;

        yield* Effect.forkIn(
          first.call("TASKS_EDIT", {
            taskId: INVITES,
            edit: { description: { base: typed, value: typedMore } },
          }),
          quit,
        );
        yield* followSettled;
      }

      yield* Scope.close(quit, Exit.void);

      const again = yield* Scope.make();
      const relaunch = yield* Scope.provide(again)(launchedOver(directory, "draft-key"));

      const relaunched = yield* Scope.provide(again)(
        subject(service, { pool: relaunch.pool, drafts: relaunch.drafts }),
      );

      service.editUntaken = undefined;

      if (edited) service.editAnswer = { conflict: { current: theirs } };
      yield* relaunched.tasks.draftsOpened([]);
      yield* relaunched.tasks.draftsResent;
      yield* followSettled;

      assert.deepEqual(
        relaunch.pool.row(DESCRIPTION_DRAFT, INVITES),
        edited ? { id: INVITES, draft: typedMore, base, current: theirs } : undefined,
      );

      if (!edited) {
        assert.equal(
          service.tasks.find((each) => each.id === INVITES)?.description.body,
          typedMore,
        );
      }

      yield* Scope.close(again, Exit.void);
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect(
  "a waiting draft's resend held past the account closing keeps nothing on the device",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-waiting-gone-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launchedOver(directory, "edit-key"));

      const first = yield* Scope.provide(quit)(
        subject(service, { pool: before.pool, drafts: before.drafts }),
      );

      yield* first.openTask(INVITES);
      yield* followSettled;
      const base = first.description(INVITES)?.description.body ?? "";
      const typed = `${base}\n\nInvites expire.`;
      yield* first.call("TASKS_DESCRIPTION_DRAFT_KEEP", {
        taskId: INVITES,
        edit: { description: { base, value: typed } },
      });
      yield* Scope.close(quit, Exit.void);

      const again = yield* Scope.make();
      const relaunch = yield* Scope.provide(again)(launchedOver(directory, "draft-key"));

      const relaunched = yield* Scope.provide(again)(
        subject(service, { pool: relaunch.pool, drafts: relaunch.drafts }),
      );

      const answers = yield* Deferred.make<void>();
      service.editAnswered = Deferred.await(answers);
      service.editAnswer = { conflict: { current: `${base}\n\nOnly owners invite.` } };
      yield* relaunched.tasks.draftsOpened([]);
      yield* relaunched.tasks.draftsResent;
      yield* followSettled;
      yield* relaunched.tasks.draftsForgotten;
      yield* Deferred.succeed(answers, undefined);
      yield* followSettled;

      assert.equal(relaunch.pool.row(DESCRIPTION_DRAFT, INVITES), undefined);
      yield* Scope.close(again, Exit.void);
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect(
  "an edit kept through a relaunch that conflicts once sent is kept on the device as the task's draft, with the body it met, through another relaunch",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-draft-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const launched = launchedOver(directory, "edit-key");

      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(launched);

      const first = yield* Scope.provide(quit)(
        subject(service, { pool: before.pool, drafts: before.drafts }),
      );

      yield* first.openTask(INVITES);
      yield* followSettled;
      const base = first.description(INVITES)?.description.body ?? "";
      const typed = `${base}\n\nInvites expire.`;
      const theirs = `${base}\n\nOnly owners invite.`;
      service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;

      yield* Effect.forkIn(
        first.call("TASKS_EDIT", {
          taskId: INVITES,
          edit: { description: { base, value: typed } },
        }),
        quit,
      );
      yield* followSettled;
      yield* Scope.close(quit, Exit.void);

      const again = yield* Scope.make();
      const relaunch = yield* Scope.provide(again)(launched);

      const relaunched = yield* Scope.provide(again)(
        subject(service, { pool: relaunch.pool, drafts: relaunch.drafts }),
      );

      yield* relaunched.tasks.draftsOpened([]);
      service.editUntaken = undefined;
      service.editAnswer = { conflict: { current: theirs } };
      yield* relaunched.tasks.draftsResent;
      yield* followSettled;
      yield* Scope.close(again, Exit.void);

      const last = yield* launched;
      const opened = yield* subject(service, { pool: last.pool, drafts: last.drafts });
      yield* opened.tasks.draftsOpened([]);

      assert.deepEqual(last.pool.row(DESCRIPTION_DRAFT, INVITES), {
        id: INVITES,
        draft: typed,
        base,
        current: theirs,
      });
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect(
  "two edits neither of which was answered leave one draft, from the first edit's base to the newest words",
  () =>
    Effect.gen(function* () {
      const { service, pool, call, base } = yield* openedForEdits();
      const typed = `${base}\n\nInvites expire.`;
      const typedAfter = `${typed}\n\nAdmins can resend them.`;
      service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;
      yield* call("TASKS_EDIT", typedOver(base, typed));
      yield* call("TASKS_EDIT", typedOver(typed, typedAfter));

      assert.deepEqual(pool.row(DESCRIPTION_DRAFT, INVITES), {
        id: INVITES,
        draft: typedAfter,
        base,
        current: base,
      });
    }),
);

it.effect(
  "a draft stands through a save of other words and is settled by the save that lands its own",
  () =>
    Effect.gen(function* () {
      const { service, pool, tasks, call, description, base } = yield* openedForEdits();
      const mine = `${base}\n\nInvites expire.`;
      const theirs = `${base}\n\nOnly owners invite.`;
      service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;
      yield* Effect.forkChild(
        call("TASKS_EDIT", { taskId: INVITES, edit: { description: { base, value: mine } } }),
      );
      yield* followSettled;
      service.editUntaken = undefined;
      service.editAnswer = { conflict: { current: theirs } };
      yield* tasks.draftsResent;
      yield* followSettled;
      service.editAnswer = undefined;

      for (const value of [theirs, mine]) {
        yield* call("TASKS_EDIT", {
          taskId: INVITES,
          edit: { description: { base: description(INVITES)?.description.body ?? "", value } },
        });
        yield* followSettled;
        assert.equal(pool.row(DESCRIPTION_DRAFT, INVITES) === undefined, value === mine);
      }
    }),
);

it.effect(
  "a description draft is set aside only by the member choosing over its own words, once the device let it go",
  () =>
    Effect.gen(function* () {
      let deletes = false;

      const drafts = {
        kept: () => Effect.succeed(true),
        settled: () => Effect.succeed(deletes),
        restored: Effect.succeed([]),
      };

      const { service, pool, tasks, call, base } = yield* openedForEdits({ drafts });
      const mine = `${base}\n\nInvites expire.`;
      service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;
      yield* Effect.forkChild(
        call("TASKS_EDIT", { taskId: INVITES, edit: { description: { base, value: mine } } }),
      );
      yield* followSettled;
      service.editUntaken = undefined;
      service.editAnswer = { conflict: { current: `${base}\n\nOnly owners invite.` } };
      yield* tasks.draftsResent;
      yield* followSettled;

      for (const [draft, deleted] of [
        [base, true],
        [mine, false],
        [mine, true],
      ] as const) {
        deletes = deleted;
        yield* call("TASKS_DESCRIPTION_DRAFT_SETTLE", { taskId: INVITES, draft });

        assert.equal(pool.row(DESCRIPTION_DRAFT, INVITES) === undefined, draft === mine && deleted);
      }
    }),
);

it.effect(
  "an edit answered as already written keeps its body on the open description when its read back gets no answer",
  () =>
    Effect.gen(function* () {
      const { service, call, description, base } = yield* openedForEdits();
      const mine = `${base}\n\nInvites expire.`;
      service.editUntaken = WRITE_UNTAKEN.ALREADY_WRITTEN;
      service.opensUnanswered = 1;

      assert.deepEqual(yield* call("TASKS_EDIT", typedOver(base, mine)), { saved: true });
      assert.equal(description(INVITES)?.description.body, mine);
    }),
);

it.effect(
  "an edit refused after a newer save reached the open description leaves that save standing",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const record = polledRecord(service, INVITES);
      service.recordLives[INVITES] = record;

      const pool = yield* entityPool({
        mintKey: () => "edit-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const { call, openTask, description } = yield* subject(service, { pool });
      yield* openTask(INVITES);
      yield* followSettled;
      const base = description(INVITES)?.description.body ?? "";
      const theirs = `${base}\n\nOnly admins invite.`;
      const answers = yield* Deferred.make<void>();
      service.editAnswered = Deferred.await(answers);
      service.editAnswer = { refused: DESCRIPTION_EDIT_REFUSAL.TOO_LONG };

      const answered = yield* Effect.forkChild(
        call("TASKS_EDIT", {
          taskId: INVITES,
          edit: { description: { base, value: `${base}\n\nInvites expire.` } },
        }),
      );

      yield* followSettled;
      service.tasks = service.tasks.map((each) =>
        each.id === INVITES
          ? {
              ...each,
              updatedAt: EDITED_AT + 1,
              description: { ...each.description, body: theirs },
            }
          : each,
      );
      record.move();
      yield* TestClock.adjust(Duration.seconds(1));
      yield* followSettled;
      yield* Deferred.succeed(answers, undefined);

      assert.deepEqual(yield* Fiber.join(answered), { failure: DESCRIPTION_EDIT_REFUSAL.TOO_LONG });
      yield* followSettled;
      assert.equal(description(INVITES)?.description.body, theirs);
    }),
);

it.effect("an edit the service refuses outright answers at once and keeps no draft", () =>
  Effect.gen(function* () {
    const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);

    const pool = yield* entityPool({
      mintKey: () => "edit-key",
      replayedForMs: Number.POSITIVE_INFINITY,
      replayRefused: Effect.void,
    });

    const { call } = yield* subject(service, { pool });
    service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;
    service.editCause = {
      _tag: FAILURE_FACT.HOSTED_REFUSED,
      refusal: HOSTED_API_ERROR.REQUEST_TOO_LARGE,
    };

    const answered = yield* call("TASKS_EDIT", {
      taskId: INVITES,
      edit: { description: { base: INVITES_TEXT, value: `${INVITES_TEXT}\n\nInvites expire.` } },
    });

    assert.deepEqual(answered, { failure: TASK_CALL_FAILURE.UNANSWERED });
    assert.equal(pool.row(DESCRIPTION_DRAFT, INVITES), undefined);
  }),
);

it.effect(
  "an edit waiting on the service shows on the open description from the press, and gives way to the service's body once refused",
  () =>
    Effect.gen(function* () {
      const { service, call, description, base } = yield* openedForEdits();
      const mine = `${base}\n\nInvites expire.`;
      const theirs = `${base}\n\nOnly admins invite.`;
      const answers = yield* Deferred.make<void>();
      service.editAnswered = Deferred.await(answers);
      service.editAnswer = { conflict: { current: theirs } };

      const answered = yield* Effect.forkChild(
        call("TASKS_EDIT", { taskId: INVITES, edit: { description: { base, value: mine } } }),
      );

      yield* followSettled;
      const shown = description(INVITES)?.description.body;

      yield* Deferred.succeed(answers, undefined);

      assert.equal(shown, mine);
      assert.deepEqual(yield* Fiber.join(answered), { conflict: { current: theirs } });
      yield* followSettled;
      assert.equal(description(INVITES)?.description.body, theirs);
    }),
);

it.effect("a read answering an older save than the held description lands nothing", () =>
  Effect.gen(function* () {
    const invites = task(INVITES, "Teammate invitations", INVITES_TEXT, 10);
    const service = fakeService([invites]);
    const record = polledRecord(service, INVITES, false);
    service.recordLives[INVITES] = record;
    const { call, openTask, description } = yield* subject(service);
    yield* openTask(INVITES);
    yield* followSettled;
    const mine = `${INVITES_TEXT}\n\nInvites expire.`;
    yield* call("TASKS_EDIT", {
      taskId: INVITES,
      edit: { description: { base: INVITES_TEXT, value: mine } },
    });
    const opens = () => service.reads.filter((read) => read === `open:${INVITES}`).length;
    const opened = opens();

    const { open } = service;
    service.open = (taskId) =>
      Effect.map(open(taskId), (read) => (read.ok ? { ok: true, answer: invites } : read));
    const [edited] = service.tasks;
    assert.ok(edited !== undefined);
    service.tasks = [{ ...edited, updatedAt: EDITED_AT + 1 }];
    record.move();
    yield* TestClock.adjust(Duration.seconds(1));
    yield* followSettled;

    assert.equal(opens(), opened + 1, "the moved mark asked a read");
    assert.equal(
      description(INVITES)?.description.body,
      mine,
      "the saved description stands over the older read",
    );
  }),
);

afterEach(() => {
  vi.restoreAllMocks();
});

function syncedLaunch(
  directory: string,
  service: FakeService,
  over: { readonly held?: HeldKeptStore } = {},
) {
  return Effect.gen(function* () {
    const quit = yield* Scope.make();
    const { pool } = yield* Scope.provide(quit)(launchedOver(directory, "synced-key"));

    const launch = yield* Scope.provide(quit)(
      subject(service, {
        pool,
        ...(over.held === undefined ? undefined : { held: over.held }),
      }),
    );

    return { ...launch, pool, quit: Scope.close(quit, Exit.void) };
  });
}

const POOLED_PAGE = {
  id: "6f1c2b9e-4d3a-4f6b-9c1e-2a7d8b5e0f13",
  title: "Invite funnel",
  version: 2,
  at: 1_000,
  shownBy: null,
};

function pageLineOf({ id, title, version, at }: typeof POOLED_PAGE) {
  return { id, title, version, at };
}

function keptAtItsSave(directory: string, service: FakeService) {
  return Effect.gen(function* () {
    const first = yield* syncedLaunch(directory, service);
    yield* first.openTask(INVITES);
    yield* followSettled;
    yield* TestClock.adjust(Duration.minutes(1));
    yield* followSettled;
    yield* first.quit;
  });
}

const descriptionOpens = (service: FakeService) =>
  service.reads.filter((read) => read === `open:${INVITES}`).length;

it.effect(
  "with the tasks family synced, a description the device kept at its record's save opens after a relaunch with no read of the service",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      service.recordLives[INVITES] = polledRecord(service, INVITES);
      yield* keptAtItsSave(directory, service);
      const opened = descriptionOpens(service);

      const after = yield* syncedLaunch(directory, service);
      yield* after.holdDescription(INVITES);
      yield* followSettled;

      assert.equal(descriptionOpens(service), opened, "the kept description was not read again");
      assert.equal(after.description(INVITES)?.description.body, INVITES_TEXT);
      assert.notEqual(after.held(INVITES)?.kept, true, "the record confirmed it live");
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "with the tasks family synced, a task's and an agent's pages the device kept draw after a relaunch before the service answers, without a page that left them",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-pages-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);

      const page = POOLED_PAGE;

      const hidden = { ...page, id: "0b8e4f2a-7c19-4d5e-a3b6-91f0c2d7e845", title: "Old funnel" };
      const own = { ...page, id: "3d9a7e51-2b84-4c6f-8e0d-5f1a9c7b2e64", title: "Scout notes" };
      const agentId = "agent-scout";
      const pages = polledLive<"pages", typeof NOT_FOUND_LIVE>(["pages"]);
      const agentPages = polledLive<"pages", typeof NOT_FOUND_LIVE>(["pages"]);
      pages.set({ pages: [page, hidden] });
      agentPages.set({ pages: [own] });
      service.pageLives[INVITES] = pages;
      service.pageLives[agentId] = agentPages;

      const launched = () =>
        Effect.gen(function* () {
          const launch = yield* syncedLaunch(directory, service);
          yield* launch.follow("TASKS_PAGES_FOLLOW", { taskId: INVITES });
          yield* launch.follow("TASKS_PAGES_FOLLOW", { agentId });
          yield* followSettled;

          return launch;
        });

      yield* (yield* launched()).quit;
      pages.set({ pages: [page] });
      yield* (yield* launched()).quit;

      delete service.pageLives[INVITES];
      delete service.pageLives[agentId];
      const after = yield* launched();

      const drawn = toldLast(after, LIVE_READ.PAGES);
      assert.deepEqual(drawn?.task[INVITES]?.rows, [pageLineOf(page)]);
      assert.deepEqual(drawn?.agent[agentId]?.rows, [pageLineOf(own)]);
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "with the tasks family synced, a task's pages the service answers empty are not drawn after a relaunch from a copy kept before the device had collections",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-pages-empty-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const held = memoryKept();
      const pages = polledLive<"pages", typeof NOT_FOUND_LIVE>(["pages"]);
      pages.set({ pages: [POOLED_PAGE] });
      service.pageLives[INVITES] = pages;

      const launched = (collections: boolean) =>
        Effect.gen(function* () {
          const quit = yield* Scope.make();

          const launch = collections
            ? yield* syncedLaunch(directory, service, { held })
            : {
                ...(yield* Scope.provide(quit)(subject(service, { held }))),
                quit: Scope.close(quit, Exit.void),
              };

          yield* launch.follow("TASKS_PAGES_FOLLOW", { taskId: INVITES });
          yield* followSettled;
          yield* TestClock.adjust(Duration.minutes(1));
          yield* followSettled;

          return launch;
        });

      yield* (yield* launched(false)).quit;
      pages.set({ pages: [] });
      yield* (yield* launched(true)).quit;

      delete service.pageLives[INVITES];
      const after = yield* launched(true);
      assert.equal(toldLast(after, LIVE_READ.PAGES)?.task[INVITES]?.rows, undefined);
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

function threadRow(id: string, createdAt: number, pageId: string | null = null) {
  return {
    id,
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote: "Invites expire.",
    anchorFrom: null,
    anchorTo: null,
    section: "Goal",
    pageId,
    pageVersion: pageId === null ? null : 1,
    pageElement: null,
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    revision: 1,
    createdAt,
    updatedAt: createdAt,
  };
}

it.effect(
  "with the tasks family synced, a task's comment threads the device kept draw after a relaunch before the service answers, without a thread that left it",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-comments-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);

      const kept = threadRow("0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11", 1);
      const left = threadRow("7c2d9e41-3b5a-4f8e-a1c6-0d4b8f2e9a37", 2);

      const comments = polledLive<"threads" | "entries" | "files", typeof NOT_FOUND_LIVE>([
        "threads",
        "entries",
        "files",
      ]);

      comments.set({ threads: [kept, left], entries: [], files: [] });
      service.commentLives[INVITES] = comments;

      const launched = () =>
        Effect.gen(function* () {
          const launch = yield* syncedLaunch(directory, service);
          yield* launch.follow("TASKS_COMMENTS_FOLLOW", { taskId: INVITES });
          yield* followSettled;
          yield* TestClock.adjust(Duration.minutes(1));
          yield* followSettled;

          return launch;
        });

      yield* (yield* launched()).quit;
      comments.set({ threads: [kept], entries: [], files: [] });
      yield* (yield* launched()).quit;

      delete service.commentLives[INVITES];
      const after = yield* launched();

      const drawn = toldLast(after, LIVE_READ.DESCRIPTION_COMMENTS)?.[COMMENT_SUBJECT.DESCRIPTION][
        INVITES
      ];

      assert.deepEqual(
        drawn?.rows?.map((thread) => thread.id),
        [kept.id],
      );
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "marking a picture's thread read draws at once, and a reply's answer without the reader's mark keeps it",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-media-comment-mark-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const shot = "manager-chat-picture";

      const onShot = {
        ...threadRow("2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f", 1),
        scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
        mediaId: shot,
        readThrough: 1,
        markedUnread: true,
      };

      const parts = ["threads", "entries", "files"] as const;
      const comments = polledLive<(typeof parts)[number], typeof NOT_FOUND_LIVE>(parts);

      comments.set({ threads: [onShot], entries: [], files: [] });
      service.mediaCommentLives[shot] = comments;

      const launch = yield* syncedLaunch(directory, service);
      yield* launch.follow("TASKS_COMMENTS_FOLLOW", { mediaId: shot });
      yield* followSettled;

      const drawnThread = () =>
        toldLast(launch, LIVE_READ.DESCRIPTION_COMMENTS)?.[COMMENT_SUBJECT.MEDIA][shot]?.rows?.find(
          (thread) => thread.id === onShot.id,
        );

      yield* TestClock.adjust(Duration.seconds(5));
      service.commentMarkAnswer = {
        id: onShot.id,
        readThrough: 5_000,
        markedUnread: false,
        txid: "",
      };
      yield* launch.call("TASKS_COMMENT_MARK_READ", {
        threadId: onShot.id,
        readMark: READ_MARK.READ,
      });
      yield* followSettled;

      assert.equal(drawnThread()?.markedUnread, false);
      assert.equal(drawnThread()?.readThrough, 5_000);

      const { readThrough: _readThrough, markedUnread: _markedUnread, ...unmarked } = onShot;
      service.commentAnswer = {
        thread: {
          ...unmarked,
          scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
          quote: "",
          media: { id: shot },
          entries: [],
        },
      };
      yield* launch.call("TASKS_COMMENT_ACT", {
        threadId: onShot.id,
        action: { action: DESCRIPTION_COMMENT_ACTION.RESOLVE },
      });
      yield* followSettled;

      assert.equal(drawnThread()?.readThrough, 5_000);
      assert.deepEqual(service.commentCalls, [
        `mark:${onShot.id}:${READ_MARK.READ}`,
        `act:${onShot.id}:${DESCRIPTION_COMMENT_ACTION.RESOLVE}`,
      ]);
      yield* launch.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a page with no task follows its own comments and draws the threads the service answers on it",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-page-comments-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const page = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";

      const onPage = {
        ...threadRow("3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a", 1, page),
        scope: DESCRIPTION_COMMENT_SCOPE.PAGE,
      };

      const parts = ["threads", "entries", "files"] as const;
      const comments = polledLive<(typeof parts)[number], typeof NOT_FOUND_LIVE>(parts);

      comments.set({ threads: [onPage], entries: [], files: [] });
      service.pageCommentLives[page] = comments;

      const launch = yield* syncedLaunch(directory, service);
      yield* launch.follow("TASKS_COMMENTS_FOLLOW", { pageId: page });
      yield* followSettled;
      yield* TestClock.adjust(Duration.minutes(1));
      yield* followSettled;

      const drawn = toldLast(launch, LIVE_READ.DESCRIPTION_COMMENTS)?.[COMMENT_SUBJECT.PAGE][page];

      assert.deepEqual(
        drawn?.rows?.map((thread) => thread.id),
        [onPage.id],
      );
      yield* launch.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "with the tasks family synced, a page's comment threads the device kept are not drawn after a relaunch once its task is gone",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-page-comments-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const pageId = POOLED_PAGE.id;
      const onPage = threadRow("3a7e1c55-8d2b-4f60-9b14-6e0c2d9f8a41", 1, pageId);
      const parts = ["threads", "entries", "files"] as const;
      const pageComments = polledLive<(typeof parts)[number], typeof NOT_FOUND_LIVE>(parts);
      const taskComments = polledLive<(typeof parts)[number], typeof NOT_FOUND_LIVE>(parts);

      pageComments.set({ threads: [onPage], entries: [], files: [] });
      taskComments.refuse(NOT_FOUND_LIVE);
      service.commentLives[pageId] = pageComments;

      const launched = (follow: { readonly taskId: string; readonly pageId?: string }) =>
        Effect.gen(function* () {
          const launch = yield* syncedLaunch(directory, service);
          yield* launch.follow("TASKS_COMMENTS_FOLLOW", follow);
          yield* followSettled;
          yield* TestClock.adjust(Duration.minutes(1));
          yield* followSettled;

          return launch;
        });

      yield* (yield* launched({ taskId: INVITES, pageId })).quit;
      service.commentLives[INVITES] = taskComments;
      yield* (yield* launched({ taskId: INVITES })).quit;

      delete service.commentLives[pageId];
      const after = yield* launched({ taskId: INVITES, pageId });
      const drawn = toldLast(after, LIVE_READ.DESCRIPTION_COMMENTS)?.[COMMENT_SUBJECT.PAGE][pageId];

      assert.equal(drawn?.rows, undefined);
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "with the tasks family synced, a kept description is let go when its record's first answer is that the task is gone",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-gone-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const record = polledRecord(service, INVITES);
      service.recordLives[INVITES] = record;
      yield* keptAtItsSave(directory, service);
      service.tasks = [];
      record.refuse(NOT_FOUND_LIVE);

      const after = yield* syncedLaunch(directory, service);
      yield* after.holdDescription(INVITES);
      yield* followSettled;

      assert.deepEqual(after.held(INVITES)?.rows, { gone: true });
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "with the tasks family synced, a kept description whose record does not answer is read from the service",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-unanswered-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      service.recordLives[INVITES] = polledRecord(service, INVITES);
      yield* keptAtItsSave(directory, service);
      delete service.recordLives[INVITES];
      const opened = descriptionOpens(service);

      const after = yield* syncedLaunch(directory, service);
      yield* after.holdDescription(INVITES);
      yield* followSettled;

      assert.equal(descriptionOpens(service), opened + 1);
      assert.notEqual(after.held(INVITES)?.kept, true, "the read confirmed it live");
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "with the tasks family synced, a description whose kept collection fails to load is read from the service",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-synced-unloaded-");
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      service.recordLives[INVITES] = polledRecord(service, INVITES);
      yield* keptAtItsSave(directory, service);

      const after = yield* syncedLaunch(directory, service);
      const { collection } = after.pool;

      vi.spyOn(after.pool, "collection").mockImplementation((kind) =>
        kind.stored?.name === DEVICE_STORED.TASK_RECORD.name
          ? Effect.die(new Error("The kept collection did not open."))
          : collection(kind),
      );
      yield* after.holdDescription(INVITES);
      yield* followSettled;

      assert.equal(after.description(INVITES)?.description.body, INVITES_TEXT);
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "with the tasks family synced on a device that keeps nothing on disk, a description is read again for the next account",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      service.recordLives[INVITES] = polledRecord(service, INVITES);
      const pool = yield* entityPool();
      const first = yield* subject(service, { pool });
      yield* first.openTask(INVITES);
      yield* followSettled;
      yield* TestClock.adjust(Duration.minutes(1));
      yield* followSettled;
      const opened = descriptionOpens(service);

      const next = yield* subject(service, { pool, accountId: () => "user-sam" });
      yield* next.holdDescription(INVITES);
      yield* followSettled;

      assert.equal(descriptionOpens(service), opened + 1);
    }),
);

it.effect(
  "with the tasks family synced, a description saved elsewhere reaches its hold through the record, with no read of the service",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", INVITES_TEXT, 10)]);
      const record = polledRecord(service, INVITES);
      service.recordLives[INVITES] = record;
      const { openTask, description } = yield* subject(service);
      yield* openTask(INVITES);
      yield* followSettled;
      const opened = descriptionOpens(service);

      const elsewhere = `${INVITES_TEXT}\n\nInvites expire after a week.`;
      service.tasks = [task(INVITES, "Teammate invitations", elsewhere, EDITED_AT)];
      record.move();
      yield* TestClock.adjust(Duration.seconds(1));
      yield* followSettled;

      assert.equal(description(INVITES)?.description.body, elsewhere);
      assert.equal(descriptionOpens(service), opened, "the record carried it");
    }),
);

function historyRow(seq: number, at: number) {
  return {
    seq,
    actor: DESCRIPTION_ACTOR.DEVELOPER,
    editorId: "user-dean",
    editorName: "Dean",
    liveSessionId: null,
    agentId: null,
    agentModel: null,
    agentTitle: null,
    callId: null,
    changes: 1,
    restoredFrom: null,
    at,
    startedAt: at,
    restoredAt: null,
  };
}

function commentsAnswer(
  rows: Readonly<Record<"threads" | "entries" | "files", readonly unknown[]>>,
  sync: { readonly past?: string; readonly next: string },
) {
  const part = (carried: readonly unknown[]): SealedLiveQueryWire => ({
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    rows: carried,
    sync,
  });

  return {
    url: LIVE_POLL_URL,
    queries: { threads: part(rows.threads), entries: part(rows.entries), files: part(rows.files) },
  };
}

it.effect(
  "a comment followed by sync id that moved keeps only the files the service answers it with, never one it held before",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const pool = yield* entityPool();
        const told: AppDescriptionComments[] = [];
        const thread = "0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11";
        const entry = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

        const wordsThread = {
          ...threadRow(thread, 1),
          scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
          quote: "invites a teammate",
          anchorFrom: 17,
          anchorTo: 35,
        };

        const entryRow = (words: string, editedAt: number | null) => ({
          id: entry,
          threadId: thread,
          seq: 1,
          kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
          actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
          userId: "u-ada",
          userName: "Ada Lovelace",
          agentId: null,
          words,
          askedActor: null,
          askedAgentId: null,
          createdAt: 1,
          editedAt,
        });

        const fileRow = (attachmentId: string, position: number) => ({
          attachmentId,
          entryId: entry,
          name: `${attachmentId}.txt`,
          mediaType: "text/plain",
          position,
        });

        const reads = yield* descriptionCommentReads({
          pool,
          seal: (_follow, _userId, poll, _after, sync) =>
            Effect.suspend(() => {
              if (!poll) {
                return Effect.succeed(
                  commentsAnswer(
                    {
                      threads: [wordsThread],
                      entries: [entryRow("See both files.", null)],
                      files: [fileRow("expiry", 0), fileRow("flow", 1)],
                    },
                    { next: "10" },
                  ),
                );
              }

              return sync === "10"
                ? Effect.succeed(
                    commentsAnswer(
                      {
                        threads: [{ ...wordsThread, revision: 2 }],
                        entries: [entryRow("See the expiry.", 2)],
                        files: [fileRow("expiry", 0)],
                      },
                      { past: "10", next: "11" },
                    ),
                  )
                : Effect.never;
            }),
          accountId: () => "u-ada",
          gate: () => true,
          tell: (held) => void told.push(held),
        });

        yield* reads.hold(new CommentSubjectKey({ taskId: INVITES, pageId: undefined }));
        yield* TestClock.adjust(Duration.seconds(1));
        yield* Effect.repeat(Effect.yieldNow, { times: 40 });

        const [drawn] = told.at(-1)?.[COMMENT_SUBJECT.DESCRIPTION][INVITES]?.rows ?? [];
        const [comment] = drawn?.entries ?? [];
        assert.equal(comment?.words, "See the expiry.");
        assert.deepEqual(
          comment?.files?.map((file) => file.attachmentId),
          ["expiry"],
        );
      }),
    ),
);

const OPEN_TASK = task(INVITES, "Teammate invitations", "# Invites", 10);

const BILLING_DONE = {
  ...task(BILLING, "Billing export", "# Billing", 20),
  status: TASK_STATUS.DONE,
};

const AUDIT_DONE = {
  ...task("6a7b8c9d-0e1f-4a2b-9c3d-4e5f6a7b8c9d", "Audit log", "# Audit", 30),
  status: TASK_STATUS.DONE,
};

const SETTLED_PAGE = { workspaceId: OPEN_TASK.workspaceId };

function coldLaunch(directory: string, service: FakeService) {
  return Effect.gen(function* () {
    const quit = yield* Scope.make();
    const { pool, held } = yield* Scope.provide(quit)(launchedOver(directory, "cold-key"));
    const launch = yield* Scope.provide(quit)(subject(service, { pool, held }));
    const every = service.tasks;
    service.tasks = every.filter((each) => each.status !== TASK_STATUS.DONE);
    yield* launch.call("TASKS_REFRESH", undefined);
    yield* launch.listed();
    service.tasks = every;

    const names = () =>
      launch
        .last()
        ?.tasks.map((each) => each.name)
        .toSorted();

    return { ...launch, pool, names, quit: Scope.close(quit, Exit.void) };
  });
}

it.effect.each(PLATFORMS)(
  "a workspace's settled tasks read before a relaunch draw at once from what the device kept, and the page read again lets go of one deleted since and draws one settled since, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-settled-");
      const service = fakeService([OPEN_TASK, BILLING_DONE]);

      const before = yield* coldLaunch(directory, service);
      assert.deepEqual(yield* before.call("TASKS_SETTLED_PAGE", SETTLED_PAGE), {});
      yield* before.settled;
      assert.deepEqual(before.names(), ["Billing export", "Teammate invitations"]);
      yield* before.quit;

      service.tasks = [OPEN_TASK, AUDIT_DONE];
      service.settledPageFails = true;

      const after = yield* coldLaunch(directory, service);
      const unanswered = { failure: TASK_CALL_FAILURE.UNANSWERED };
      assert.deepEqual(yield* after.call("TASKS_SETTLED_PAGE", SETTLED_PAGE), unanswered);
      yield* after.settled;
      assert.deepEqual(after.names(), ["Billing export", "Teammate invitations"]);

      service.settledPageFails = false;
      assert.deepEqual(yield* after.call("TASKS_SETTLED_PAGE", SETTLED_PAGE), {});
      yield* after.settled;
      assert.deepEqual(after.names(), ["Audit log", "Teammate invitations"]);
      yield* after.quit;
    }).pipe(Effect.provide(platform)),
);

const BILLING_AGENT = { ...agentListRow(BILLING, 25), id: "7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e" };

it.effect.each(
  PLATFORMS.flatMap(([platformLabel, platform]) =>
    (
      [
        ["a pinned tab holds it", BILLING],
        ["a link to an agent of it holds it", BILLING_AGENT.id],
      ] as const
    ).map(([holdLabel, held]) => [holdLabel, platformLabel, held, platform] as const),
  ),
)(
  "a settled task opened outside the list draws its name at once as %s after a relaunch, before its read answers, and is let go once that read finds the reader can no longer reach it, %s",
  ([, , held, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-cold-");
      const service = fakeService([OPEN_TASK, BILLING_DONE]);
      service.taskRowAgents = [BILLING_AGENT];

      const before = yield* coldLaunch(directory, service);
      yield* before.call("TASKS_LOAD", { taskId: BILLING });
      yield* before.settled;
      assert.deepEqual(before.names(), ["Billing export", "Teammate invitations"]);
      yield* before.quit;

      service.tasks = [OPEN_TASK];
      service.taskRowAgents = [];
      const answers = yield* Deferred.make<void>();
      service.taskRowsAnswered.set(BILLING, Deferred.await(answers));
      const reads = () => service.reads.filter((read) => read === `task-rows:${BILLING}`).length;
      const readBefore = reads();
      const after = yield* coldLaunch(directory, service);
      assert.deepEqual(after.names(), ["Teammate invitations"], "no window holds it yet");
      assert.equal(reads(), readBefore, "a kept task no window holds is not read");

      yield* after.call("TASKS_LOAD", { taskId: held });
      assert.deepEqual(after.names(), ["Billing export", "Teammate invitations"]);

      yield* Deferred.succeed(answers, undefined);
      yield* after.settled;
      assert.equal(reads(), readBefore + 1, "it is read again by its own id");
      assert.deepEqual(after.names(), ["Teammate invitations"]);
      yield* after.quit;

      const again = yield* coldLaunch(directory, service);
      const unanswered = yield* Deferred.make<void>();
      service.taskRowsAnswered.set(BILLING, Deferred.await(unanswered));
      yield* again.call("TASKS_LOAD", { taskId: held });
      assert.deepEqual(again.names(), ["Teammate invitations"], "nothing of it is kept");
      yield* Deferred.succeed(unanswered, undefined);
      yield* again.settled;
      yield* again.quit;
    }).pipe(Effect.provide(platform)),
);

const DAMAGED_STORES = [
  {
    store: "is missing",
    damaged: (fileSystem: FileSystem.FileSystem, file: string) => fileSystem.remove(file),
  },
  {
    store: "is no database",
    damaged: (fileSystem: FileSystem.FileSystem, file: string) =>
      fileSystem.writeFileString(file, "not a database".repeat(100)),
  },
];

it.effect.each(DAMAGED_STORES)(
  "a relaunch whose collections.sqlite $store draws the tasks the service answers",
  ({ damaged }) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-damaged-");
      const service = fakeService([OPEN_TASK, BILLING_DONE]);
      yield* (yield* coldLaunch(directory, service)).quit;

      const fileSystem = yield* FileSystem.FileSystem;
      const files = yield* fileSystem.readDirectory(directory, { recursive: true });
      const store = files.find((file) => file.endsWith("collections.sqlite"));
      assert.ok(store !== undefined);
      yield* damaged(fileSystem, `${directory}/${store}`);

      const after = yield* coldLaunch(directory, service);
      assert.deepEqual(after.names(), ["Teammate invitations"]);
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

function setAsks(service: FakeService, read: string, id: string) {
  return service.syncAsks
    .filter((ask) => ask.read === read && ask.id === id)
    .map((ask) => ask.sync);
}

function followedLaunch(service: FakeService, held: readonly string[]) {
  return Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("tasks-followed-");
    const launch = yield* coldLaunch(directory, service);
    yield* Effect.forEach(held, launch.holdDescription, { discard: true });
    yield* launch.settled;

    return launch;
  });
}

const BLOCKED_BILLING = { ...BILLING_DONE, blockedBy: [AUDIT_DONE.id] };

it.effect(
  "a settled task held open outside the list redraws a rename and lets go a relation from deltas past the cursor of the read that drew it",
  () =>
    Effect.gen(function* () {
      const service = fakeService([OPEN_TASK, BLOCKED_BILLING, AUDIT_DONE]);
      service.taskRowAgents = [BILLING_AGENT];
      const launch = yield* followedLaunch(service, [BILLING]);
      assert.deepEqual(launch.names(), ["Audit log", "Billing export", "Teammate invitations"]);

      service.tasks = [OPEN_TASK, { ...BILLING_DONE, name: "Billing export, monthly" }, AUDIT_DONE];
      service.setsMoved();
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Billing export, monthly", "Teammate invitations"]);
      assert.deepEqual(
        launch.last()?.taskAgents?.map((each) => each.id),
        [BILLING_AGENT.id],
        "a delta keeps the agents it does not name",
      );
      assert.deepEqual(
        setAsks(service, TASK_ROWS_READ.name, BILLING),
        ["", "0", "1"],
        "the opening read is the only whole one",
      );
      yield* launch.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a Done task stays while touched at the window the service answers, leaves with its agents once the window moves past it, and still opens",
  () =>
    Effect.gen(function* () {
      const service = fakeService([OPEN_TASK, BILLING_DONE, AUDIT_DONE]);
      service.taskRowAgents = [BILLING_AGENT];
      let liveSince = BILLING_DONE.updatedAt;
      const { listLive } = service;
      service.listLive = (userId, sync) =>
        Effect.map(listLive(userId, sync), (answer) => Object.assign({}, answer, { liveSince }));
      const launch = yield* followedLaunch(service, []);
      const agentIds = () => launch.last()?.taskAgents?.map((each) => each.id) ?? [];

      yield* launch.listed([BILLING_AGENT]);
      assert.deepEqual(launch.names(), ["Audit log", "Billing export", "Teammate invitations"]);
      assert.deepEqual(agentIds(), [BILLING_AGENT.id]);

      liveSince = BILLING_DONE.updatedAt + 1;
      yield* launch.listed([BILLING_AGENT]);
      assert.deepEqual(launch.names(), ["Audit log", "Teammate invitations"]);
      assert.deepEqual(agentIds(), []);

      yield* launch.holdDescription(BILLING);
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Audit log", "Billing export", "Teammate invitations"]);
      assert.deepEqual(agentIds(), [BILLING_AGENT.id]);
      yield* launch.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect("a followed task's read asks whole again after a failed ask", () =>
  Effect.gen(function* () {
    const service = fakeService([OPEN_TASK, BILLING_DONE]);
    const launch = yield* followedLaunch(service, [BILLING]);

    service.taskRowsFail = true;
    service.setsMoved();
    yield* launch.settled;
    service.taskRowsFail = false;
    yield* TestClock.adjust(Duration.minutes(1));
    yield* launch.settled;

    assert.deepEqual(setAsks(service, TASK_ROWS_READ.name, BILLING), ["", "0", "", "1"]);
    yield* launch.quit;
  }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect("a followed task the service no longer answers past a refused cursor leaves", () =>
  Effect.gen(function* () {
    const service = fakeService([OPEN_TASK, BILLING_DONE]);
    const launch = yield* followedLaunch(service, [BILLING]);

    service.cursorRefused = true;
    service.tasks = [OPEN_TASK];
    service.setsMoved();
    yield* launch.settled;

    assert.deepEqual(launch.names(), ["Teammate invitations"]);
    yield* launch.quit;
  }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "an agent one followed read answers gone without ever holding it stays with the task another read holds",
  () =>
    Effect.gen(function* () {
      const service = fakeService([OPEN_TASK, BILLING_DONE, AUDIT_DONE]);
      service.taskRowAgents = [BILLING_AGENT];
      const launch = yield* followedLaunch(service, [BILLING, AUDIT_DONE.id]);

      service.strayGone = {
        read: TASK_ROWS_READ.name,
        id: AUDIT_DONE.id,
        gone: [BILLING_AGENT.id],
      };
      service.tasks = [OPEN_TASK, BILLING_DONE, { ...AUDIT_DONE, name: "Audit trail" }];
      service.setsMoved();
      yield* launch.settled;

      assert.deepEqual(launch.names(), ["Audit trail", "Billing export", "Teammate invitations"]);
      assert.deepEqual(
        launch.last()?.taskAgents?.map((each) => each.id),
        [BILLING_AGENT.id],
      );
      yield* launch.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a followed read's older answer that lands late does not undo a task another follow already drew newer",
  () =>
    Effect.gen(function* () {
      const blocks = { ...AUDIT_DONE, blocks: [BILLING] };
      const service = fakeService([OPEN_TASK, BILLING_DONE, blocks]);
      const launch = yield* followedLaunch(service, [BILLING, AUDIT_DONE.id]);
      const late = yield* Deferred.make<void>();
      service.setsDelayed = {
        read: TASK_RELATIONS_READ.name,
        id: AUDIT_DONE.id,
        until: Deferred.await(late),
      };

      service.tasks = [OPEN_TASK, { ...BILLING_DONE, name: "Billing export, weekly" }, blocks];
      service.setsMoved();
      yield* launch.settled;
      service.tasks = [OPEN_TASK, { ...BILLING_DONE, name: "Billing export, monthly" }, blocks];
      service.setsMoved();
      yield* launch.settled;
      service.setsDelayed = {
        read: TASK_RELATIONS_READ.name,
        id: AUDIT_DONE.id,
        until: Effect.never,
      };
      yield* Deferred.succeed(late, undefined);
      yield* launch.settled;

      assert.deepEqual(launch.names(), [
        "Audit log",
        "Billing export, monthly",
        "Teammate invitations",
      ]);
      yield* launch.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect("a task held open that the service could not show at first is drawn once it can", () =>
  Effect.gen(function* () {
    const service = fakeService([OPEN_TASK]);
    const launch = yield* followedLaunch(service, [BILLING]);
    assert.deepEqual(launch.names(), ["Teammate invitations"]);

    service.tasks = [OPEN_TASK, BILLING_DONE];
    service.setsMoved();
    yield* launch.settled;

    assert.deepEqual(launch.names(), ["Billing export", "Teammate invitations"]);
    yield* launch.quit;
  }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect("a task held open that leaves the list goes on following its own rows", () =>
  Effect.gen(function* () {
    const service = fakeService([OPEN_TASK]);
    const launch = yield* followedLaunch(service, [INVITES]);
    const settled = { ...OPEN_TASK, status: TASK_STATUS.DONE };

    service.tasks = [];
    yield* launch.listed();
    service.tasks = [settled];
    yield* launch.settled;
    service.tasks = [{ ...settled, name: "Teammate invitations, resent" }];
    service.setsMoved();
    yield* launch.settled;

    assert.deepEqual(launch.names(), ["Teammate invitations, resent"]);
    yield* launch.quit;
  }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a task held open outside the list draws its kept rows at once after a relaunch while its whole read runs, then follows from that read's cursor",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-followed-relaunch-");
      const service = fakeService([OPEN_TASK, BILLING_DONE]);
      const rows = () => setAsks(service, TASK_ROWS_READ.name, BILLING);

      const before = yield* coldLaunch(directory, service);
      yield* before.holdDescription(BILLING);
      yield* before.settled;
      yield* before.quit;

      const answers = yield* Deferred.make<void>();
      service.taskRowsAnswered.set(BILLING, Deferred.await(answers));
      const asked = rows().length;
      const after = yield* coldLaunch(directory, service);
      yield* after.holdDescription(BILLING);
      yield* after.settled;
      assert.deepEqual(after.names(), ["Billing export", "Teammate invitations"]);
      assert.deepEqual(rows().slice(asked), [""], "the relaunch asks once, whole");

      yield* Deferred.succeed(answers, undefined);
      yield* after.settled;
      assert.deepEqual(rows().slice(asked), ["", "0"]);
      yield* after.quit;
    }).pipe(Effect.provide(SYNCED_PLATFORM)),
);

it.effect.each(PLATFORMS)(
  "a person's page read again without a settled task of theirs lets it go from the device, but keeps one another read still holds, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-cold-");
      const grace = { userId: "grace-user", name: "Grace" };
      const billing = { ...BILLING_DONE, assignee: grace };
      const audit = { ...AUDIT_DONE, assignee: grace };
      const blocked = { ...OPEN_TASK, blockedBy: [audit.id] };
      const service = fakeService([blocked, billing, audit]);
      const launch = yield* coldLaunch(directory, service);
      const page = { workspaceId: blocked.workspaceId, personId: grace.userId };
      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(page);
      yield* launch.call("TASKS_RELATIONS_READ", { taskId: blocked.id });
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Audit log", "Billing export", "Teammate invitations"]);

      const { assignee: _reassigned, ...unassigned } = audit;
      service.tasks = [blocked, unassigned];
      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.retry(page);
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Audit log", "Teammate invitations"]);
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

const settledAsks = (service: FakeService) =>
  setAsks(service, TASK_PAGE_READ.name, SETTLED_PAGE.workspaceId);

function finishedRun(count: number, from = 0) {
  return Array.from({ length: count }, (_, index) => from + index).map((at) => ({
    ...task(
      `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`,
      `Finished ${at}`,
      "# Finished",
      100 + at,
    ),
    status: TASK_STATUS.DONE,
  }));
}

const followedPoll = (launch: { readonly settled: Effect.Effect<void> }) =>
  Effect.gen(function* () {
    yield* launch.settled;
    yield* TestClock.adjust(Duration.seconds(1));
    yield* launch.settled;
  });

it.effect(
  "a settled task deleted elsewhere leaves the section from a delta, the run refills from the next page, and a press from before the refill goes on from the run's end",
  () =>
    Effect.gen(function* () {
      const finished = finishedRun(SETTLED_PAGE_SIZE + 2);
      const service = fakeService([OPEN_TASK, ...finished]);
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_SETTLED_FOLLOW.hold(SETTLED_PAGE);
      const first = yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE);
      yield* launch.settled;
      assert.ok(launch.names()?.includes("Finished 51"));
      assert.ok(!launch.names()?.includes("Finished 1"));

      service.tasks = [OPEN_TASK, ...finished.slice(0, -1)];
      service.setsMoved();
      yield* followedPoll(launch);
      assert.ok(!launch.names()?.includes("Finished 51"));
      assert.ok(launch.names()?.includes("Finished 1"));
      assert.ok(!launch.names()?.includes("Finished 0"));
      assert.deepEqual(settledAsks(service), ["", "0", "", "1"]);

      assert.ok("next" in first && first.next !== undefined);
      yield* launch.call("TASKS_SETTLED_PAGE", { ...SETTLED_PAGE, before: first.next });
      yield* launch.settled;
      const [oldest, ...rest] = finished.slice(0, -1);
      assert.ok(oldest !== undefined);
      service.tasks = [OPEN_TASK, { ...oldest, name: "Finished 0, renamed" }, ...rest];
      service.setsMoved();
      yield* followedPoll(launch);
      assert.ok(launch.names()?.includes("Finished 0, renamed"));
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a settled run whose refill fails reads whole again once the service answers, though no task moves",
  () =>
    Effect.gen(function* () {
      const finished = finishedRun(SETTLED_PAGE_SIZE + 2);
      const service = fakeService([OPEN_TASK, ...finished]);
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_SETTLED_FOLLOW.hold(SETTLED_PAGE);
      yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE);
      yield* launch.settled;

      service.settledPageFails = true;
      service.tasks = [OPEN_TASK, ...finished.slice(0, -1)];
      service.setsMoved();
      yield* followedPoll(launch);
      assert.ok(!launch.names()?.includes("Finished 51"));
      assert.ok(!launch.names()?.includes("Finished 1"));

      service.settledPageFails = false;
      yield* TestClock.adjust(Duration.seconds(10));
      yield* launch.settled;
      assert.ok(launch.names()?.includes("Finished 1"));
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a press from below a settled run read again shorter goes on from the run's end, so a task between them stays followed",
  () =>
    Effect.gen(function* () {
      const finished = finishedRun(SETTLED_PAGE_SIZE + 2);
      const later = finishedRun(4 * SETTLED_PAGE_SIZE, SETTLED_PAGE_SIZE + 2);
      const service = fakeService([OPEN_TASK, ...finished]);
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_SETTLED_FOLLOW.hold(SETTLED_PAGE);
      const first = yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE);
      yield* launch.settled;

      service.tasks = [OPEN_TASK, ...finished, ...later];
      service.setsMoved();
      yield* followedPoll(launch);
      service.tasks = [OPEN_TASK, ...finished, ...later.slice(0, -1)];
      service.setsMoved();
      yield* followedPoll(launch);

      assert.ok("next" in first && first.next !== undefined);

      const pressed = yield* launch.call("TASKS_SETTLED_PAGE", {
        ...SETTLED_PAGE,
        before: first.next,
      });

      assert.ok("next" in pressed && pressed.next !== undefined);
      yield* launch.call("TASKS_SETTLED_PAGE", { ...SETTLED_PAGE, before: pressed.next });
      yield* launch.settled;

      const renamed = finished.map((each) =>
        each.name === "Finished 10" ? { ...each, name: "Finished 10, renamed" } : each,
      );

      service.tasks = [OPEN_TASK, ...renamed, ...later.slice(0, -1)];
      service.setsMoved();
      yield* followedPoll(launch);
      assert.ok(launch.names()?.includes("Finished 10, renamed"));
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a settled task deleted while an older page is read stays out of the run kept for a relaunch",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-settled-");
      const finished = finishedRun(SETTLED_PAGE_SIZE + 2);
      const service = fakeService([OPEN_TASK, ...finished]);
      const before = yield* coldLaunch(directory, service);
      yield* before.tasks.acts.TASKS_SETTLED_FOLLOW.hold(SETTLED_PAGE);
      const first = yield* before.call("TASKS_SETTLED_PAGE", SETTLED_PAGE);
      yield* before.settled;
      assert.ok("next" in first && first.next !== undefined);

      const late = yield* Deferred.make<void>();

      service.setsDelayed = {
        read: TASK_PAGE_READ.name,
        id: SETTLED_PAGE.workspaceId,
        until: Deferred.await(late),
      };

      const pressed = yield* Effect.forkChild(
        before.call("TASKS_SETTLED_PAGE", { ...SETTLED_PAGE, before: first.next }),
      );

      yield* before.settled;
      service.tasks = [OPEN_TASK, ...finished.slice(0, -1)];
      service.setsMoved();
      yield* followedPoll(before);
      yield* Deferred.succeed(late, undefined);
      yield* Fiber.join(pressed);
      yield* followedPoll(before);
      yield* before.quit;

      service.settledPageFails = true;
      const after = yield* coldLaunch(directory, service);
      yield* after.call("TASKS_SETTLED_PAGE", SETTLED_PAGE);
      yield* after.settled;
      assert.ok(after.names()?.includes("Finished 50"));
      assert.ok(!after.names()?.includes("Finished 51"));
      yield* after.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect.each([
  [
    "fails",
    (service: FakeService) => {
      service.taskRowsFail = true;
    },
  ],
  [
    "refuses its cursor",
    (service: FakeService) => {
      service.cursorRefused = true;
    },
  ],
] as const)(
  "a settled run whose cursor read %s reads the run whole and lets go of a task deleted since",
  ([, breaks]) =>
    Effect.gen(function* () {
      const service = fakeService([OPEN_TASK, BILLING_DONE, AUDIT_DONE]);
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_SETTLED_FOLLOW.hold(SETTLED_PAGE);
      yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE);
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Audit log", "Billing export", "Teammate invitations"]);

      breaks(service);
      service.tasks = [OPEN_TASK, BILLING_DONE];
      service.setsMoved();
      yield* launch.settled;
      service.taskRowsFail = false;
      yield* TestClock.adjust(Duration.minutes(1));
      yield* launch.settled;

      assert.deepEqual(launch.names(), ["Billing export", "Teammate invitations"]);
      assert.deepEqual(settledAsks(service).slice(0, 3), ["", "0", ""]);
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a settled section opened again draws its kept run at once with no page read, and catches up from its cursor by a delta",
  () =>
    Effect.gen(function* () {
      const service = fakeService([OPEN_TASK, BILLING_DONE]);
      const launch = yield* followedLaunch(service, []);
      const shown = yield* Scope.make();
      yield* Scope.provide(shown)(launch.tasks.acts.TASKS_SETTLED_FOLLOW.hold(SETTLED_PAGE));
      yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE);
      yield* launch.settled;
      yield* Scope.close(shown, Exit.void);
      yield* launch.settled;

      service.tasks = [OPEN_TASK, { ...BILLING_DONE, name: "Billing export, monthly" }, AUDIT_DONE];
      service.setsMoved();
      const late = yield* Deferred.make<void>();

      service.setsDelayed = {
        read: TASK_PAGE_READ.name,
        id: SETTLED_PAGE.workspaceId,
        until: Deferred.await(late),
      };

      yield* launch.tasks.acts.TASKS_SETTLED_FOLLOW.hold(SETTLED_PAGE);
      assert.deepEqual(yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE), {});
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Billing export", "Teammate invitations"]);

      yield* Deferred.succeed(late, undefined);
      yield* launch.settled;
      assert.deepEqual(launch.names(), [
        "Audit log",
        "Billing export, monthly",
        "Teammate invitations",
      ]);
      assert.deepEqual(settledAsks(service), ["", "0", "0", "1"]);
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

const GRACE_PERSON = { userId: "grace-user", name: "Grace" };

const GRACE_PAGE = { workspaceId: OPEN_TASK.workspaceId, personId: GRACE_PERSON.userId };

const personAsks = (service: FakeService) =>
  setAsks(service, LIVE_READ.PERSON_PAGE, GRACE_PERSON.userId);

function gracesSettled(count: number) {
  return Array.from({ length: count }, (_, at) => ({
    ...task(`00000000-0000-4000-8000-00000000000${at}`, `Settled ${at}`, "# Settled", 40 + at),
    status: TASK_STATUS.DONE,
    assignee: GRACE_PERSON,
  }));
}

it.effect(
  "a task reassigned away from a person leaves their page from a delta past the page's cursor, with no whole read",
  () =>
    Effect.gen(function* () {
      const billing = { ...BILLING_DONE, assignee: GRACE_PERSON };
      const audit = { ...AUDIT_DONE, assignee: GRACE_PERSON };
      const service = fakeService([OPEN_TASK, billing, audit]);
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Audit log", "Billing export", "Teammate invitations"]);

      const { assignee: _reassigned, ...unassigned } = audit;
      service.tasks = [OPEN_TASK, billing, unassigned];
      service.setsMoved();
      yield* launch.settled;

      yield* TestClock.adjust(Duration.seconds(1));
      yield* launch.settled;

      assert.deepEqual(launch.names(), ["Billing export", "Teammate invitations"]);
      assert.deepEqual(personAsks(service), ["", "0", "1"]);
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a person's page left short of its bound by a task reassigned away reads whole and draws the next of their tasks",
  () =>
    Effect.gen(function* () {
      const settled = gracesSettled(PERSON_PAGE_TASKS + 1);
      const service = fakeService([OPEN_TASK, ...settled]);
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
      yield* launch.settled;
      assert.ok(!launch.names()?.includes("Settled 0"));

      const [oldest, ...newer] = settled;
      const [newest, ...rest] = newer.toReversed();
      assert.ok(oldest !== undefined && newest !== undefined);
      const { assignee: _reassigned, ...unassigned } = newest;
      service.tasks = [OPEN_TASK, unassigned, ...rest, oldest];
      service.setsMoved();
      yield* launch.settled;

      yield* TestClock.adjust(Duration.seconds(1));
      yield* launch.settled;
      assert.ok(launch.names()?.includes("Settled 0"));
      assert.deepEqual(personAsks(service), ["", "0", "", "1"]);
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a task newly assigned to a person past their page's bound takes the place of their oldest, which leaves the device",
  () =>
    Effect.gen(function* () {
      const settled = gracesSettled(PERSON_PAGE_TASKS);
      const service = fakeService([OPEN_TASK, ...settled]);
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
      yield* launch.settled;
      assert.ok(launch.names()?.includes("Settled 0"));

      service.tasks = [
        OPEN_TASK,
        ...settled,
        { ...BILLING_DONE, assignee: GRACE_PERSON, updatedAt: 90 },
      ];
      service.setsMoved();
      yield* launch.settled;

      assert.ok(launch.names()?.includes("Billing export"));
      assert.ok(!launch.names()?.includes("Settled 0"));
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect("a person's page opened again catches up from its cursor with no whole read", () =>
  Effect.gen(function* () {
    const billing = { ...BILLING_DONE, assignee: GRACE_PERSON };
    const audit = { ...AUDIT_DONE, assignee: GRACE_PERSON };
    const service = fakeService([OPEN_TASK, billing, audit]);
    const launch = yield* followedLaunch(service, []);
    yield* Effect.scoped(
      Effect.andThen(launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE), launch.settled),
    );

    const { assignee: _reassigned, ...unassigned } = audit;
    service.tasks = [OPEN_TASK, billing, unassigned];
    service.setsMoved();
    yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
    yield* launch.settled;
    yield* TestClock.adjust(Duration.seconds(1));
    yield* launch.settled;

    assert.deepEqual(launch.names(), ["Billing export", "Teammate invitations"]);
    assert.deepEqual(personAsks(service), ["", "0", "0", "1"]);
    yield* launch.quit;
  }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

const graceAgent = (taskId: string, at: number) => ({
  ...agentListRow(taskId, at),
  id: `00000000-0000-4000-9000-00000000000${at % 10}`,
  starterId: GRACE_PERSON.userId,
});

const graceCounts = (launch: { readonly pushed: readonly (readonly [unknown, unknown])[] }) => {
  const pages = toldLast(launch, LIVE_READ.PERSON_PAGE);

  return pages?.[GRACE_PAGE.workspaceId]?.[GRACE_PAGE.personId]?.rows?.counts;
};

it.effect(
  "a person's page that loses one of its newest assigned tasks reads whole for the next even when an older one is held through an agent",
  () =>
    Effect.gen(function* () {
      const settled = gracesSettled(PERSON_PAGE_TASKS + 2);
      const [oldest, sixth, fifth] = settled;
      assert.ok(oldest !== undefined && sixth !== undefined && fifth !== undefined);
      const service = fakeService([OPEN_TASK, ...settled]);
      service.taskRowAgents = [graceAgent(oldest.id, 31)];
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
      yield* launch.settled;
      assert.ok(!launch.names()?.includes(sixth.name));

      const { assignee: _reassigned, ...unassigned } = fifth;
      service.tasks = [OPEN_TASK, ...settled.map((each) => (each === fifth ? unassigned : each))];
      service.setsMoved();
      yield* launch.settled;
      yield* TestClock.adjust(Duration.seconds(1));
      yield* launch.settled;

      assert.ok(launch.names()?.includes(sixth.name));
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect("an agent that moves on a task past a person's page's bound stays off the device", () =>
  Effect.gen(function* () {
    const settled = gracesSettled(PERSON_PAGE_TASKS + 1);
    const [oldest] = settled;
    assert.ok(oldest !== undefined);
    const agent = { ...agentListRow(oldest.id, 31), id: BILLING_AGENT.id };
    const service = fakeService([OPEN_TASK, ...settled]);
    service.taskRowAgents = [agent];
    const launch = yield* followedLaunch(service, []);
    yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
    yield* launch.settled;

    service.taskRowAgents = [{ ...agent, title: "Renamed elsewhere" }];
    service.setsMoved();
    yield* launch.settled;

    assert.deepEqual(launch.last()?.taskAgents ?? [], []);
    yield* launch.quit;
  }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a person's page counting an agent the reader cannot see follows a delta without reading whole",
  () =>
    Effect.gen(function* () {
      const billing = { ...BILLING_DONE, assignee: GRACE_PERSON };
      const service = fakeService([OPEN_TASK, billing]);
      service.personHiddenAgents = 1;
      const launch = yield* followedLaunch(service, []);
      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
      yield* launch.settled;

      service.tasks = [OPEN_TASK, { ...billing, name: "Billing export, monthly" }];
      service.setsMoved();
      yield* launch.settled;
      yield* TestClock.adjust(Duration.seconds(1));
      yield* launch.settled;

      assert.deepEqual(personAsks(service), ["", "0", "1"]);
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect("a person's page closed while short reads whole when opened again", () =>
  Effect.gen(function* () {
    const settled = gracesSettled(PERSON_PAGE_TASKS + 1);
    const [oldest] = settled;
    const newest = settled.at(-1);
    assert.ok(oldest !== undefined && newest !== undefined);
    const service = fakeService([OPEN_TASK, ...settled]);
    const launch = yield* followedLaunch(service, []);

    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
        yield* launch.settled;
        const { assignee: _reassigned, ...unassigned } = newest;
        service.tasks = [
          OPEN_TASK,
          ...settled.map((each) => (each === newest ? unassigned : each)),
        ];
        service.setsMoved();
        yield* launch.settled;
      }),
    );

    yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
    yield* launch.settled;

    assert.ok(launch.names()?.includes(oldest.name));
    yield* launch.quit;
  }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect(
  "a person's page opened again after its counts were let go reads whole and draws them",
  () =>
    Effect.gen(function* () {
      const service = fakeService([OPEN_TASK, { ...BILLING_DONE, assignee: GRACE_PERSON }]);
      const launch = yield* followedLaunch(service, []);

      const opened = (personId: string) =>
        Effect.scoped(
          Effect.andThen(
            launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold({ ...GRACE_PAGE, personId }),
            launch.settled,
          ),
        );

      yield* opened(GRACE_PAGE.personId);
      yield* Effect.forEach(
        Array.from({ length: 32 }, (_, at) => `teammate-${at}`),
        opened,
        { discard: true },
      );
      assert.equal(graceCounts(launch), undefined);

      yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
      yield* launch.settled;

      assert.deepEqual(graceCounts(launch), { assigned: 1, created: 0, agents: 0 });
      yield* launch.quit;
    }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect("a person's page whose cursor read fails asks whole next", () =>
  Effect.gen(function* () {
    const billing = { ...BILLING_DONE, assignee: GRACE_PERSON };
    const service = fakeService([OPEN_TASK, billing]);
    const launch = yield* followedLaunch(service, []);
    yield* launch.tasks.acts.TASKS_PERSON_PAGE_FOLLOW.hold(GRACE_PAGE);
    yield* launch.settled;

    service.taskRowsFail = true;
    service.setsMoved();
    yield* launch.settled;
    service.taskRowsFail = false;
    yield* TestClock.adjust(Duration.seconds(10));
    yield* launch.settled;

    assert.deepEqual(personAsks(service), ["", "0", "", "1"]);
    yield* launch.quit;
  }).pipe(Effect.scoped, Effect.provide(SYNCED_PLATFORM)),
);

it.effect.each(PLATFORMS)(
  "a settled task its own read also holds leaves the device once the settled page read again no longer carries it and the reader can no longer reach it, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-cold-");
      const service = fakeService([OPEN_TASK, BILLING_DONE]);
      const launch = yield* coldLaunch(directory, service);
      yield* launch.call("TASKS_LOAD", { taskId: BILLING });
      yield* launch.settled;
      assert.deepEqual(yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE), {});
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Billing export", "Teammate invitations"]);

      service.tasks = [OPEN_TASK];
      assert.deepEqual(yield* launch.call("TASKS_SETTLED_PAGE", SETTLED_PAGE), {});
      yield* launch.settled;
      assert.deepEqual(launch.names(), ["Teammate invitations"]);
      yield* launch.quit;
    }).pipe(Effect.provide(platform)),
);

const heldRestore = (directory: string, service: FakeService, key: string) =>
  Effect.gen(function* () {
    const arrived = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    restoreGate = { arrive: arrived.resolve, released: released.promise, key };
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        restoreGate = undefined;
        released.resolve();
      }),
    );
    service.listLive = () => Effect.never;
    const quit = yield* Scope.make();
    const { pool } = yield* Scope.provide(quit)(launchedOver(directory, "cold-key"));
    const launch = yield* Scope.provide(quit)(subject(service, { pool }));

    const opened = (taskId: string) =>
      Effect.gen(function* () {
        const opening = yield* Effect.forkChild(launch.call("TASKS_LOAD", { taskId }));
        yield* Effect.promise(() => arrived.promise);
        released.resolve();
        yield* Fiber.join(opening);
        yield* launch.settled;

        return launch.last()?.tasks.map((each) => each.name);
      });

    return { opened, quit: Scope.close(quit, Exit.void) };
  });

it.effect(
  "a settled task kept from before opens from the device while the list and the task's own read are unanswered, once the kept settled tasks restore",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-cold-");
      const service = fakeService([OPEN_TASK, BILLING_DONE]);

      const before = yield* coldLaunch(directory, service);
      yield* before.call("TASKS_LOAD", { taskId: BILLING });
      yield* before.settled;
      yield* before.quit;

      service.taskRowsFail = true;
      const after = yield* heldRestore(directory, service, BILLING);
      assert.ok((yield* after.opened(BILLING))?.includes("Billing export"));
      yield* after.quit;
    }).pipe(Effect.provide(RESTORES_HELD_PLATFORM)),
);

it.effect.each(PLATFORMS)(
  "a mark of a settled task opened outside the list stands down once the service takes it, since the list's follow never answers that task, %s",
  ([, platform]) =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("tasks-cold-");
      const service = fakeService([OPEN_TASK, BILLING_DONE]);
      const launch = yield* coldLaunch(directory, service);
      service.live.list.set({}, ["41"]);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* launch.call("TASKS_LOAD", { taskId: BILLING });
      yield* launch.settled;
      service.markTxid = "42";

      yield* launch.call("TASKS_MARK_READ", { taskId: BILLING, readMark: READ_MARK.READ });
      yield* launch.settled;

      assert.equal(launch.pool.standing(PLAN)?.pending.has(BILLING), false);
      yield* launch.quit;
    }).pipe(Effect.provide(platform)),
);

function versionOf(seq: number, body: string) {
  return { seq, description: { body, assumptions: [] }, previous: null };
}

function historyLaunch(service: FakeService, held: HeldKeptStore) {
  return Effect.gen(function* () {
    const harness = yield* subject(service, { held });
    yield* harness.call("TASKS_REFRESH", undefined);
    yield* harness.listed();
    yield* harness.follow("TASKS_HISTORY_FOLLOW", { taskId: INVITES });
    yield* followSettled;

    const version = (seq: number) =>
      Effect.map(harness.call("TASKS_REVISION", { taskId: INVITES, seq }), (answer) =>
        "revision" in answer ? answer.revision.description.body : undefined,
      );

    return { ...harness, version };
  });
}

it.effect(
  "a restore the service has not answered draws the kept version on the open description from the press, and the body before it once it fails",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const history = polledLive<"revisions", HistoryRefusal>(["revisions"]);
      service.historyLives[INVITES] = history;

      const pool = yield* entityPool({
        mintKey: () => "restore-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const harness = yield* subject(service, { held: memoryKept(), pool });
      yield* harness.call("TASKS_REFRESH", undefined);
      yield* harness.listed();
      yield* harness.follow("TASKS_HISTORY_FOLLOW", { taskId: INVITES });
      yield* followSettled;
      yield* answered(() => history.set({ revisions: [historyRow(1, 1_000)] }));
      service.revisions[1] = versionOf(1, "# Invites\n\nAnyone invites.");
      yield* harness.call("TASKS_REVISION", { taskId: INVITES, seq: 1 });
      yield* harness.openTask(INVITES);
      yield* followSettled;
      service.editUntaken = TASK_CALL_FAILURE.UNANSWERED;

      const answers = yield* Deferred.make<void>();
      service.editAnswered = Deferred.await(answers);

      const restoring = yield* Effect.forkChild(
        harness.call("TASKS_RESTORE", { taskId: INVITES, seq: 1 }),
      );

      yield* followSettled;

      assert.equal(harness.description(INVITES)?.description.body, "# Invites\n\nAnyone invites.");
      yield* Deferred.succeed(answers, undefined);
      assert.deepEqual(yield* Fiber.join(restoring), { restored: false });
      yield* followSettled;
      assert.equal(harness.description(INVITES)?.description.body, "# Invites");
    }),
);

const TIMED_OUT = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, status: 504 };

const HISTORY_TIMED_OUT: HistoryRefusal = {
  failure: TASK_CALL_FAILURE.UNANSWERED,
  cause: TIMED_OUT,
};

it.effect.each([
  [
    "refused as not found says so",
    NOT_FOUND_LIVE,
    { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: TASK_CALL_FAILURE.NOT_FOUND },
  ],
  ["left unanswered says why the service did not answer", HISTORY_TIMED_OUT, TIMED_OUT],
] as const)("a task's history %s, for the failure it draws", ([, failure, cause]) =>
  Effect.gen(function* () {
    const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
    const history = polledLive<"revisions", HistoryRefusal>(["revisions"]);
    history.refuse(failure);
    service.historyLives[INVITES] = history;
    const launch = yield* historyLaunch(service, memoryKept());
    const drawn = toldLast(launch, LIVE_READ.HISTORY)?.[INVITES];

    assert.deepEqual({ failed: drawn?.failed, cause: drawn?.cause }, { failed: true, cause });
  }),
);

it.effect(
  "a version read is drawn again from what the device kept only at the very edit it was read at, so a save that rewrote it under the same seq is read from the service",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const history = polledLive<"revisions", HistoryRefusal>(["revisions"]);
      service.historyLives[INVITES] = history;
      const held = memoryKept();
      const launch = yield* historyLaunch(service, held);
      yield* answered(() => history.set({ revisions: [historyRow(1, 1_000)] }));

      service.revisions[1] = versionOf(1, "# Invites");
      assert.equal(yield* launch.version(1), "# Invites");

      delete service.revisions[1];
      assert.equal(yield* launch.version(1), "# Invites");

      service.revisions[1] = versionOf(1, "# Invites, rewritten");
      const [invites] = service.tasks;
      assert.ok(invites !== undefined);
      const rewrite = { actor: DESCRIPTION_ACTOR.DEVELOPER, at: 2_000, duringCall: false };
      service.tasks = [{ ...invites, lastEdit: rewrite }];
      yield* launch.holdDescription(INVITES);
      yield* followSettled;
      assert.equal(yield* launch.version(1), "# Invites, rewritten");

      yield* answered(() => history.set({ revisions: [historyRow(1, 2_000)] }));
      assert.equal(yield* launch.version(1), "# Invites, rewritten");

      delete service.revisions[1];
      history.refuse(NOT_FOUND_LIVE);
      yield* followSettled;
      assert.equal(yield* launch.version(1), undefined);
    }),
);

it.effect(
  "a version kept is drawn only once the service answered the task's history this launch, and a refusal of the history lets it go",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const history = polledLive<"revisions", HistoryRefusal>(["revisions"]);
      service.historyLives[INVITES] = history;
      const held = memoryKept();
      history.set({ revisions: [historyRow(1, 1_000)] });
      service.revisions[1] = versionOf(1, "# Invites");

      const quit = yield* Scope.make();
      const before = yield* historyLaunch(service, held).pipe(Scope.provide(quit));
      yield* followSettled;
      assert.equal(yield* before.version(1), "# Invites");
      yield* TestClock.adjust("11 seconds");
      yield* Scope.close(quit, Exit.void);

      delete service.revisions[1];
      delete service.historyLives[INVITES];
      const kept = held.loaded({ read: "taskRevisions", version: 1, key: INVITES });
      assert.notEqual(yield* kept, undefined, "the version is kept across the launch");
      const after = yield* historyLaunch(service, held);
      assert.equal(yield* after.version(1), undefined, "nothing kept is drawn before an answer");

      history.refuse(NOT_FOUND_LIVE);
      service.historyLives[INVITES] = history;
      yield* TestClock.adjust("1 minute");
      yield* followSettled;
      assert.equal(yield* kept, undefined, "the refusal let the version go");
    }),
);

it.effect(
  "the history's newest page is joined by seq over the older pages the device kept, so the older versions drawn at launch stand",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const history = polledLive<"revisions", HistoryRefusal>(["revisions"]);
      service.historyLives[INVITES] = history;
      const held = memoryKept();
      const page = DESCRIPTION_HISTORY_BOUNDS.PAGE;

      const rows = (from: number, to: number) =>
        Array.from({ length: from - to + 1 }, (_, at) => historyRow(from - at, (from - at) * 10));

      history.set({ revisions: rows(page + 1, 1) });
      service.olderHistory[2] = revisionsOf({ revisions: [historyRow(1, 10)] });

      const quit = yield* Scope.make();
      const before = yield* historyLaunch(service, held).pipe(Scope.provide(quit));
      yield* followSettled;
      yield* before.call("TASKS_REVISIONS", { taskId: INVITES, before: 2 });
      yield* TestClock.adjust("11 seconds");
      yield* Scope.close(quit, Exit.void);

      history.set({ revisions: rows(page + 2, 2) });
      const after = yield* historyLaunch(service, held);
      yield* answered(() => undefined);
      const drawn = toldLast(after, LIVE_READ.HISTORY)?.[INVITES];

      assert.deepEqual(
        drawn?.rows?.revisions.map((line) => line.seq),
        Array.from({ length: page + 2 }, (_, at) => page + 2 - at),
      );
    }),
);
