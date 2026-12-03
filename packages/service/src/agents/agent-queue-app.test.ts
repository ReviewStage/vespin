import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { claimQueueHead, type QueuedMessageRow } from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent, recordAgentPayer } from "@repo/database/models/agent-store";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, leaveWorkspace, openTaskAgent } from "@repo/database/testing";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_PAYER,
  agentQueueAnswerSchema,
  MANAGER_ROLE,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_API_ERROR, RUN_EVENT, RUN_STATUS, sessionKey } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  AGENT_PICTURE,
  type Answer,
  fakeAgentSessions,
  messagedAgent,
  readAnswer,
  receiptOf,
  request,
  SIZED_PNG,
  sessionCookieOf,
} from "../testing/agents-app-support.js";
import { queueAtTurnEnd, sendQueued } from "./coder-host/agent-queue.js";

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

/**
 * An agent's queue over the agents routes: a message queued while a turn
 * runs waits for the turn's end and opens the next turn, one at a time; a
 * member's change (add, edit, hold, reorder, delete, steer, resume) moves the
 * queue's revision and is answered with the queue; Stop and every other
 * cancel pause it; a refused hand-off keeps the message and pauses with why;
 * and any member who may message the agent may change it, every message in
 * it whoever queued it. Over the harness the agents
 * routes' tests share (`testing/agents-app.ts`). Synthetic accounts, tasks,
 * and words throughout.
 */

