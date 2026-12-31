import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  type AgentPendingApproval,
  APPROVAL_ANSWER,
  APPROVAL_STATUS,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_CALL_FAILURE,
  type AgentPullRequestWriteAnswerView,
  PULL_REQUEST_PART,
} from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  CONVERSATION_ENTRY,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  FILE_VIEWED_STATE,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
  REACTION,
} from "@repo/features/pull-request-write-wire";
import { taskSummaryOf } from "@repo/features/task-list-live";
import type { WorkspaceToolsAnswer } from "@repo/features/workspace-tools-wire";
import { entityPool, ephemeral, NOT_KEPT } from "@repo/sync";
import { TURN_STATUS } from "@repo/wire";
import { MANAGER_BACKGROUND_KIND } from "@repo/wire/agents";
import { Deferred, Effect, Fiber, Queue } from "effect";
import { vi } from "vitest";
import { AGENT, taskListCollections } from "./task-list-collections.js";
import type { AgentRow } from "./task-list-rows.js";
import { TASK_RECORD } from "./task-record-kept.js";
import {
  AGENT_ID,
  AGENT as AGENT_SUMMARY,
  settled,
  subject,
  TASK_ID,
  WORKSPACE_ID,
} from "./testing/agents-subject.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

const KEY = "7c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5";

const OUTSIDE = "9d2e3f4a-5b6c-4d7e-8f90-91a2b3c4d5e6";

const TURN = "turn-1";

const APPROVAL: AgentPendingApproval = {
  id: "8d2e3f4a-5b6c-4d7e-9f80-91a2b3c4d5e6",
  toolUseId: "tool-1",
  toolName: "Bash",
  title: "Run a command",
  input: { command: "ls" },
  askedAt: 1,
};

const RUNNING: AgentRow = {
  ...agentListRow(TASK_ID, 1_000),
  id: AGENT_ID,
  turnId: TURN,
  turnStatus: TURN_STATUS.RUNNING,
  cancelRequested: false,
  pendingApprovals: [APPROVAL],
};

const REFUSED = { failure: AGENT_CALL_FAILURE.NOT_PERMITTED } as const;

const listed = Effect.gen(function* () {
  const pool = yield* entityPool({
    mintKey: () => "write-key",
    replayRefused: Effect.void,
  });

  const list = yield* taskListCollections({
    pool,
    draw: () => undefined,
    txWait: () => undefined,
    readAgain: () => Effect.succeed(undefined),
  });

  yield* list.keptRestored;
  yield* list.answer(
    { tasks: [planListRow(TASK_ID, "Release")], agents: [RUNNING] },
    undefined,
    undefined,
    undefined,
  );

  const harness = yield* subject({
    pool,
    agentListed: () => AGENT_SUMMARY,
  });

  return {
    ...harness,
    list,
    pool,
    row: (id = AGENT_ID) => pool.row(AGENT, id),
  };
});

const held = <Answer>() => Deferred.make<Answer>();

type StartAnswer =
  | { readonly agent: typeof AGENT_SUMMARY; readonly txid?: string }
  | typeof REFUSED;

const madeAs = (id: string) => ({ ...AGENT_SUMMARY, id, status: AGENT_STATUS.STARTING });

