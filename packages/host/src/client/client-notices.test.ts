import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { AGENT_STATUS, type AgentStatus, type ListedAgent } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { APP_SETTING_DEFAULTS } from "@repo/settings";
import { Deferred, Effect, Exit, Layer, Queue, Scope, Stream } from "effect";
import { TestClock } from "effect/testing";
import { type AgentNotice, AgentNoticeDoors, NOTICE_KIND } from "../agent-notices.js";
import { type AppHostRead, type AppTranscript, OWN_TRANSCRIPT } from "../app-state.js";
import { runModeFor } from "../run-mode.js";
import type { TaskListMoved } from "../task-list-moved.js";
import { recordingReporter } from "../testing/recording-reporter.js";
import { AppStateStore, initialAppState } from "./app-state-store.js";
import { linkClientNotices } from "./client-notices.js";

/**
 * The rules the notices bring with them that no notice test covers: a panel
 * coming forward reads the account's workspaces again, and that read is the
 * client's own, so it runs on the client's scope, ends with it, and reports a
 * defect rather than losing it; and a command an agent asked to run on this
 * Mac is announced once while the panel is behind, its click bringing the
 * window forward, and never while the panel is in front, where the prompt
 * itself stands; and an agent's own transcript, as a window holds it, notes
 * the agent's end, where no worker's transcript says anything of the agent.
 * The tasks and agents come from the host's task list as each drawing moves
 * them, never from the document.
 */

const RUN = {
  launch: { profile: "idle", captureMode: false, fixtureMode: false },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

/** The notifications posted, as macOS would be handed them. */
const posted: AgentNotice[] = [];

const SILENT_DOORS = Layer.succeed(AgentNoticeDoors, {
  post: (notice) => {
    posted.push(notice);
  },
  badge: () => undefined,
  chime: () => undefined,
});

/**
 * The notices linked into `scope` over a host whose workspaces read is
 * `workspacesRefresh`, with every report written to `reported`; the focus
 * listener the panel would call is answered by `focus()`, and each drawing
 * of the host's task list is handed in by `list()`.
 */
function linked(
  scope: Scope.Closeable,
  workspacesRefresh: () => Effect.Effect<void>,
  reported: string[],
) {
  let focus: ((focused: boolean) => void) | undefined;
  let forward = 0;

  return Effect.gen(function* () {
    const state = new AppStateStore(initialAppState(RUN, false, []), yield* Effect.context());
    const drawings = yield* Queue.unbounded<TaskListMoved>();
    yield* linkClientNotices({
      state,
      taskList: Effect.succeed(Stream.fromQueue(drawings)),
      host: {
        agentAccountInboxFollow: () => Effect.void,
        agentAccountInboxUnfollow: () => Effect.void,
        managerThreadsHold: () => Effect.void,
        managerThreadsUnhold: () => Effect.void,
        onAccountInboxChanged: () => () => undefined,
        onAccountChanged: () => () => undefined,
        workspacesRefresh,
      },
      presenter: {
        openMachineCommandAsk: () => {
          forward += 1;
        },
        openPlace: () => undefined,
      },
      onPanelFocusChanged: (listener) => {
        focus = listener;

        return () => {
          focus = undefined;
        };
      },
      report: (message) => reported.push(message),
    }).pipe(Effect.provide(SILENT_DOORS), Scope.provide(scope));

    return {
      focus: () => focus,
      state,
      forwarded: () => forward,
      list: (moved: TaskListMoved) => Queue.offerUnsafe(drawings, moved),
    };
  });
}

it.effect(
  "a command still waiting a few seconds after it was asked while the panel is behind is announced once, its click bringing the window forward; one answered by then, or asked in front, is not",
  () =>
    Effect.gen(function* () {
      posted.length = 0;
      const scope = yield* Scope.make();
      const { focus, state, forwarded } = yield* linked(scope, () => Effect.void, []);
      const ask = (id: string) => ({ id, command: "node --version", askedAt: 1, expiresAt: 2 });

      state.update({ machineCommands: { asks: [ask("first")] } });
      yield* Effect.yieldNow;
      assert.equal(posted.length, 0, "nothing is announced at once");
      yield* TestClock.adjust("10 seconds");
      assert.equal(posted.length, 1);
      assert.deepEqual(posted[0]?.subject, {
        kind: NOTICE_KIND.MACHINE_COMMAND_ASK,
        askId: "first",
      });
      assert.ok(posted[0]?.title.includes("command"));
      assert.equal(posted[0]?.body.includes("node"), false, "the command itself is not said");
      posted[0]?.onClick();
      assert.equal(forwarded(), 1);

      // The same ask told again, beside a second, announces only the second.
      state.update({ machineCommands: { asks: [ask("first"), ask("second")] } });
      yield* TestClock.adjust("10 seconds");
      assert.deepEqual(
        posted.map((notice) => notice.subject),
        [
          { kind: NOTICE_KIND.MACHINE_COMMAND_ASK, askId: "first" },
          { kind: NOTICE_KIND.MACHINE_COMMAND_ASK, askId: "second" },
        ],
      );

      // One answered before its few seconds are up is never announced.
      state.update({ machineCommands: { asks: [ask("first"), ask("second"), ask("answered")] } });
      yield* TestClock.adjust("5 seconds");
      state.update({ machineCommands: { asks: [ask("first"), ask("second")] } });
      yield* TestClock.adjust("10 seconds");
      assert.equal(posted.length, 2, "an ask answered in time is not announced");

      focus()?.(true);
      state.update({ machineCommands: { asks: [ask("first"), ask("second"), ask("third")] } });
      yield* TestClock.adjust("10 seconds");
      assert.equal(posted.length, 2, "the panel in front shows the prompt itself");

      yield* Scope.close(scope, Exit.void);
    }),
);

it.effect(
  "a panel coming forward reads the workspaces again, and that read ends with the client's scope",
  () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();
      const ended = yield* Deferred.make<void>();
      const scope = yield* Scope.make();

      // A read the host never answers, so only the scope's close can end it.
      const { focus } = yield* linked(
        scope,
        () =>
          Effect.andThen(Deferred.succeed(started, undefined), Effect.never).pipe(
            Effect.onInterrupt(() => Deferred.succeed(ended, undefined)),
          ),
        [],
      );

      focus()?.(true);
      yield* Deferred.await(started);
      assert.equal(yield* Deferred.isDone(ended), false);

      yield* Scope.close(scope, Exit.void);
      yield* Deferred.await(ended);
      assert.equal(focus(), undefined);
    }),
);

