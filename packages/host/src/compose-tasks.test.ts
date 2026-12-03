import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { HOSTED_API_ERROR } from "@repo/features";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { WRITE_UNTAKEN } from "@repo/features/keyed-write";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  DESCRIPTION_ACTOR,
  TASK_FILE_REFUSAL,
  TASK_PRIORITY,
  TASK_STATUS,
  TASK_TREE_ENTRY,
} from "@repo/features/task-wire";
import {
  HOST_LIVE,
  IDLE_TASKS_VIEW,
  TASK_CALL_FAILURE,
  TASKS_READ,
} from "@repo/features/tasks-view";
import { GATEWAY_METHOD } from "@repo/gateway";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { entityPool } from "@repo/sync";
import { Deferred, Duration, Effect, Exit, Layer, Scope, Stream } from "effect";
import { TestClock } from "effect/testing";
import { type AppRepositoryFiles, type AppState, AT_HEAD, NO_REPOSITORY } from "./app-state.js";
import { HELD_STANDING, taskListStanding } from "./held-read.js";
import { localCopy } from "./local-copy.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { localPlatform, localStore, NO_REFUSED } from "./testing/local-store.js";
import { polledLive } from "./testing/polled-live.js";
import {
  ACME,
  answered,
  BILLING,
  EDITED_AT,
  type FakeService,
  fakeService,
  followSettled,
  INVITES,
  INVITES_TEXT,
  listAnswers,
  NOT_FOUND_LIVE,
  nextPoll,
  PERSONAL,
  planRow,
  type RecordPart,
  rowOfTask,
  subject,
  task,
} from "./testing/tasks-subject.js";

it.effect(
  "a file held at the head is laid whole at the commit the head named, and one held at that commit answers what was first read there after the file moved",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const head = "0123456789abcdef0123456789abcdef01234567";

      const window = {
        path: "src/seats.ts",
        repository: "acme/relay",
        branch: "main",
        commit: head,
        firstLine: 1,
        lineCount: 2,
        lines: ["const seats = 3;", "export { seats };"],
      };

      service.files["src/seats.ts"] = { file: window };
      const { follow, pushed, settled } = yield* subject(service);

      const fileAt = (ref: string) => {
        const told = pushed.findLast(([kind]) => kind === LIVE_READ.REPOSITORY_FILE);

        // SAFETY: the host tells its held files whole as this event's payload.
        return (told?.[1] as AppRepositoryFiles | undefined)?.[INVITES]?.[NO_REPOSITORY]?.[ref]?.[
          "src/seats.ts"
        ];
      };

      const first = {
        text: {
          path: "src/seats.ts",
          repository: "acme/relay",
          branch: head,
          text: "const seats = 3;\nexport { seats };",
        },
        commit: head,
      };

      yield* follow("TASKS_FILE_FOLLOW", { taskId: INVITES, path: "src/seats.ts" });
      yield* settled;
      assert.deepEqual(fileAt(AT_HEAD), { rows: first });

      service.files["src/seats.ts"] = {
        file: { ...window, lines: ["const seats = 4;", "export { seats };"] },
      };
      yield* follow("TASKS_FILE_FOLLOW", { taskId: INVITES, path: "src/seats.ts", ref: head });
      yield* settled;

      assert.deepEqual(fileAt(head), { rows: first });
    }),
);

it.effect(
  "a task moved to a fork whose head stands at the same commit reads the fork's file, never the text kept for the repository before",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const head = "0123456789abcdef0123456789abcdef01234567";

      const windowIn = (repository: string, line: string) => ({
        file: {
          path: "src/seats.ts",
          repository,
          branch: "main",
          commit: head,
          firstLine: 1,
          lineCount: 1,
          lines: [line],
        },
      });

      service.files["src/seats.ts"] = windowIn("acme/relay", "const seats = 3;");
      const { follow, pushed, settled } = yield* subject(service);

      const fileIn = (repository: string) => {
        const told = pushed.findLast(([kind]) => kind === LIVE_READ.REPOSITORY_FILE);

        // SAFETY: the host tells its held files whole as this event's payload.
        return (told?.[1] as AppRepositoryFiles | undefined)?.[INVITES]?.[repository]?.[AT_HEAD]?.[
          "src/seats.ts"
        ];
      };

      yield* follow("TASKS_FILE_FOLLOW", {
        taskId: INVITES,
        repository: "acme/relay",
        path: "src/seats.ts",
      });
      yield* settled;
      service.files["src/seats.ts"] = windowIn("acme/fork", "const seats = 4;");
      yield* follow("TASKS_FILE_FOLLOW", {
        taskId: INVITES,
        repository: "acme/fork",
        path: "src/seats.ts",
      });
      yield* settled;

      assert.deepEqual(fileIn("acme/fork"), {
        rows: {
          text: {
            path: "src/seats.ts",
            repository: "acme/fork",
            branch: head,
            text: "const seats = 4;",
          },
          commit: head,
        },
      });
    }),
);