it.layer(SUITE)("an agent's queue", (it) => {
  /** Where a change to an agent's queue lands. */
  const AGENT_QUEUE = "/api/agents/queue";

  /** One change to the agent's queue as its owner asks it, and the queue it answers. */
  const queueChanged = (
    ask: (request: Request) => Effect.Effect<Answer>,
    owner: string,
    agentId: string,
    change: WireBoundaryInput,
  ) =>
    Effect.map(
      ask(request(AGENT_QUEUE, owner, { method: "POST", id: agentId, body: change })),
      (answered) => readAnswer(agentQueueAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).queue,
    );

  /** An image and a PDF a queued message may carry. */
  const SHOT = {
    name: "flow.png",
    mediaType: AGENT_ATTACHMENT_TYPE.PNG,
    data: Buffer.from(SIZED_PNG).toString("base64"),
  };

  const SPEC = {
    name: "spec.pdf",
    mediaType: AGENT_ATTACHMENT_TYPE.PDF,
    data: Buffer.from("%PDF-1.4").toString("base64"),
  };

  /** The names of the files the harness was last handed, in order. */
  const handedFiles = (agentSessions: ReturnType<typeof fakeAgentSessions>) =>
    receiptOf(agentSessions.sent.at(-1)?.message.message).flatMap((part) =>
      part.type === "file" ? [part.filename] : [],
    );

  /** A message queued with an image behind the running turn, and held for an edit. */
  const heldWithImage = (agentSessions: ReturnType<typeof fakeAgentSessions>) =>
    Effect.gen(function* () {
      const started = yield* messagedAgent(agentSessions, { running: true });
      const { agent, ask, owner } = started;

      const [message] = (yield* queueChanged(ask, owner, agent.id, {
        change: QUEUE_CHANGE.ADD,
        text: "Match this.",
        id: randomUUID(),
        attachments: [SHOT],
      })).messages;

      assert.ok(message !== undefined);
      yield* queueChanged(ask, owner, agent.id, {
        change: QUEUE_CHANGE.HOLD,
        messageId: message.id,
        held: true,
      });

      return { ...started, message };
    });

  it.effect(
    "a queued image is read by its id as a picture of the agent, by whoever reads the agent alone; an edit saved with other files replaces it, words and all, and the turn's end hands the agent the saved files",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { agent, ask, fetch, owner, other, message, target, writer, turnId, github } =
          yield* heldWithImage(agentSessions);

        const fileId = message.files?.[0]?.id;
        assert.ok(fileId !== undefined, "the queue names the file by an id");

        const read = (bearer: string) =>
          fetch(request(AGENT_PICTURE, bearer, { id: agent.id, picture: fileId }));

        const served = yield* read(owner);
        assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          new Uint8Array(yield* Effect.promise(() => served.arrayBuffer())),
          SIZED_PNG,
        );
        assert.equal(
          (yield* read(other)).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
          "an account that cannot read the agent reads none of its queue's files",
        );

        const saved = yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.EDIT,
          messageId: message.id,
          text: "",
          attachments: [SPEC],
        });

        assert.deepEqual(
          saved.messages.map((each) => [each.text, each.files?.map((file) => file.name)]),
          [["", ["spec.pdf"]]],
        );
        yield* writer.consume(target, {
          kind: RUN_EVENT.TURN_ENDED,
          conversationId: sessionKey(target.conversationId),
          turnId,
          sequence: 2,
          status: RUN_STATUS.SUCCEEDED,
          responseIds: [],
          at: 0,
        });
        const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));
        yield* queueAtTurnEnd(
          (account) => Effect.succeed(agentSessions.agentSessions(`deployment:${account}`)),
          stored,
        ).pipe(Effect.provide(Layer.mergeAll(github.layer, noNetwork)));

        assert.deepEqual(handedFiles(agentSessions), ["spec.pdf"]);
      }),
  );

  /**
   * An agent whose turn ran while the owner queued `texts`, then ended: a
   * hand-off of a queued message as the runner's events route makes it (with
   * GitHub and no network).
   */
  const queuedBehindEndedTurn = (
    agentSessions: ReturnType<typeof fakeAgentSessions>,
    texts: readonly string[],
    ending: typeof RUN_STATUS.SUCCEEDED | typeof RUN_STATUS.FAILED = RUN_STATUS.SUCCEEDED,
    lost?: string,
  ) =>
    Effect.gen(function* () {
      const { agent, ask, owner, other, target, writer, turnId, github, sent } =
        yield* messagedAgent(agentSessions, {
          running: true,
        });

      // A line of the owner's the turn never took, which its failure leaves for a resend.
      if (lost !== undefined) yield* sent(lost);

      for (const text of texts) {
        yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.ADD,
          text,
          id: randomUUID(),
        });
      }

      yield* writer.consume(target, {
        kind: RUN_EVENT.TURN_ENDED,
        conversationId: sessionKey(target.conversationId),
        turnId,
        sequence: 2,
        status: ending,
        responseIds: [],
        at: 0,
      });
      const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));

      const sessionsFor = (account: string) =>
        Effect.succeed(agentSessions.agentSessions(`deployment:${account}`));

      const reach = Layer.mergeAll(github.layer, noNetwork);

      /** One queued message handed on, as a hand-off does once it read the queue's head. */
      const handedOn = (message: QueuedMessageRow, to: Agent = stored) =>
        sendQueued(sessionsFor, to, message).pipe(Effect.provide(reach));

      return { other, handedOn, stored };
    });

  /** How many times the harness was handed words holding `text`. */
  const handedCount = (agentSessions: ReturnType<typeof fakeAgentSessions>, text: string) =>
    agentSessions.sent.filter((each) => JSON.stringify(each.message.message).includes(text)).length;

  it.effect(
    "another agent's line held in a Chief of Staff's queue goes while its starter is a member, and is refused once they left the workspace",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { other, handedOn, stored } = yield* queuedBehindEndedTurn(
          agentSessions,
          ["From billing"],
          RUN_STATUS.FAILED,
          "Owner's own words",
        );

        const sql = yield* SqlClient.SqlClient;
        yield* sql`update agent set manager_role = ${MANAGER_ROLE.CHIEF_OF_STAFF}, serves_user_id = user_id where id = ${stored.id}`;
        const chief = { ...stored, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };
        yield* joinWorkspace(stored.organizationId, other);
        const sending = yield* openTaskAgent(other, stored.organizationId, stored.taskId ?? "");

        const sender = {
          kind: MESSAGE_SENDER.AGENT,
          agentId: sending,
          name: "Billing",
          model: "m",
        };

        const head = Option.getOrThrow(yield* claimQueueHead(stored.id));
        const held = { ...head, line: { ...head.line, sender } };
        yield* leaveWorkspace(stored.organizationId, other);
        const refused = yield* Effect.flip(handedOn(held, chief));

        assert.equal(refused.error, HOSTED_API_ERROR.NOT_PERMITTED);
        assert.equal(handedCount(agentSessions, "From billing"), 0);
        // Note that the refused line hands nothing at all, the owner's line its failed turn lost among it.
        assert.equal(handedCount(agentSessions, "Owner's own words"), 1);
        yield* joinWorkspace(stored.organizationId, other);
        yield* handedOn(held, chief);
        assert.equal(handedCount(agentSessions, "From billing"), 1);
        // Note that a send of the delivered line again, as a retry past a lapsed claim makes, reads as the repeat it is though its sender left since.
        yield* leaveWorkspace(stored.organizationId, other);
        yield* handedOn(held, chief);
        assert.equal(handedCount(agentSessions, "From billing"), 1);
      }),
  );

  it.effect(
    "a teammate who may message the agent queues behind its turn and edits its starter's message, which stays the starter's, unless the agent runs on its starter's Google AI plan or own Mac",
    () =>
      Effect.gen(function* () {
        const opened = yield* messagedAgent(fakeAgentSessions(), { running: true });
        yield* joinWorkspace(opened.task.workspaceId, opened.other);
        const { agent, ask, owner, other } = opened;

        /** One change as the teammate asks it from their browser, and how it was answered. */
        const teammateAsks = (change: WireBoundaryInput) =>
          ask(
            request(AGENT_QUEUE, undefined, {
              method: "POST",
              id: agent.id,
              cookie: sessionCookieOf(other),
              body: change,
            }),
          );

        const [starters] = (yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.ADD,
          text: "Open the pull request.",
          id: randomUUID(),
        })).messages;

        assert.ok(starters !== undefined);

        yield* teammateAsks({ change: QUEUE_CHANGE.ADD, text: "Also the docs.", id: randomUUID() });

        const edited = readAnswer(
          agentQueueAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* teammateAsks({
            change: QUEUE_CHANGE.EDIT,
            messageId: starters.id,
            text: "Open the pull request as a draft.",
          }),
        ).queue;

        assert.deepEqual(
          edited.messages.map(({ text, queuedBy }) => [text, queuedBy]),
          [
            ["Open the pull request as a draft.", owner],
            ["Also the docs.", other],
          ],
        );
        // On its starter's Google AI plan, the teammate's edit is refused, since the message would go as the starter's.
        yield* recordAgentPayer(owner, agent.id, AGENT_PAYER.GEMINI_SUBSCRIPTION, null);

        const planRefused = yield* teammateAsks({
          change: QUEUE_CHANGE.EDIT,
          messageId: starters.id,
          text: "Merge it.",
        });

        assert.equal(planRefused.status, HOSTED_HTTP_STATUS.FORBIDDEN);
        yield* recordAgentPayer(owner, agent.id, AGENT_PAYER.CLAUDE_SUBSCRIPTION, null);
        const sql = yield* SqlClient.SqlClient;
        yield* sql`update agent set machine = 'device' where id = ${agent.id}`;

        const refused = yield* teammateAsks({
          change: QUEUE_CHANGE.DELETE,
          messageId: starters.id,
        });

        assert.equal(refused.status, HOSTED_HTTP_STATUS.FORBIDDEN);
      }),
  );
});