it.effect(
  "a start draws its agent on the press under the id it sends, stands once the service made it, and goes where refused",
  () =>
    Effect.gen(function* () {
      const { acts, client, list, row } = yield* listed;
      const answer = yield* held<StartAnswer>();

      const sent = vi.spyOn(client, "start").mockReturnValue(Deferred.await(answer));

      const starting = yield* Effect.forkChild(
        acts.AGENTS_START({
          taskId: TASK_ID,
          idempotencyKey: KEY,
          prompt: "Ship it",
          model: "openai/gpt-5.5",
        }),
      );

      yield* settled;
      const pressed = row(KEY);

      assert.deepEqual(
        [pressed?.pending, pressed?.taskId, pressed?.workspaceId, pressed?.model],
        [true, TASK_ID, "workspace-personal", "openai/gpt-5.5"],
      );
      assert.equal(list.holds(KEY), true, "the list shows it");
      assert.equal(sent.mock.calls[0]?.[1].id, KEY);

      yield* Deferred.succeed(answer, { agent: madeAs(KEY) });
      yield* Fiber.join(starting);
      yield* settled;
      assert.deepEqual([row(KEY)?.id, row(KEY)?.pending], [KEY, undefined]);

      const refusedKey = "8c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5";
      sent.mockReturnValue(Effect.succeed(REFUSED));
      const refused = yield* acts.AGENTS_START({ taskId: TASK_ID, idempotencyKey: refusedKey });
      yield* settled;
      assert.deepEqual([refused, row(refusedKey)], [REFUSED, undefined]);
    }),
);

it.effect(
  "an agent continuing another draws beside its source, and gives way to the agent the service had made for the press",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();

      const { acts, client } = yield* subject({
        pool,
        agentListed: () => ({ ...AGENT_SUMMARY, taskId: TASK_ID, workspaceId: WORKSPACE_ID }),
      });

      yield* taskListCollections({
        pool,
        draw: () => undefined,
        txWait: () => undefined,
        readAgain: () => Effect.succeed(undefined),
      });
      const answer = yield* held<StartAnswer>();
      vi.spyOn(client, "startFrom").mockReturnValue(Deferred.await(answer));

      const starting = yield* Effect.forkChild(
        acts.AGENTS_START({ idempotencyKey: KEY, from: { agentId: AGENT_ID } }),
      );

      yield* settled;
      const pressed = pool.row(AGENT, KEY);
      yield* Deferred.succeed(answer, { agent: madeAs(AGENT_ID) });
      yield* Fiber.join(starting);
      yield* settled;

      assert.deepEqual(
        [pressed?.taskId, pressed?.model, pressed?.pending],
        [TASK_ID, AGENT_SUMMARY.model, true],
      );
      assert.equal(pool.row(AGENT, KEY), undefined);
    }),
);

it.effect("a start on an open task the list does not hold draws from the task's own record", () =>
  Effect.gen(function* () {
    const { acts, client, pool, row } = yield* listed;

    const records = yield* pool.stand(TASK_RECORD, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.PENDING),
    });

    yield* records.answer([
      {
        ...taskSummaryOf(planListRow(OUTSIDE, "Old release"), undefined),
        description: { body: "", assumptions: [] },
      },
    ]);
    vi.spyOn(client, "start").mockReturnValue(Effect.never);
    yield* Effect.forkChild(acts.AGENTS_START({ taskId: OUTSIDE, idempotencyKey: KEY }));
    yield* settled;

    assert.deepEqual(
      [row(KEY)?.taskId, row(KEY)?.workspaceId, row(KEY)?.pending],
      [OUTSIDE, "workspace-personal", true],
    );
  }),
);