it.effect(
  "a task's folder is held under the repository the task names, so one named anew is listed afresh, never with the last one's listing; and a folder GitHub did not answer fails, and is listed on Try again",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);

      const listing = (repository: string) => ({
        folder: {
          path: "src",
          repository,
          branch: "main",
          entries: [{ name: "seats.ts", kind: TASK_TREE_ENTRY.FILE }],
          truncated: false,
        },
      });

      service.folders.src = listing("acme/relay");
      const { follow, retry, pushed, settled } = yield* subject(service);

      const folderOf = (repository: string) => {
        const told = pushed.findLast(([kind]) => kind === LIVE_READ.REPOSITORY_FOLDER);

        // SAFETY: the host tells its held folders whole as this event's payload.
        return (told?.[1] as AppState[typeof LIVE_READ.REPOSITORY_FOLDER] | undefined)?.[INVITES]?.[
          repository
        ]?.src;
      };

      yield* follow("TASKS_FOLDER_FOLLOW", {
        taskId: INVITES,
        repository: "acme/relay",
        path: "src",
      });
      yield* settled;
      assert.deepEqual(folderOf("acme/relay"), { rows: listing("acme/relay") });

      const moved = { taskId: INVITES, repository: "acme/web", path: "src" };
      yield* follow("TASKS_FOLDER_FOLLOW", moved);
      yield* settled;
      assert.deepEqual(
        folderOf("acme/web"),
        { failed: true },
        "nothing of acme/relay stands for it",
      );

      service.folders.src = { refusal: TASK_FILE_REFUSAL.UNAVAILABLE };
      yield* retry("TASKS_FOLDER_FOLLOW", moved);
      yield* settled;
      assert.deepEqual(folderOf("acme/web"), { failed: true }, "GitHub not answering fails it");

      service.folders.src = listing("acme/web");
      yield* retry("TASKS_FOLDER_FOLLOW", moved);
      yield* settled;
      assert.deepEqual(folderOf("acme/web"), { rows: listing("acme/web") });
      assert.deepEqual(folderOf("acme/relay"), { rows: listing("acme/relay") });
    }),
);

it.effect("the window's refresh lists the plans and opening one draws its saved document", () =>
  Effect.gen(function* () {
    const invites = task(INVITES, "Teammate invitations", "# Teammate invitations", 10);
    const billing = task(BILLING, "Billing export", "# Billing export", 20);

    const { call, last, tasks, listed, openTask, description } = yield* subject(
      fakeService([billing, invites]),
    );

    yield* call("TASKS_REFRESH", undefined);
    yield* listed();
    assert.deepEqual(
      last()?.tasks.map((each) => each.name),
      [billing.name, invites.name],
    );
    assert.equal(last()?.listStatus, TASKS_READ.READY);
    assert.equal(last()?.activeTaskId, undefined);

    assert.deepEqual(yield* openTask(INVITES), true);
    assert.equal(last()?.activeTaskId, INVITES);
    assert.deepEqual(description(INVITES)?.description, invites.description);
    assert.equal(tasks.snapshot().activeTaskId, INVITES);

    yield* openTask(BILLING);
    assert.equal(last()?.activeTaskId, BILLING);
    assert.deepEqual(description(BILLING)?.description, billing.description);
  }),
);

