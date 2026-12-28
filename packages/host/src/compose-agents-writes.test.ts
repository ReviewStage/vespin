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
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
  REACTION,
} from "@repo/features/pull-request-write-wire";
import { taskSummaryOf } from "@repo/features/task-list-live";
import { entityPool } from "@repo/sync";
import { TURN_STATUS } from "@repo/wire";
import { Deferred, Effect, Fiber } from "effect";
import { vi } from "vitest";
import { AGENT, taskListCollections } from "./task-list-collections.js";
import type { AgentRow } from "./task-list-rows.js";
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
    tasksListed: (ids) =>
      ids.includes(TASK_ID) ? [taskSummaryOf(planListRow(TASK_ID, "Release"), undefined)] : [],
  });

  return {
    ...harness,
    list,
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

it.effect("a created Manager draws on the press, stands once made, and goes where refused", () =>
  Effect.gen(function* () {
    const { acts, client, row } = yield* listed;
    const answer = yield* held<StartAnswer>();
    const sent = vi.spyOn(client, "createManager").mockReturnValue(Deferred.await(answer));

    const request = {
      idempotencyKey: KEY,
      workspaceId: WORKSPACE_ID,
      name: "Release",
      model: "openai/gpt-5.5",
      effort: "high",
      runsOn: { machine: AGENT_MACHINE.VERCEL },
    };

    const creating = yield* Effect.forkChild(acts.AGENTS_CREATE_MANAGER(request));
    yield* settled;
    const pressed = row(KEY);

    assert.deepEqual(
      [pressed?.kind, pressed?.title, pressed?.taskId, pressed?.pending],
      [AGENT_KIND.MANAGER, "Release", null, true],
    );
    assert.equal(sent.mock.calls[0]?.[0].id, KEY);

    yield* Deferred.succeed(answer, { agent: { ...madeAs(KEY), title: "Release" } });
    yield* Fiber.join(creating);
    yield* settled;
    assert.deepEqual([row(KEY)?.title, row(KEY)?.pending], ["Release", undefined]);

    const refusedKey = "8c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5";
    sent.mockReturnValue(Effect.succeed(REFUSED));
    yield* acts.AGENTS_CREATE_MANAGER({ ...request, idempotencyKey: refusedKey });
    yield* settled;
    assert.equal(row(refusedKey), undefined);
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

it.effect(
  "a reaction counts on the press, through a read that lands before its answer, and goes back where refused",
  () =>
    Effect.gen(function* () {
      const reactions = [{ content: REACTION.HEART, count: 1, mine: false }];
      const mine = [{ content: REACTION.HEART, count: 2, mine: true }];
      const answer = yield* held<AgentPullRequestWriteAnswerView>();
      let refuses = true;

      const harness = yield* subject({
        pullRequests: {
          overviewConversation: () =>
            Effect.succeed({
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
                    reactions: refuses ? reactions : mine,
                  },
                ],
                earlier: 0,
              },
            }),
          action: (): Effect.Effect<AgentPullRequestWriteAnswerView> =>
            refuses
              ? Deferred.await(answer)
              : Effect.succeed({ outcome: PULL_REQUEST_WRITE_OUTCOME.DONE }),
        },
      });

      const part = { part: PULL_REQUEST_PART.CONVERSATION, ...PULL_REQUEST };

      const drawn = () => {
        const rows = harness
          .pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION)
          .at(-1)?.[WORKSPACE_ID]?.["acme/relay"]?.["42"]?.rows;

        assert.ok(rows !== undefined && !("failure" in rows));

        return rows.pullRequest?.conversation[0]?.reactions;
      };

      const press = () =>
        harness.acts.PULL_REQUESTS_ACTION({
          ...PULL_REQUEST,
          request: {
            action: PULL_REQUEST_ACTION.ADD_REACTION,
            subject: "IC_1",
            content: REACTION.HEART,
          },
        });

      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
      yield* settled;
      const reacting = yield* Effect.forkChild(press());
      yield* settled;
      const pressed = drawn();
      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part);
      yield* settled;
      const reread = drawn();
      yield* Deferred.succeed(answer, { failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* Fiber.join(reacting);
      yield* settled;
      const refused = drawn();
      refuses = false;
      yield* press();
      yield* settled;

      assert.deepEqual(
        { pressed, reread, refused, taken: drawn() },
        { pressed: mine, reread: mine, refused: reactions, taken: mine },
      );
    }),
);