it.effect("a workspaces read that dies is reported, to Sentry as well, rather than lost", () => {
  const sentry = recordingReporter();

  return Effect.gen(function* () {
    const reported: string[] = [];
    const scope = yield* Scope.make();

    const { focus } = yield* linked(
      scope,
      () => Effect.die(new Error("the gateway went away")),
      reported,
    );

    focus()?.(true);
    yield* Effect.yieldNow;

    assert.deepEqual(reported, ["the workspaces refresh failed: the gateway went away"]);
    assert.deepEqual(sentry.reported, ["the gateway went away"]);
    yield* Scope.close(scope, Exit.void);
  }).pipe(Effect.provide(sentry.layer));
});

/** The task the agent works on, as the task list carries it. */
const TASK: TaskSummary = {
  id: "a1b2c3d4-0000-4000-8000-0000000000bb",
  workspaceId: "workspace-personal",
  name: "Ship the chime",
  createdAt: 1,
  updatedAt: 1,
  repository: null,
};

/** An agent on the task, as the task list carries it beside the tasks. */
const AGENT: ListedAgent = {
  id: "a1b2c3d4-0000-4000-8000-0000000000aa",
  taskId: TASK.id,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: null,
  createdAt: 1,
  status: AGENT_STATUS.RUNNING,
  turnId: "turn-1",
  workspaceId: "workspace-personal",
  repository: null,
};

/** The task list drawn whole, holding the task and its agent as `agent`. */
const listing = (agent: ListedAgent): TaskListMoved => ({
  whole: true,
  drawn: { tasks: [TASK], taskAgents: [agent] },
});

/** A transcript as the host holds it once `pages` pages were read, the last saying the agent, or the worker, stands at `status`. */
function transcriptAt(status: AgentStatus, pages = 1): AppHostRead<AppTranscript> {
  return {
    rows: { messages: [], cursor: "1:0", word: { status, title: null, caughtUp: true }, pages },
  };
}

it.effect(
  "an agent's own transcript a window holds notes the agent's end as its read moves, and a worker's transcript settling says nothing of the agent",
  () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();
      const { state, list } = yield* linked(scope, () => Effect.void, []);
      const settled = Effect.repeat(Effect.yieldNow, { times: 20 });
      list(listing(AGENT));
      yield* settled;

      const held = (...[worker, own]: readonly AgentStatus[]) => ({
        [AGENT.id]: {
          "call-7": transcriptAt(worker ?? AGENT_STATUS.RUNNING),
          ...(own === undefined ? undefined : { [OWN_TRANSCRIPT]: transcriptAt(own) }),
        },
      });

      state.update({ [LIVE_READ.TRANSCRIPT]: held(AGENT_STATUS.COMPLETED) });
      yield* settled;
      assert.deepEqual(
        state.snapshot().agents.unseen,
        [],
        "a worker's end is no word on the agent",
      );

      state.update({ [LIVE_READ.TRANSCRIPT]: held(AGENT_STATUS.COMPLETED, AGENT_STATUS.RUNNING) });
      yield* settled;
      state.update({
        [LIVE_READ.TRANSCRIPT]: {
          [AGENT.id]: { [OWN_TRANSCRIPT]: transcriptAt(AGENT_STATUS.COMPLETED, 2) },
        },
      });
      yield* settled;
      assert.deepEqual(state.snapshot().agents.unseen, [AGENT.id]);

      yield* Scope.close(scope, Exit.void);
    }),
);