it.effect(
  "a launch draws the task list the local database kept before the service answers, and reads the list past the sync id it was kept at",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("tasks-local-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const asked: (string | undefined)[] = [];
      const { listLive } = service;

      service.listLive = (userId, sync) => {
        asked.push(sync);

        return listLive(userId, sync);
      };

      const launched = Effect.gen(function* () {
        const local = yield* localCopy(yield* sqliteBackend(root));

        const pool = yield* entityPool({
          mintKey: () => "key",
          replayRefused: Effect.void,
          store: local.store,
        });

        const launch = yield* subject(service, { pool });
        yield* local.open("user-dana", {
          kept: () => [],
          moves: Stream.empty,
          restored: () => Effect.void,
        });
        yield* launch.open;

        return launch;
      });

      const quit = yield* Scope.make();
      const first = yield* Scope.provide(quit)(launched);
      yield* first.listed();
      assert.equal(taskListStanding(first.last() ?? IDLE_TASKS_VIEW), HELD_STANDING.LIVE);
      const keptAt = asked.at(-1);
      yield* Scope.close(quit, Exit.void);

      service.tasks = [
        task(INVITES, "Renamed on the service", "# Invites", 11),
        task(BILLING, "Billing", "# Billing", 11),
      ];
      service.live.list.refuse({ failure: TASK_CALL_FAILURE.UNANSWERED });
      asked.length = 0;
      const { last, settled, told } = yield* launched;
      yield* settled;

      assert.deepEqual(
        last()?.tasks.map((each) => each.name),
        ["Teammate invitations"],
      );
      assert.equal(taskListStanding(last() ?? IDLE_TASKS_VIEW), HELD_STANDING.KEPT);
      assert.deepEqual(
        told.filter((view) => view.listStatus === TASKS_READ.READY && view.tasks.length === 0),
        [],
      );
      assert.ok(
        keptAt !== undefined && keptAt !== "",
        "the first launch read the list at a sync id",
      );
      assert.equal(asked[0], keptAt);

      service.live.list.refuse(undefined);
      service.live.list.set({ tasks: service.tasks.map(rowOfTask) });
      yield* TestClock.adjust("5 minutes");
      yield* settled;
      const live = told.find((view) => taskListStanding(view) === HELD_STANDING.LIVE);
      assert.deepEqual(live?.tasks.map((each) => each.name).toSorted(), [
        "Billing",
        "Renamed on the service",
      ]);
    }).pipe(
      Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer)),
    ),
);

const LOCAL_PLATFORM = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

const launchedOver = (directory: string, key: string) =>
  Effect.gen(function* () {
    const copy = yield* localCopy(yield* sqliteBackend(directory));

    const pool = yield* entityPool({
      mintKey: () => key,
      replayRefused: Effect.void,
      store: copy.store,
    });

    const waiting = yield* copy.open("user-dana", {
      kept: () => [],
      moves: Stream.empty,
      restored: () => Effect.void,
    });

    return { pool, waiting };
  });

it.effect(
  "a rename the service did not answer stays drawn through a relaunch on the same disk, and is sent once more under its key",
  () =>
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
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect(
  "a start the service did not answer stays drawn and open through a relaunch, and is sent once more under its key, opening nothing",
  () =>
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

      assert.deepEqual(answered, { taskId: INVITES });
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
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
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

      yield* call("TASKS_START", { ...asked, quiet: true });

      assert.deepEqual(service.createRequests, [{ ...asked, id: INVITES }]);
    }),
);

