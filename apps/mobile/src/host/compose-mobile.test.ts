import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { AUTH_SESSION_END } from "@repo/credentials";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { groupedTasksOf, sidebarAgentList } from "@repo/features/sidebar-agents-model";
import { NO_TASK_SECTIONS } from "@repo/features/task-sections-model";
import { TASK_PRIORITY, TASK_STATUS } from "@repo/features/task-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { viewChoiceOf } from "@repo/features/view-choice-live";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { isChiefOfStaff, isManager, MANAGER_SORT } from "@repo/features/workspace-managers-model";
import { GATE_STEP, type GateStep } from "@repo/host";
import { ACT_KIND } from "@repo/host/acts";
import { type AppStateSnapshot, RUN_PROFILE, type RunProfile } from "@repo/host/app-state";
import { selectReaderThreads } from "@repo/host/app-state-reads";
import { FIXTURE_IDS } from "@repo/host/fixture-stage";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { noNetwork } from "@repo/wire/testing";
import { Context, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect, vi } from "vitest";
import {
  composeMobile,
  type DeviceSeams,
  type MobileHostOptions,
  MobileHostTag,
} from "./compose-mobile.js";
import { stageFixture } from "./fixture-host.js";
import type { FixtureScenario } from "./launch-arguments.js";
import { STUB_ACCOUNT, stubAuthFetch, stubAuthSession } from "./stub-auth-server.js";

const testDevice: DeviceSeams = {
  fileSystem: NodeFileSystem.layer,
  createId: () => crypto.randomUUID(),
  deviceZone: () => "UTC",
  openExternal: () => Promise.resolve(),
  openSheet: () => Promise.resolve(),
  openSocket: () => Effect.succeed({ unreachable: true }),
  onAppActiveChanged: () => () => undefined,
  onNetworkChanged: () => () => undefined,
  tokenVault: { read: Effect.succeed(undefined), write: () => Effect.void, clear: Effect.void },
  authSession: {
    open: () => Promise.resolve({ end: AUTH_SESSION_END.CLOSED }),
    dismiss: () => undefined,
  },
  keepShareToken: () => true,
  setBadgeCount: () => undefined,
};

const stubDevice: DeviceSeams = { ...testDevice, authSession: stubAuthSession };

const standingHost = (
  stateRoot: string,
  fixture: RunProfile | undefined,
  device: DeviceSeams = testDevice,
  fixtureScenario: MobileHostOptions["fixtureScenario"] = {},
  watchGate?: MobileHostOptions["watchGate"],
) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<never>();

    const built = yield* Layer.build(
      composeMobile({
        httpClient: noNetwork,
        fork: (effect) => {
          Effect.runForkWith(services)(effect);
        },
        fixture,
        appVersion: "0.1.0",
        stateRoot,
        device,
        fixtureScenario,
        watchGate,
      }),
    );

    return Context.get(built, MobileHostTag);
  });

const ownFolder = Effect.provide(temporaryDirectoryScoped("mobile-host-"), NodeFileSystem.layer);

const STAGE_TURNS = 8;

const standsStillWithin = (turns: number, versionNow: Effect.Effect<number>) =>
  Effect.gen(function* () {
    let was = yield* versionNow;

    for (let turn = 0; turn < turns; turn += 1) {
      yield* Effect.yieldNow;
      const now = yield* versionNow;

      if (now === was) return true;
      was = now;
    }

    return false;
  });

const markedWithin = (turns: number, marked: () => boolean) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < turns; turn += 1) {
      if (marked()) return true;
      yield* Effect.yieldNow;
    }

    return marked();
  });

it.effect(
  "stages the Inbox fixture's empty-tasks and no-Chief-of-Staff switches once, then stands still",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;

        const { bridge } = yield* standingHost(root, RUN_PROFILE.INBOX, testDevice, {
          emptyTasks: true,
          noChiefOfStaff: true,
        });

        const versionNow = Effect.promise(() => bridge.requestAppState()).pipe(
          Effect.map((state) => state.version),
        );

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
      }),
    ),
);