it.effect(
  "an agent's own transcript held again as it was let go says nothing of the turn now running, and a page read since does",
  () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();
      const { state, list } = yield* linked(scope, () => Effect.void, []);
      const settled = Effect.repeat(Effect.yieldNow, { times: 20 });

      const own = (read: AppHostRead<AppTranscript>) => ({
        [LIVE_READ.TRANSCRIPT]: { [AGENT.id]: { [OWN_TRANSCRIPT]: read } },
      });

      // Read as the agent's last turn ended, and let go before its next began.
      const ended = transcriptAt(AGENT_STATUS.COMPLETED, 2);
      state.update(own(ended));
      yield* settled;
      list(listing({ ...AGENT, turnId: "turn-2" }));
      yield* settled;
      // Held again, the host lays what it held anew, not yet caught up, as many pages read as before.
      const word = { status: AGENT_STATUS.COMPLETED, title: null, caughtUp: false };
      state.update(own({ rows: { messages: [], cursor: "1:0", word, pages: 2 } }));
      yield* settled;
      assert.deepEqual(
        state.snapshot().agents.unseen,
        [],
        "the last turn's end does not close the turn now running",
      );

      state.update(own(transcriptAt(AGENT_STATUS.COMPLETED, 3)));
      yield* settled;
      assert.deepEqual(state.snapshot().agents.unseen, [AGENT.id]);

      yield* Scope.close(scope, Exit.void);
    }),
);

it.effect(
  "an agent's own transcript let go for good while a worker's stands, and read anew, notes its pages from the first",
  () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();
      const { state, list } = yield* linked(scope, () => Effect.void, []);
      const settled = Effect.repeat(Effect.yieldNow, { times: 20 });
      const worker = { "call-7": transcriptAt(AGENT_STATUS.RUNNING) };

      const held = (own?: AppHostRead<AppTranscript>) => ({
        [LIVE_READ.TRANSCRIPT]: {
          [AGENT.id]: own === undefined ? worker : { ...worker, [OWN_TRANSCRIPT]: own },
        },
      });

      list(listing(AGENT));
      yield* settled;

      state.update(held(transcriptAt(AGENT_STATUS.RUNNING, 1)));
      yield* settled;
      // Pushed out past the budget, while the worker's tab still holds the worker's.
      state.update(held());
      yield* settled;
      // Read anew once the turn ended, its first page counted as the one let go was.
      state.update(held(transcriptAt(AGENT_STATUS.COMPLETED, 1)));
      yield* settled;
      assert.deepEqual(state.snapshot().agents.unseen, [AGENT.id]);

      yield* Scope.close(scope, Exit.void);
    }),
);

it.effect(
  "a finish is titled by the name a drawing of the task list moved its task to, and an agent a drawing archived takes its dot with it",
  () =>
    Effect.gen(function* () {
      posted.length = 0;
      const scope = yield* Scope.make();
      const { state, list } = yield* linked(scope, () => Effect.void, []);
      const settled = Effect.repeat(Effect.yieldNow, { times: 20 });
      const mine = { ...AGENT, startedBy: { userId: "user-dana", name: "Dana" } };
      const ended = { ...mine, status: AGENT_STATUS.COMPLETED };
      const settings = state.snapshot().settings;
      state.update({
        account: {
          status: ACCOUNT_STATUS.SIGNED_IN,
          id: "user-dana",
          email: "dana@example.com",
          provider: "github",
        },
        settings: {
          experiments: {},
          accountRead: true,
          ...settings,
          stored: { ...APP_SETTING_DEFAULTS, ...settings?.stored, turnNotifications: true },
        },
      });
      list(listing(mine));
      yield* settled;

      list({
        whole: false,
        tasks: [{ was: TASK, now: { ...TASK, name: "Ship the louder chime" } }],
        agents: [{ was: mine, now: ended }],
      });
      yield* settled;
      yield* TestClock.adjust("2 seconds");
      assert.deepEqual(
        posted.map((notice) => notice.title),
        ["Ship the louder chime"],
      );
      assert.deepEqual(state.snapshot().agents.unseen, [AGENT.id]);

      list({ whole: false, tasks: [], agents: [{ was: ended, now: { ...ended, archivedAt: 2 } }] });
      yield* settled;
      assert.deepEqual(state.snapshot().agents.unseen, []);

      yield* Scope.close(scope, Exit.void);
    }),
);