it.effect(
  "a task deleted here lets go of what the device held and kept of it, its description and its history alike, so neither is written back as its window lets it go",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("tasks-deleted-");
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const history = polledLive<"revisions", typeof NOT_FOUND_LIVE>(["revisions"]);
      service.historyLives[INVITES] = history;
      const opened = { kept: () => [], moves: Stream.empty, restored: () => Effect.void };

      const quit = yield* Scope.make();
      const local = yield* localCopy(yield* sqliteBackend(root)).pipe(Scope.provide(quit));
      const harness = yield* subject(service, { held: local.held }).pipe(Scope.provide(quit));
      yield* local.open("user-dana", opened).pipe(Scope.provide(quit));
      yield* harness.call("TASKS_REFRESH", undefined);
      yield* harness.listed();
      yield* harness.holdDescription(INVITES);
      yield* harness.follow("TASKS_HISTORY_FOLLOW", { taskId: INVITES });
      yield* followSettled;
      yield* answered(() => history.set({ revisions: [historyRow(1, 1_000)] }));

      // The task's page stands open through the delete, as deleting a task from its own page does, and lets go after.
      assert.equal(yield* harness.call("TASKS_DELETE", { taskId: INVITES }), true);
      yield* followSettled;
      assert.deepEqual(harness.held(INVITES)?.rows, { gone: true });
      yield* harness.unfollow("TASKS_HELD_FOLLOW", { taskId: INVITES });
      yield* harness.unfollow("TASKS_HISTORY_FOLLOW", { taskId: INVITES });
      yield* followSettled;
      yield* Scope.close(quit, Exit.void);

      const next = yield* localCopy(yield* sqliteBackend(root));
      yield* next.open("user-dana", opened);
      const kept = (read: string) => next.held.loaded({ read, version: 1, key: INVITES });
      assert.equal(yield* kept("taskDescription"), undefined);
      assert.equal(yield* kept("taskHistory"), undefined);
    }).pipe(Effect.provide(LOCAL_PLATFORM)),
);

it.effect(
  "the developer's edit is saved on the service and the open description takes the plan it answered, which stands with its list row until the record and the list carry its transaction",
  () =>
    Effect.gen(function* () {
      const invites = task(INVITES, "Teammate invitations", INVITES_TEXT, 10);
      const service = fakeService([invites]);
      const record = polledRecord(service, INVITES);
      service.recordLives[INVITES] = record;
      const { call, last, openTask, description, settled, listed } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      yield* listed();
      yield* openTask(INVITES);
      service.live.list.set({}, ["tx-earlier"]);
      yield* nextPoll(settled);
      yield* answered(() => record.set({}, ["tx-earlier"]));
      const opens = () => service.reads.filter((read) => read === `open:${INVITES}`).length;
      const opened = opens();

      service.editTxid = "tx-edit";
      const mine = `${INVITES_TEXT}\n\nInvites expire.`;

      const answer = yield* call("TASKS_EDIT", {
        taskId: INVITES,
        edit: { description: { base: INVITES_TEXT, value: mine } },
      });

      assert.deepEqual(answer, { saved: true }, "the edit answers once its description is drawn");
      assert.equal(description(INVITES)?.description.body, mine);
      assert.equal(description(INVITES)?.updatedAt, EDITED_AT);

      const [edited] = service.tasks;
      assert.ok(edited !== undefined);

      const theirs = {
        ...edited,
        updatedAt: 9_000,
        description: { ...edited.description, body: "Theirs." },
      };

      service.tasks = [theirs];
      yield* answered(() =>
        record.set({ description: [{ taskId: INVITES, savedAt: theirs.updatedAt }] }, ["tx-other"]),
      );
      service.live.list.set({ tasks: [rowOfTask(invites)] }, ["tx-other"]);
      yield* nextPoll(settled);
      assert.equal(opens(), opened);
      assert.equal(description(INVITES)?.description.body, mine);
      assert.equal(last()?.tasks.find((row) => row.id === INVITES)?.updatedAt, EDITED_AT);

      yield* answered(() =>
        record.set({ description: [{ taskId: INVITES, savedAt: theirs.updatedAt }] }, ["tx-edit"]),
      );
      service.live.list.set({ tasks: [rowOfTask(theirs)] }, ["tx-edit"]);
      yield* nextPoll(settled);
      assert.equal(opens(), opened + 1);
      assert.equal(description(INVITES)?.description.body, "Theirs.");
      assert.equal(last()?.tasks.find((row) => row.id === INVITES)?.updatedAt, theirs.updatedAt);
    }),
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

it.effect(
  "a workspace's repositories read before a relaunch are drawn from the account's local database as a window holds them after, marked kept, and go once the service refuses the workspace",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-tasks-local-");

      const reachable = {
        installed: true,
        repositories: [
          {
            owner: "acme",
            name: "relay",
            fullName: "acme/relay",
            defaultBranch: "main",
            private: true,
            updatedAt: 0,
          },
        ],
        installationUrl: "https://github.com/apps/vespin",
      };

      const launch = (answer: FakeService["repositoriesAnswer"]) =>
        Effect.gen(function* () {
          const service = fakeService([]);
          service.memberships = [PERSONAL, ACME];
          service.repositoriesAnswer = answer;
          const store = yield* localStore(stateRoot);
          const harness = yield* subject(service, { held: store.local.held });
          yield* store.local.open("user-dana", NO_REFUSED);
          yield* harness.follow("TASKS_REPOSITORIES_FOLLOW", { workspaceId: ACME.id });
          yield* harness.settled;

          // SAFETY: the host tells its own slices whole, as built.
          const lists = () =>
            harness.pushed
              .filter(([kind]) => kind === LIVE_READ.REPOSITORY_LISTS)
              .map(([, held]) => (held as AppState[typeof LIVE_READ.REPOSITORY_LISTS])[ACME.id]);

          return { harness, store, lists };
        });

      const first = yield* launch({ ok: true, answer: reachable });
      yield* TestClock.adjust("10 seconds");
      yield* first.harness.settled;
      yield* first.store.quit;

      const second = yield* launch({ ok: false, failure: TASK_CALL_FAILURE.UNANSWERED });
      const kept = second.lists().find((read) => read?.rows !== undefined);
      assert.deepEqual(
        kept?.rows?.repositories.map(({ fullName }) => fullName),
        ["acme/relay"],
      );
      assert.equal(kept?.kept, true);
      assert.ok(
        second.lists().at(-1)?.rows !== undefined,
        "a kept list stands through a failed read",
      );
      yield* second.store.quit;

      const refusal = { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: HOSTED_API_ERROR.NOT_FOUND };

      const third = yield* launch({
        ok: false,
        failure: TASK_CALL_FAILURE.UNANSWERED,
        cause: refusal,
      });

      assert.equal(third.lists().at(-1)?.rows, undefined);
      yield* third.store.quit;

      const fourth = yield* launch({ ok: false, failure: TASK_CALL_FAILURE.UNANSWERED });
      assert.ok(
        fourth.lists().every((read) => read?.rows === undefined),
        "nothing kept is drawn after the refusal",
      );
      yield* fourth.store.quit;
    }).pipe(Effect.provide(localPlatform)),
);