const stagedSidebar = (snapshot: AppStateSnapshot, scenario: Partial<FixtureScenario>) => {
  let held = snapshot;
  let lists: TaskListParts = { tasks: [], taskAgents: [] };

  stageFixture(
    {
      snapshot: () => held,
      taskList: () => lists,
      update: (patch, moved) => {
        held = { ...held, ...patch };
        lists = moved ?? lists;
      },
    },
    scenario,
  );

  const agents = lists.taskAgents ?? [];

  const managers = agents.filter(
    (agent) => agent.workspaceId === FIXTURE_IDS.WORKSPACE && isManager(agent),
  );

  const list = sidebarAgentList({
    workspaceId: FIXTURE_IDS.WORKSPACE,
    agents,
    managers,
    chief: managers.find(isChiefOfStaff),
    pins: held.tasks.taskAgentPins ?? [],
    sections: held.tasks.taskSections ?? NO_TASK_SECTIONS,
    sort: MANAGER_SORT.RECENT_ACTIVITY,
    taskById: groupedTasksOf(lists.tasks),
    readerId: signedInAccountId(held.account),
  });

  const rows = Object.values(held[LIVE_READ.VIEW_CHOICES])[0]?.rows ?? [];

  const opened = Option.getOrElse(
    viewChoiceOf(rows, VIEW_CHOICE_KEY.SIDEBAR_OPENED_MANAGERS, null),
    (): readonly string[] => [],
  );

  return { list, unopened: [...list.byManager.keys()].filter((id) => !opened.includes(id)) };
};

it.effect.each([RUN_PROFILE.INBOX, RUN_PROFILE.INBOX_MANAGER_LIMIT])(
  "stages %s with every agent opened under its Manager and nothing pinned, sectioned, or apart, unless arranged",
  (profile) =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { bridge } = yield* standingHost(root, profile);
        const snapshot = yield* Effect.promise(() => bridge.requestAppState());
        const clean = stagedSidebar(snapshot, {});

        expect(clean.list.pinned).toEqual([]);
        expect(clean.list.sections).toEqual([]);
        expect(clean.list.other).toEqual([]);
        expect(clean.list.byManager.size).toBeGreaterThan(0);
        expect(clean.unopened).toEqual([]);

        const billing = clean.list.managers.find(({ title }) => title === "Billing manager");

        expect(clean.list.byManager.get(billing?.id ?? "")?.length ?? 0).toBe(
          profile === RUN_PROFILE.INBOX_MANAGER_LIMIT ? 1 : 0,
        );

        const arranged = stagedSidebar(snapshot, { arrangedSidebar: true });

        expect(arranged.list.pinned).toHaveLength(2);
        expect(arranged.list.sections).toHaveLength(3);
        expect(arranged.list.other).not.toEqual([]);
        expect(arranged.unopened).not.toEqual([]);
      }),
    ),
);

it.effect(
  "lays the Inbox fixture's threads and their messages into the stored Inbox under the stored switch, reading none from app state, and lays a later mark there too",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;

        const { acts, bridge, inboxRows } = yield* standingHost(
          root,
          RUN_PROFILE.INBOX,
          testDevice,
          {
            inboxStored: true,
          },
        );

        const versionNow = Effect.promise(() => bridge.requestAppState()).pipe(
          Effect.map((state) => state.version),
        );

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
        const state = yield* Effect.promise(() => bridge.requestAppState());

        expect(state[LIVE_READ.INBOX_ITEMS]).toEqual({
          rows: { [INBOX_SCOPE_KIND.TASK]: {} },
          stored: true,
        });

        const asked = inboxRows
          .standing()
          ?.collection.toArray.find(
            (row) => row.title === "Ship invites without the audit log line?",
          );

        expect(asked?.taskId).toBeNull();

        const options = inboxRows
          .messages()
          ?.toArray.filter((message) => message.threadId === asked?.id)
          .flatMap(({ ask }) =>
            ask !== undefined && "options" in ask ? ask.options.map((option) => option.label) : [],
          );

        expect(options).toEqual(["Ship without it", "Hold for the audit log"]);

        const itemId = asked?.id ?? "";
        const unread = asked?.unread !== true;

        yield* Effect.promise(() => acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId, unread }));

        expect(
          yield* markedWithin(STAGE_TURNS, () => inboxRows.row(itemId)?.unread === unread),
        ).toBe(true);
      }),
    ),
);