it.effect("a created Manager draws on the press, stands once made, and goes where refused", () =>
  Effect.gen(function* () {
    const { acts, client, row } = yield* listed;
    const answer = yield* held<StartAnswer>();
    const sent = vi.spyOn(client, "createManager").mockReturnValue(Deferred.await(answer));

    const request = {
      idempotencyKey: KEY,
      workspaceId: WORKSPACE_ID,
      name: "Release",
      personalName: "Ada",
      model: "openai/gpt-5.5",
      effort: "high",
      runsOn: { machine: AGENT_MACHINE.VERCEL },
    };

    const creating = yield* Effect.forkChild(acts.AGENTS_CREATE_MANAGER(request));
    yield* settled;
    const pressed = row(KEY);

    assert.deepEqual(
      [pressed?.kind, pressed?.title, pressed?.personalName, pressed?.taskId, pressed?.pending],
      [AGENT_KIND.MANAGER, "Release", "Ada", null, true],
    );
    assert.equal(sent.mock.calls[0]?.[0].id, KEY);

    yield* Deferred.succeed(answer, {
      agent: { ...madeAs(KEY), title: "Release", personalName: "Grace" },
    });
    yield* Fiber.join(creating);
    yield* settled;
    assert.deepEqual(
      [row(KEY)?.title, row(KEY)?.personalName, row(KEY)?.pending],
      ["Release", "Grace", undefined],
    );

    vi.spyOn(client, "changeManager").mockReturnValue(Effect.never);
    yield* Effect.forkChild(acts.AGENTS_MANAGER_CHANGE({ agentId: KEY, personalName: "" }));
    yield* settled;
    assert.equal(row(KEY)?.personalName, null);

    const background = { kind: MANAGER_BACKGROUND_KIND.WASH };
    yield* Effect.forkChild(acts.AGENTS_MANAGER_CHANGE({ agentId: KEY, background }));
    yield* settled;
    assert.deepEqual(row(KEY)?.background, background);

    const refusedKey = "8c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5";
    sent.mockReturnValue(Effect.succeed(REFUSED));
    yield* acts.AGENTS_CREATE_MANAGER({ ...request, idempotencyKey: refusedKey });
    yield* settled;
    assert.equal(row(refusedKey), undefined);
  }),
);

it.effect("a manager's photo is sent apart from its other changes and draws once kept", () =>
  Effect.gen(function* () {
    const { acts, client, row } = yield* listed;
    const photo = { upload: "signed", mediaType: "image/jpeg" } as const;

    const background = {
      kind: MANAGER_BACKGROUND_KIND.PHOTO,
      dark: "0197f3a0-0000-7000-8000-00000000000d",
      light: "0197f3a0-0000-7000-8000-00000000000e",
    };

    const kept = vi.spyOn(client, "managerPhoto").mockReturnValue(Effect.succeed(REFUSED));
    assert.deepEqual(yield* acts.AGENTS_MANAGER_CHANGE({ agentId: AGENT_ID, photo }), REFUSED);

    kept.mockReturnValue(Effect.succeed({ background }));
    yield* Effect.forkChild(acts.AGENTS_MANAGER_CHANGE({ agentId: AGENT_ID, photo }));
    yield* settled;
    assert.deepEqual(row()?.background, background);
    assert.deepEqual(kept.mock.calls[1], [AGENT_ID, photo]);
  }),
);

it.effect(
  "a stop reads as canceled on the press, holds once taken, and goes back where refused or where a turn still runs",
  () =>
    Effect.gen(function* () {
      const { acts, client, row } = yield* listed;
      const answer = yield* held<StartAnswer>();
      const sent = vi.spyOn(client, "stop").mockReturnValue(Deferred.await(answer));

      const stopping = yield* Effect.forkChild(acts.AGENTS_STOP({ agentId: AGENT_ID }));
      yield* settled;
      const pressed = row()?.cancelRequested;
      yield* Deferred.succeed(answer, REFUSED);
      yield* Fiber.join(stopping);
      yield* settled;
      const refused = row()?.cancelRequested;

      sent.mockReturnValue(
        Effect.succeed({ agent: { ...AGENT_SUMMARY, status: AGENT_STATUS.RUNNING } }),
      );
      yield* acts.AGENTS_STOP({ agentId: AGENT_ID });
      yield* settled;
      const working = row()?.cancelRequested;

      sent.mockReturnValue(
        Effect.succeed({ agent: { ...AGENT_SUMMARY, status: AGENT_STATUS.CANCELED } }),
      );
      yield* acts.AGENTS_STOP({ agentId: AGENT_ID });
      yield* settled;

      assert.deepEqual(
        { pressed, refused, working, taken: row()?.cancelRequested },
        { pressed: true, refused: false, working: false, taken: true },
      );
    }),
);