const recordLive = () =>
  polledLive<RecordPart, typeof NOT_FOUND_LIVE>(["description", "pages", "calls", "code"]);

function polledRecord(service: FakeService, taskId: string) {
  return polledLive<RecordPart, typeof NOT_FOUND_LIVE>(
    ["description", "pages", "calls", "code"],
    () => ({
      description: service.tasks
        .filter((each) => each.id === taskId)
        .map((each) => ({ taskId, savedAt: each.updatedAt })),
      pages: [],
      calls: [],
      code: [],
    }),
  );
}

it.effect(
  "a poll that finds the open task gone, as a teammate's delete or a lost access leaves it, ends its record's follow rather than asking again, draws the task gone, and reads it anew once its record seals again",
  () =>
    Effect.gen(function* () {
      const invites = task(INVITES, "Teammate invitations", "# Teammate invitations", 10);
      const service = fakeService([invites]);
      const record = recordLive();
      service.recordLives[INVITES] = record;
      const { openTask, held, retry } = yield* subject(service);
      yield* openTask(INVITES);
      yield* followSettled;
      yield* answered(() => record.set({ description: [], pages: [], calls: [], code: [] }));
      assert.equal(record.held(), 1);

      record.refuse(NOT_FOUND_LIVE);
      yield* followSettled;
      yield* TestClock.adjust(Duration.hours(1));
      yield* followSettled;
      assert.equal(record.held(), 0);
      const polls = record.polls();
      yield* TestClock.adjust(Duration.hours(1));
      yield* followSettled;
      assert.equal(record.polls(), polls, "a follow whose task is gone asks no more");
      assert.deepEqual(held(INVITES)?.rows, { gone: true }, "the task is drawn gone");

      // The workspace's access comes back, and Try again seals the record anew, which reads the description in the gone one's place.
      record.refuse(undefined);
      yield* retry("TASKS_HELD_FOLLOW", { taskId: INVITES });
      yield* followSettled;
      assert.deepEqual(held(INVITES)?.rows, { task: invites });
    }),
);