it.effect(
  "keeps a Manager thread the Inbox fixture stages unread as read once it is marked so",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { acts, bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);

        const versionNow = Effect.promise(() => bridge.requestAppState()).pipe(
          Effect.map((state) => state.version),
        );

        const threadsNow = Effect.promise(() => bridge.requestAppState()).pipe(
          Effect.map((state) =>
            Object.keys(
              state[LIVE_READ.POOL_ROWS][POOL_KIND.MANAGER_THREAD]?.[POOL_INDEX.WHOLE] ?? {},
            ).flatMap((readerId) => selectReaderThreads(readerId)(state)?.rows?.threads ?? []),
          ),
        );

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
        const [staged] = yield* threadsNow;

        if (staged === undefined) throw new Error("The Inbox fixture stages no Manager thread.");
        const { agentId, rootId: thread } = staged;

        expect(staged.unread).toBe(true);

        yield* Effect.promise(() =>
          acts[ACT_KIND.AGENTS_MARK_READ]({ agentId, thread, readMark: READ_MARK.READ }),
        );

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
        expect((yield* threadsNow).find(({ rootId }) => rootId === thread)?.unread).toBe(false);
      }),
    ),
);

it.effect("draws an Inbox fixture task where its status, priority and assignee were set", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const root = yield* ownFolder;
      const { acts, bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);
      const stateNow = Effect.promise(() => bridge.requestAppState());
      const versionNow = Effect.map(stateNow, (state) => state.version);

      const taskNow = Effect.map(stateNow, (state) =>
        state.taskList?.tasks.find((task) => task.name === "Usage alerts"),
      );

      expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
      const staged = yield* taskNow;

      if (staged === undefined) throw new Error("The Inbox fixture stages no Usage alerts task.");
      const { id: taskId, assignee: _assignee, ...unassigned } = staged;

      expect(staged.status).toBe(TASK_STATUS.TODO);

      yield* Effect.promise(() =>
        acts[ACT_KIND.TASKS_SET_STANDING]({ taskId, status: TASK_STATUS.DONE }),
      );
      yield* Effect.promise(() =>
        acts[ACT_KIND.TASKS_SET_STANDING]({
          taskId,
          priority: TASK_PRIORITY.HIGH,
          assigneeId: null,
        }),
      );

      expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
      expect(yield* taskNow).toEqual({
        ...unassigned,
        id: taskId,
        status: TASK_STATUS.DONE,
        completedAt: expect.any(Number),
        priority: TASK_PRIORITY.HIGH,
      });
    }),
  ),
);

it.effect(
  "holds the stored Inbox back for a second and a half under the late switch, then lays it",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;

        const { bridge, inboxRows } = yield* standingHost(root, RUN_PROFILE.INBOX, testDevice, {
          inboxStored: true,
          inboxLate: true,
        });

        const versionNow = Effect.promise(() => bridge.requestAppState()).pipe(
          Effect.map((state) => state.version),
        );

        const storedNow = Effect.promise(() => bridge.requestAppState()).pipe(
          Effect.map((state) => state[LIVE_READ.INBOX_ITEMS].stored === true),
        );

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
        expect(yield* storedNow).toBe(false);
        expect(inboxRows.standing()?.collection.toArray ?? []).toEqual([]);

        yield* TestClock.adjust("1500 millis");

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
        expect(yield* storedNow).toBe(true);
        expect(inboxRows.standing()?.collection.toArray.length).toBeGreaterThan(0);
      }),
    ),
);

