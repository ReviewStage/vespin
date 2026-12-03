import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  claimQueueHead,
  type QueuedMessageRow,
  readAgentQueue,
} from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent, recordAgentPayer } from "@repo/database/models/agent-store";
import { sentLineStands } from "@repo/database/models/message-reads";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, leaveWorkspace, openTaskAgent } from "@repo/database/testing";
import { AGENT_QUEUE_BOUNDS, QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_PAYER,
  agentMessagesAnswerSchema,
  agentQueueAnswerSchema,
  MANAGER_ROLE,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_API_ERROR, RUN_EVENT, RUN_STATUS, sessionKey } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  AGENT_MESSAGES,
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
import { SESSION_SEND_OUTCOME } from "./sessions/agent-sessions.js";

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
  /** Where an open of the agent, its own page, lands. */
  const AGENT_OPEN = "/api/agents/agent";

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

  it.effect(
    "messages queued behind the running turn wait there, edited, held, and put in order, none of them sent, and read on the agent's transcript",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { agent, ask, owner } = yield* messagedAgent(agentSessions, { running: true });
        const sentBefore = agentSessions.sent.length;

        for (const text of ["First", "Second", "Third"]) {
          yield* queueChanged(ask, owner, agent.id, {
            change: QUEUE_CHANGE.ADD,
            text,
            id: randomUUID(),
          });
        }

        const [first, second, third] = (yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.RESUME,
        })).messages;

        assert.ok(first !== undefined && second !== undefined && third !== undefined);
        yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.EDIT,
          messageId: second.id,
          text: "Second, reworded",
        });
        yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.REORDER,
          order: [third.id, first.id, second.id],
        });
        yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.HOLD,
          messageId: first.id,
          held: true,
        });

        assert.equal(agentSessions.sent.length, sentBefore, "nothing goes while the turn runs");

        const page = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        );

        assert.deepEqual(
          page.queue?.messages.map((message) => [message.text, message.editing ?? false]),
          [
            ["Third", false],
            ["First", true],
            ["Second, reworded", false],
          ],
        );
      }),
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

  it.effect(
    "a message queued while the agent stands idle goes at once as its member's own message, under its own key, and leaves the queue",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { agent, ask, owner, target } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const id = randomUUID();

        const queue = yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.ADD,
          text: "Now the dark variant.",
          id,
        });

        assert.deepEqual(queue.messages, []);
        assert.ok(
          JSON.stringify(agentSessions.sent.at(-1)?.message.message).includes(
            "Now the dark variant.",
          ),
        );
        assert.equal(yield* sentLineStands(owner, target.conversationId, sentLineId(id)), true);
      }),
  );

  /**
   * An agent whose turn ran while the owner queued `texts`, then ended: the
   * queue at that end as the runner's events route hands it on (with GitHub
   * and no network), and the queue as the owner reads it on the transcript.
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
      const turnEnded = queueAtTurnEnd(sessionsFor, stored).pipe(Effect.provide(reach));

      /** One queued message handed on, as a hand-off does once it read the queue's head. */
      const handedOn = (message: QueuedMessageRow, to: Agent = stored) =>
        sendQueued(sessionsFor, to, message).pipe(Effect.provide(reach));

      // Note that the read at once says whether it would have held, and when the clock alone moves it, which the page itself does not carry.
      const queued = Effect.map(
        ask(request(AGENT_MESSAGES, owner, { id: agent.id, wait: "none" })),
        (answered) => {
          // SAFETY: the route answers a page as a JSON object.
          const {
            holds: _holds,
            wakeIn: _wakeIn,
            ...page
          } = answered.body as Record<string, WireBoundaryInput>;

          return readAnswer(agentMessagesAnswerSchema, HOSTED_HTTP_STATUS.OK, {
            status: answered.status,
            body: page,
          }).queue;
        },
      );

      return { agent, ask, owner, other, turnEnded, handedOn, queued, stored };
    });

  /** How many times the harness was handed words holding `text`. */
  const handedCount = (agentSessions: ReturnType<typeof fakeAgentSessions>, text: string) =>
    agentSessions.sent.filter((each) => JSON.stringify(each.message.message).includes(text)).length;

  it.effect(
    "at the turn's end the queue hands on its first message alone, and nothing more while that one awaits its turn",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { turnEnded, queued } = yield* queuedBehindEndedTurn(agentSessions, [
          "First",
          "Second",
        ]);

        yield* turnEnded;
        yield* turnEnded;
        assert.deepEqual(
          (yield* queued)?.messages.map((message) => message.text),
          ["Second"],
        );
        assert.equal(handedCount(agentSessions, "First"), 1);
        assert.equal(handedCount(agentSessions, "Second"), 0);
      }),
  );

  it.effect(
    "a message sent while its first launch's hand-off could not be recorded stays claimed in the queue rather than dropped",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, handedOn, stored } = yield* queuedBehindEndedTurn(agentSessions, ["First"]);
        const head = Option.getOrThrow(yield* claimQueueHead(stored.id));
        const sql = yield* SqlClient.SqlClient;

        // The boot's table out of reach for this one hand-off, so recording it fails as a store failure would.
        const unreachable = Effect.acquireUseRelease(
          sql.unsafe("ALTER TABLE agent_boot RENAME TO agent_boot_away"),
          () => handedOn(head),
          () => Effect.orDie(sql.unsafe("ALTER TABLE agent_boot_away RENAME TO agent_boot")),
        );

        yield* unreachable;

        assert.equal(handedCount(agentSessions, "First"), 1);
        const queue = Option.getOrThrow(yield* readAgentQueue(owner, stored.id));
        assert.deepEqual(
          queue.messages.map((message) => message.text),
          ["First"],
          "the message waits to be sent again under its key",
        );
      }),
  );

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
    "two hand-offs that read the same head at one turn's end, its IDLE's and its END's, send that message once",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { handedOn, queued, stored } = yield* queuedBehindEndedTurn(agentSessions, [
          "First",
          "Second",
        ]);

        // Both hand-offs read the head before either sent it, as two racing at one end do.
        const head = Option.getOrThrow(yield* claimQueueHead(stored.id));

        yield* handedOn(head);
        yield* handedOn(head);

        assert.equal(handedCount(agentSessions, "First"), 1);
        const queue = yield* queued;
        assert.deepEqual(
          queue?.messages.map((message) => message.text),
          ["Second"],
        );
        assert.equal(queue?.paused, undefined, "the hand-off that lost the race pauses nothing");
      }),
  );

  it.effect(
    "a message whose hand-off claimed it and was cut off before sending it goes once, at an open of the agent after its claim lapsed",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { agent, ask, owner, queued, stored } = yield* queuedBehindEndedTurn(agentSessions, [
          "First",
        ]);

        const opened = ask(request(AGENT_OPEN, owner, { id: agent.id }));
        // The turn's end claimed the head, and its function died before the send.
        assert.ok(Option.isSome(yield* claimQueueHead(stored.id)));

        yield* opened;
        assert.equal(
          handedCount(agentSessions, "First"),
          0,
          "a claim standing is a send under way",
        );

        yield* TestClock.adjust(AGENT_QUEUE_BOUNDS.CLAIM_MS);
        yield* opened;
        yield* opened;

        assert.equal(handedCount(agentSessions, "First"), 1);
        assert.deepEqual((yield* queued)?.messages ?? [], []);
      }),
  );

  it.effect(
    "a hand-off the harness refuses keeps the message in its place and pauses the queue under the refusal",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions({ sends: SESSION_SEND_OUTCOME.FAILED });

        const { turnEnded, queued } = yield* queuedBehindEndedTurn(agentSessions, [
          "First",
          "Second",
        ]);

        const before = (yield* queued)?.revision ?? 0;

        yield* turnEnded;

        const queue = yield* queued;
        assert.ok(
          (queue?.revision ?? 0) > before,
          "the refusal's pause moved the queue on, which wakes its readers",
        );
        assert.deepEqual(
          queue?.messages.map((message) => message.text),
          ["First", "Second"],
        );
        assert.equal(queue?.paused?.because, QUEUE_PAUSE.REFUSED);
        assert.notEqual(queue?.paused?.refusal, undefined);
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