it.effect(
  "an answered approval leaves on the press, stays gone once taken or settled elsewhere, and waits again where refused",
  () =>
    Effect.gen(function* () {
      const { acts, client, list, row } = yield* listed;
      const waiting = () => row()?.pendingApprovals?.map(({ id }) => id);

      const press = acts.AGENTS_ANSWER_APPROVAL({
        agentId: AGENT_ID,
        approvalId: APPROVAL.id,
        answer: APPROVAL_ANSWER.ALLOW,
      });

      const answer = yield* held<typeof REFUSED>();
      const sent = vi.spyOn(client, "answerApproval").mockReturnValue(Deferred.await(answer));
      const answering = yield* Effect.forkChild(press);
      yield* settled;
      const pressed = waiting();
      yield* Deferred.succeed(answer, REFUSED);
      yield* Fiber.join(answering);
      yield* settled;
      const refused = waiting();

      sent.mockReturnValue(
        Effect.succeed({
          failure: AGENT_CALL_FAILURE.NOT_FOUND,
          approvalStatus: APPROVAL_STATUS.DENIED,
        }),
      );
      yield* press;
      yield* settled;
      const elsewhere = waiting();

      yield* list.answer({ tasks: [], agents: [RUNNING] }, undefined, undefined, undefined);
      sent.mockReturnValue(
        Effect.succeed({ approval: { id: APPROVAL.id, status: APPROVAL_STATUS.ALLOWED } }),
      );
      yield* press;
      yield* settled;

      assert.deepEqual(
        { pressed, refused, elsewhere, taken: waiting() },
        { pressed: [], refused: [APPROVAL.id], elsewhere: [], taken: [] },
      );
    }),
);

const PULL_REQUEST = { workspaceId: WORKSPACE_ID, repository: "acme/relay", number: 42 };

const HEART = { content: REACTION.HEART, count: 1, mine: false };

const HEART_MINE = { ...HEART, count: 2, mine: true };

const DONE = { outcome: PULL_REQUEST_WRITE_OUTCOME.DONE } as const;

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const reactable = Effect.gen(function* () {
  const reads: Deferred.Deferred<void>[] = [];
  const answers = yield* Queue.unbounded<AgentPullRequestWriteAnswerView>();
  const sent: string[] = [];
  const service = { reaction: HEART, holdsReads: false };

  const harness = yield* subject({
    pullRequests: {
      overviewConversation: () =>
        Effect.gen(function* () {
          const reactions = [service.reaction];

          if (service.holdsReads) {
            const read = yield* Deferred.make<void>();
            reads.push(read);
            yield* Deferred.await(read);
          }

          return {
            pullRequest: {
              reviewers: [],
              conversation: [
                {
                  id: "IC_1",
                  kind: CONVERSATION_ENTRY.COMMENT,
                  by: { login: "octo-dev", bot: false },
                  html: null,
                  body: "Ship it",
                  at: 1,
                  url: "https://github.com/acme/relay/pull/42#IC_1",
                  subject: "IC_1",
                  reactions,
                },
              ],
              earlier: 0,
            },
          };
        }),
      action: (_key, { action }) =>
        Effect.suspend(() => {
          sent.push(action);

          return Queue.take(answers);
        }),
    },
  });

  const part = { part: PULL_REQUEST_PART.CONVERSATION, ...PULL_REQUEST };

  yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
  yield* settled;

  return {
    service,
    sent,
    reads,
    drawn: () => {
      const rows = harness
        .pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION)
        .at(-1)?.[WORKSPACE_ID]?.["acme/relay"]?.["42"]?.rows;

      assert.ok(rows !== undefined && !("failure" in rows));

      return rows.pullRequest?.conversation[0]?.reactions?.[0];
    },
    press: Effect.andThen(
      Effect.forkChild(
        harness.acts.PULL_REQUESTS_ACTION({
          ...PULL_REQUEST,
          request: {
            action: PULL_REQUEST_ACTION.ADD_REACTION,
            subject: "IC_1",
            content: REACTION.HEART,
          },
        }),
      ),
      settled,
    ),
    answer: (answer: AgentPullRequestWriteAnswerView) =>
      Effect.andThen(Queue.offer(answers, answer), settled),
    reread: Effect.andThen(
      Effect.forkChild(harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part)),
      settled,
    ),
  };
});