it.effect(
  "holds the Managers' chats back for ten seconds under the late switch, then lays them",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;

        const { bridge } = yield* standingHost(root, RUN_PROFILE.INBOX, testDevice, {
          managerChatLate: true,
        });

        const stateNow = Effect.promise(() => bridge.requestAppState());
        const versionNow = Effect.map(stateNow, (state) => state.version);

        const chatsNow = Effect.map(stateNow, (state) =>
          Object.keys(state[LIVE_READ.POOL_ROWS][POOL_KIND.MESSAGE]?.[POOL_INDEX.CHAT] ?? {}),
        );

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
        expect(yield* chatsNow).toEqual([]);

        yield* TestClock.adjust("10 seconds");

        expect(yield* standsStillWithin(STAGE_TURNS, versionNow)).toBe(true);
        expect(yield* chatsNow).not.toEqual([]);
      }),
    ),
);

it.effect(
  "signs in against the stubbed account service as the ios client, keeps its tokens in the Keychain's vault, stands signed in at the next launch, opens the account there only once begun, and signs out revoking its token and the share sheet's",
  () => {
    const shared: (string | undefined)[] = [];
    let vaulted: string | undefined;

    const device: DeviceSeams = {
      ...stubDevice,
      keepShareToken: (kept) => {
        shared.push(kept?.token);

        return true;
      },
      tokenVault: {
        read: Effect.sync(() => vaulted),
        write: (tokens) =>
          Effect.sync(() => {
            vaulted = tokens;
          }),
        clear: Effect.sync(() => {
          vaulted = undefined;
        }),
      },
    };

    const posted: (readonly [string, string | null])[] = [];

    const recording: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const endpoint = new URL(request.url).pathname.split("/oauth2/")[1];

      if (endpoint !== undefined && request.method === "POST") {
        const form = new URLSearchParams(await request.clone().text());
        posted.push([endpoint, form.get("client_id")]);
      }

      return stubAuthFetch(request);
    };

    return Effect.scoped(
      Effect.gen(function* () {
        vi.spyOn(globalThis, "fetch").mockImplementation(recording);
        const root = yield* ownFolder;

        const answer = yield* Effect.scoped(
          Effect.gen(function* () {
            const { acts } = yield* standingHost(root, undefined, device);

            return yield* Effect.promise(() =>
              acts[ACT_KIND.ACCOUNT_BEGIN_SIGN_IN]({ provider: ACCOUNT_PROVIDER.GITHUB }),
            );
          }),
        );

        expect(answer).toMatchObject({
          account: { status: ACCOUNT_STATUS.SIGNED_IN, email: STUB_ACCOUNT.email },
        });

        expect(vaulted).toContain("stub-access");

        const steps: GateStep[] = [];

        const { acts, begin, bridge } = yield* standingHost(root, undefined, device, {}, (step) =>
          steps.push(step),
        );

        const opening = () => steps.includes(GATE_STEP.ACCESS);
        const relaunched = yield* Effect.promise(() => bridge.requestAppState());
        expect(relaunched.account.status).toBe(ACCOUNT_STATUS.SIGNED_IN);
        expect(relaunched.sessionReplay.accountId).toBe(signedInAccountId(relaunched.account));
        expect(relaunched.sessionReplay.accountId).toBeDefined();
        expect(relaunched.settings).toBeDefined();
        expect(yield* markedWithin(STAGE_TURNS, opening)).toBe(false);
        yield* begin;
        expect(yield* markedWithin(STAGE_TURNS, opening)).toBe(true);

        const signedOut = yield* Effect.promise(() => acts[ACT_KIND.ACCOUNT_SIGN_OUT]());
        expect(signedOut.status).toBe(ACCOUNT_STATUS.SIGNED_OUT);
        expect(vaulted).toBeUndefined();
        expect(posted).toEqual([
          ["token", "ios"],
          ["revoke", "ios"],
        ]);
        expect(shared).toContain("stub-access");
        expect(shared).not.toContain("stub-refresh");
        expect(shared.at(-1)).toBeUndefined();
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())));
  },
);