it.effect(
  "a read of a task's description still out as the task is deleted here lands nothing over its gone",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const { call, listed, holdDescription, held, settled } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      yield* listed();
      // The read answers the task as it stood before the delete, and lands after the delete is answered.
      const lands = yield* Deferred.make<void>();
      const { open } = service;
      service.open = (taskId) =>
        Effect.flatMap(open(taskId), (answer) => Effect.as(Deferred.await(lands), answer));
      yield* holdDescription(INVITES);
      yield* settled;

      assert.equal(yield* call("TASKS_DELETE", { taskId: INVITES }), true);
      yield* Deferred.succeed(lands, undefined);
      yield* settled;
      assert.deepEqual(held(INVITES)?.rows, { gone: true });
    }),
);

it.effect("a read answering an older save than the held description lands nothing", () =>
  Effect.gen(function* () {
    const invites = task(INVITES, "Teammate invitations", INVITES_TEXT, 10);
    const service = fakeService([invites]);
    const record = polledRecord(service, INVITES);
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

const LIVE_NOW = 1_800_000_000_000;

it.effect(
  "a task the service no longer lists leaves the list as an answer past its sync id names it gone, and the rest stand",
  () =>
    Effect.gen(function* () {
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const { call, last } = yield* subject(service);
      yield* call("TASKS_REFRESH", undefined);
      yield* listAnswers(service, {
        tasks: [planRow(INVITES, "Teammate invitations"), planRow(BILLING, "Billing export")],
        agents: [],
        issues: [],
      });
      assert.deepEqual(
        last()
          ?.tasks.map((row) => row.id)
          .toSorted(),
        [BILLING, INVITES].toSorted(),
      );

      yield* listAnswers(service, { tasks: [planRow(INVITES, "Teammate invitations")] });

      assert.deepEqual(
        last()?.tasks.map((row) => row.id),
        [INVITES],
      );
    }),
);

it.effect(
  "a resync reads a followed list again at once, past the sync id it stands at, once for a wake's several events, without saying it is behind, and asks nothing of a list not followed; a regain right after a wake reads it again",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(LIVE_NOW);
      const service = fakeService([task(INVITES, "Teammate invitations", "# Invites", 10)]);
      const asked: (string | undefined)[] = [];
      const { listLive } = service;

      service.listLive = (userId, sync) => {
        asked.push(sync);

        return listLive(userId, sync);
      };

      const { call, last, told, settled } = yield* subject(service);

      yield* call(GATEWAY_METHOD.TASKS_RESYNC);
      yield* settled;
      assert.equal(asked.length, 0, "nothing is followed before the Tasks tab asks");

      yield* call("TASKS_REFRESH", undefined);
      yield* listAnswers(service, {
        tasks: [planRow(INVITES, "Teammate invitations, live")],
        agents: [],
        issues: [],
      });
      const before = asked.length;
      const standsAt = asked.at(-1);
      const wholeReads = service.liveListReads;
      const toldBefore = told.length;

      yield* call(GATEWAY_METHOD.TASKS_RESYNC);
      yield* call(GATEWAY_METHOD.TASKS_RESYNC);
      yield* settled;
      assert.equal(asked.length, before + 1, "one wake reads the list once");
      assert.ok(standsAt !== undefined && standsAt !== "");
      assert.deepEqual(
        [asked.at(-1), service.liveListReads],
        [standsAt, wholeReads],
        "a wake reads past the sync id the list stands at, never whole",
      );
      assert.ok(
        told.slice(toldBefore).every((view) => view.live !== HOST_LIVE.CATCHING_UP),
        "a read asked again is loading, not behind",
      );
      assert.equal(last()?.live, HOST_LIVE.LIVE);

      yield* call(GATEWAY_METHOD.TASKS_REGAINED);
      yield* settled;
      assert.equal(asked.length, before + 2, "a regain reads the list again");

      yield* TestClock.adjust(Duration.seconds(10));
      const later = asked.length;
      yield* call(GATEWAY_METHOD.TASKS_RESYNC);
      yield* settled;
      assert.equal(asked.length, later + 1, "a later wake reads it again");
      assert.equal(service.liveListReads, wholeReads, "no wake read the list whole");
    }),
);