it.effect(
  "a reaction counts on the press, through a read that lands before its answer, and goes back where refused",
  () =>
    Effect.gen(function* () {
      const { press, reread, answer, drawn } = yield* reactable;
      yield* press;
      const pressed = drawn();
      yield* reread;
      const read = drawn();
      yield* answer(UNANSWERED);
      const refused = drawn();
      yield* press;
      yield* answer(DONE);

      assert.deepEqual(
        { pressed, read, refused, taken: drawn() },
        { pressed: HEART_MINE, read: HEART_MINE, refused: HEART, taken: HEART_MINE },
      );
    }),
);

it.effect(
  "a taken reaction stands through a read begun before it was taken, and gives way to one begun after",
  () =>
    Effect.gen(function* () {
      const { press, reread, answer, drawn, reads, service } = yield* reactable;
      service.holdsReads = true;
      yield* press;
      yield* reread;
      yield* answer(DONE);
      const early = reads.at(-1);
      assert.ok(early !== undefined);
      service.holdsReads = false;
      yield* Deferred.succeed(early, undefined);
      yield* settled;
      const stale = drawn();
      service.reaction = { ...HEART, count: 5, mine: false };
      yield* reread;

      assert.deepEqual({ stale, fresh: drawn() }, { stale: HEART_MINE, fresh: service.reaction });
    }),
);

it.effect(
  "a press repeated before its view redraws toggles back, and a refused one returns to what the service last took",
  () =>
    Effect.gen(function* () {
      const { press, answer, drawn, sent } = yield* reactable;
      yield* press;
      yield* press;
      const twice = drawn();
      yield* answer(DONE);
      yield* answer(UNANSWERED);

      assert.deepEqual(
        { twice, sent, after: drawn() },
        {
          twice: HEART,
          sent: [PULL_REQUEST_ACTION.ADD_REACTION, PULL_REQUEST_ACTION.REMOVE_REACTION],
          after: HEART_MINE,
        },
      );
    }),
);

it.effect(
  "a file marked viewed is drawn on the press, through a read begun before its answer, beside another file's press, and goes back where refused",
  () =>
    Effect.gen(function* () {
      const answers = yield* Queue.unbounded<AgentPullRequestWriteAnswerView>();
      const relay = { path: "src/relay.ts", state: FILE_VIEWED_STATE.DISMISSED };
      const wire = { path: "src/wire.ts", state: FILE_VIEWED_STATE.UNVIEWED };
      const sent: string[] = [];

      const harness = yield* subject({
        pullRequests: {
          viewed: () => Effect.succeed({ ...DONE, files: [relay, wire] }),
          action: (_key, request) =>
            Effect.suspend(() => {
              if ("path" in request) sent.push(`${request.action} ${request.path}`);

              return Queue.take(answers);
            }),
        },
      });

      const part = { part: PULL_REQUEST_PART.VIEWED, ...PULL_REQUEST };
      const live = harness.acts.PULL_REQUESTS_PART_FOLLOW.live?.(part);
      assert.ok(live);
      assert.equal(live.slice, LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED);
      assert.equal(live.read, undefined);
      const streamed: unknown[] = [];
      live.subscribe(() => streamed.push(live.read));
      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
      yield* settled;
      assert.deepEqual(streamed, [{ rows: { ...DONE, files: [relay, wire] } }]);

      const drawn = () => {
        const rows = harness.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED).at(-1)?.[
          WORKSPACE_ID
        ]?.["acme/relay"]?.["42"]?.rows;

        assert.ok(rows !== undefined && "files" in rows);
        assert.deepEqual(live.read, { rows });
        assert.deepEqual(streamed.at(-1), { rows });

        return rows.files.map(({ state }) => state);
      };

      const mark = (path: string) =>
        Effect.andThen(
          Effect.forkChild(
            harness.acts.PULL_REQUESTS_ACTION({
              ...PULL_REQUEST,
              request: { action: PULL_REQUEST_ACTION.MARK_FILE_VIEWED, path },
            }),
          ),
          settled,
        );

      yield* mark(relay.path);
      yield* mark(wire.path);
      const pressed = drawn();
      yield* Effect.forkChild(harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part));
      yield* settled;
      const read = drawn();
      yield* Queue.offer(answers, UNANSWERED);
      yield* settled;

      const { VIEWED, DISMISSED } = FILE_VIEWED_STATE;
      assert.deepEqual(
        { pressed, read, refused: drawn(), sent },
        {
          pressed: [VIEWED, VIEWED],
          read: [VIEWED, VIEWED],
          refused: [DISMISSED, VIEWED],
          sent: [relay, wire].map(({ path }) => `${PULL_REQUEST_ACTION.MARK_FILE_VIEWED} ${path}`),
        },
      );
    }),
);

it.effect(
  "a file marked viewed twice before a window heard of the first press is marked, then unmarked",
  () =>
    Effect.gen(function* () {
      const file = { path: "src/relay.ts", state: FILE_VIEWED_STATE.UNVIEWED };
      const sent: string[] = [];

      const harness = yield* subject({
        pullRequests: {
          viewed: () => Effect.succeed({ ...DONE, files: [file] }),
          action: (_key, request) =>
            Effect.sync(() => {
              sent.push(request.action);

              return DONE;
            }),
        },
      });

      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold({
        part: PULL_REQUEST_PART.VIEWED,
        ...PULL_REQUEST,
      });
      yield* settled;

      const mark = harness.acts.PULL_REQUESTS_ACTION({
        ...PULL_REQUEST,
        request: { action: PULL_REQUEST_ACTION.MARK_FILE_VIEWED, path: file.path },
      });

      yield* Effect.all([mark, mark], { concurrency: "unbounded" });

      const rows = harness.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED).at(-1)?.[
        WORKSPACE_ID
      ]?.["acme/relay"]?.["42"]?.rows;

      assert.deepEqual(
        { sent, files: rows !== undefined && "files" in rows ? rows.files : undefined },
        {
          sent: [PULL_REQUEST_ACTION.MARK_FILE_VIEWED, PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED],
          files: [file],
        },
      );
    }),
);

it.effect.each([
  { to: "a coding agent", act: "AGENTS_MESSAGE" },
  { to: "a Manager's chat", act: "AGENTS_CHAT_SEND" },
] as const)(
  "a clear waits behind a message sent to $to before it, and holds one sent after",
  ({ act }) =>
    Effect.gen(function* () {
      const { acts, client } = yield* listed;
      const order: string[] = [];
      const first = yield* Deferred.make<void>();
      const clearing = yield* Deferred.make<void>();

      const taken = (text: string) =>
        Effect.gen(function* () {
          order.push(text);

          if (text === "before") yield* Deferred.await(first);
        });

      vi.spyOn(client, "message").mockImplementation((_agentId, { text }) =>
        Effect.as(taken(text), { agent: AGENT_SUMMARY }),
      );

      vi.spyOn(client, "chatSend").mockImplementation((_agentId, { text }) =>
        Effect.as(taken(text), REFUSED),
      );

      vi.spyOn(client, "clear").mockImplementation(() =>
        Effect.gen(function* () {
          order.push("clear");
          yield* Deferred.await(clearing);

          return REFUSED;
        }),
      );

      const message = (text: string, clientKey: string) =>
        Effect.forkChild(acts[act]({ agentId: AGENT_ID, text, clientKey }));

      yield* message("before", KEY);
      yield* settled;
      yield* Effect.forkChild(acts.AGENTS_CLEAR({ agentId: AGENT_ID }));
      yield* settled;
      yield* message("after", "8c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5");
      yield* settled;
      const waiting = [...order];
      yield* Deferred.succeed(first, undefined);
      yield* settled;
      const cleared = [...order];
      yield* Deferred.succeed(clearing, undefined);
      yield* settled;

      assert.deepEqual(
        { waiting, cleared, order },
        {
          waiting: ["before"],
          cleared: ["before", "clear"],
          order: ["before", "clear", "after"],
        },
      );
    }),
);

it.effect(
  "an agent's pin, its move, and its unpin go one at a time in the order they were pressed, a refused one included",
  () =>
    Effect.gen(function* () {
      const { acts, client, row } = yield* listed;
      const answers = [yield* held<typeof REFUSED>(), yield* held<typeof REFUSED>()];

      const sent = vi.spyOn(client, "pin").mockImplementation(() =>
        Effect.suspend(() => {
          const answer = answers[sent.mock.calls.length - 1];

          return answer === undefined ? Effect.succeed(REFUSED) : Deferred.await(answer);
        }),
      );

      const asks = [{ pinned: true }, { pinned: true, position: "a1" }, { pinned: false }];

      const pressed = yield* Effect.forEach(asks, (ask) =>
        Effect.gen(function* () {
          const pressing = yield* Effect.forkChild(acts.AGENTS_PIN({ agentId: AGENT_ID, ...ask }));
          yield* settled;

          return { pressing, drawn: [row()?.pinnedAt != null, row()?.pinPosition ?? null] };
        }),
      );

      assert.deepEqual(
        pressed.map(({ drawn }) => drawn),
        [
          [true, null],
          [true, "a1"],
          [false, null],
        ],
        "each is drawn on its press",
      );

      const asked = () => sent.mock.calls.map(([, request]) => request);
      assert.deepEqual(asked(), asks.slice(0, 1));

      for (const [at, answer] of answers.entries()) {
        yield* Deferred.succeed(answer, REFUSED);
        yield* settled;
        assert.deepEqual(asked(), asks.slice(0, at + 2));
      }

      yield* Effect.forEach(pressed, ({ pressing }) => Fiber.join(pressing));
      assert.equal(row()?.pinnedAt ?? null, null, "a refused pin goes back");
    }),
);

it.effect(
  "a default machine picked is drawn and streamed on the press, and goes back where refused",
  () =>
    Effect.gen(function* () {
      const answer = yield* held<typeof REFUSED>();
      const owner = { userId: "user-dana", name: "Dana" };
      const mini = { id: "machine-mini", name: "Mini" };
      const studio = { id: "machine-studio", name: "Studio" };

      const tools: WorkspaceToolsAnswer = {
        machines: [mini, studio].map((machine) => ({ ...machine, owner, online: true })),
        runOnMac: { on: true, owner, machine: mini },
      };

      const { acts } = yield* subject({
        agentListed: () => AGENT_SUMMARY,
        agentClient: {
          workspaceTools: () => Effect.succeed(tools),
          setDefaultMachine: () => Deferred.await(answer),
        },
      });

      const live = acts.AGENTS_WORKSPACE_TOOLS_FOLLOW.live?.({ agentId: AGENT_ID });
      assert.ok(live);
      const streamed: unknown[] = [];
      live.subscribe(() => streamed.push(live.read));
      yield* acts.AGENTS_WORKSPACE_TOOLS_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;

      const picking = yield* Effect.forkChild(
        acts.AGENTS_SET_DEFAULT_MACHINE({ agentId: AGENT_ID, machineId: studio.id }),
      );

      yield* settled;
      yield* Deferred.succeed(answer, REFUSED);
      yield* Fiber.join(picking);
      yield* settled;

      const picked = { ...tools, runOnMac: { ...tools.runOnMac, machine: studio } };
      assert.deepEqual(streamed, [{ rows: tools }, { rows: picked }, { rows: tools }]);
    }),
);
