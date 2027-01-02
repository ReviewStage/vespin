import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgClient } from "@effect/sql-pg";
import { it, vi } from "@effect/vitest";
import { Database, type DatabaseServices, makeDatabase } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { beginAgentBoot } from "@repo/database/models/agent-boot-store";
import { closeBrowserTab, upsertBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { followAgent, unfollowAgent } from "@repo/database/models/agent-follower-store";
import { reactAgentMessage } from "@repo/database/models/agent-message-reactions";
import { queueAgentMessage } from "@repo/database/models/agent-queue-store";
import { createAgent, renameAgentCommitted } from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { childConversationId } from "@repo/database/models/ids";
import { postMachineAsk } from "@repo/database/models/machine-command-ask-store";
import {
  claimMachineCommand,
  queueMachineCommand,
  settleMachineCommand,
} from "@repo/database/models/machine-command-store";
import { markTargetRead } from "@repo/database/models/read-state";
import { writePage } from "@repo/database/models/task-pages";
import { writePin } from "@repo/database/models/user-pin-store";
import { insertVoiceCall } from "@repo/database/models/voice-calls";
import { storeWriter } from "@repo/database/models/writer";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBrowserTab } from "@repo/database/schemas/agent-browser-tab";
import { user } from "@repo/database/schemas/auth";
import { deviceAgentLine } from "@repo/database/schemas/device-agent";
import { conversations, messages } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
} from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openChiefOfStaff,
  openManagerAgent,
  openRunningTurn,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { USER_PIN_TARGET } from "@repo/database/user-pin-vocabulary";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import { AGENT_ORIGIN_READ } from "@repo/features/agent-origin-live";
import { STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import {
  AGENT_TRANSCRIPT_READ,
  TRANSCRIPT_HEAD,
  type TranscriptHead,
} from "@repo/features/agent-transcript-live";
import { AGENT_CURSOR_START, AGENT_PAYER, AGENT_STATUS } from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { AGENT_BROWSER_TABS_READ, TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_UNSTARTED,
} from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  LIVE_POLL,
  LIVE_POLL_URL,
  liveDigestOf,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import { MACHINE_COMMANDS_READ } from "@repo/features/machine-command-live";
import { MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { agentPageOwner, PAGE_SHOWER } from "@repo/features/page-wire";
import { AGENT_PAGES_READ } from "@repo/features/task-pages-live";
import { HELD_REPLY } from "@repo/features/transcript-window";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, type WireBoundaryInput } from "@repo/wire";
import {
  CANONICAL_TOOL,
  type CanonicalPartField,
  type StoredToolPart,
  TOOL_PART_STATE,
  toolPartType,
} from "@repo/wire/ui-messages";
import { sql as drizzleSql, eq } from "drizzle-orm";
import {
  Clock,
  Context,
  Duration,
  Effect,
  Record as EffectRecord,
  Fiber,
  Layer,
  Option,
  Queue,
  Ref,
  Schema,
} from "effect";
import { SqlClient, type Statement } from "effect/sql";
import { TestClock } from "effect/testing";
import { shownAgentById } from "../agents/agent-reach.js";
import { HOST_VM_AWAY_DETAIL, launchStoppedDetail } from "../agents/coder-host/status.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { agentTranscriptHead } from "../agents/transcript-head.js";
import { TURN_FAILURE } from "../core.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { type ModelCatalog, modelCatalogOf } from "../providers/model-catalog.js";
import { syncHub } from "../sync/hub.js";
import { LookLane } from "../sync/lane.js";
import { Sync } from "../sync/watch.js";
import { movedOntoHostVm } from "../testing/host-vm-agent.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import {
  askParts,
  askTask,
  conversationOf,
  keysOf,
  openUser,
  readOf,
} from "../testing/live-asks.js";
import { liveProcedures } from "./live-procedures.js";
import { liveCursorParts } from "./live-query-parts.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";

const askTranscript = (options: {
  readonly bearer: string;
  readonly agentId: string;
  readonly call?: string;
  readonly head?: string;
  readonly path?: string;
  readonly forUser?: string;
  readonly poll?: boolean;
  readonly after?: string;
  readonly sync?: string;
  readonly cursor?: string;
  readonly held?: string;
  readonly waiting?: Layer.Layer<never>;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      options.waiting ?? Layer.empty,
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      modelCatalogOf([]),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = readOf(
      options.path ?? "/api/live/agent-transcript",
      options.forUser ?? options.bearer,
    );

    url.searchParams.set("id", options.agentId);

    if (options.call !== undefined) url.searchParams.set("call", options.call);

    if (options.head !== undefined) url.searchParams.set(TRANSCRIPT_HEAD.QUERY, options.head);

    if (options.poll === true) url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    if (options.after !== undefined) url.searchParams.set(LIVE_POLL.AFTER, options.after);

    if (options.cursor !== undefined) url.searchParams.set(LIVE_POLL.CURSOR, options.cursor);

    if (options.held !== undefined) url.searchParams.set(HELD_REPLY.QUERY, options.held);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

it.layer(getTestDB())("an agent transcript's live read", (it) => {
  it.effect(
    "an agent's transcript, or a worker's by its call, is answered polled as what its pages are read from, for an account that reaches the agent and under the conversation the call opens, and not found otherwise",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });

        const start = () =>
          createAgent(owner, {
            taskId: task.id,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/relay",
            descriptionSnapshot: "# Teammate invitations\n",
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          });

        const started = yield* start();
        const peerStarted = yield* start();

        assert.ok(Option.isSome(started));
        assert.ok(Option.isSome(peerStarted));
        const { agent } = started.value;
        const { agent: peer } = peerStarted.value;

        const react = (lineId: string, reacted: boolean) =>
          reactAgentMessage({
            senderAgentId: peer.id,
            lineId,
            reactorAgentId: agent.id,
            kind: "thumbsup",
            emoji: "👍",
            reacted,
            now: new Date("2026-12-09T12:00:00Z"),
          });

        const reactionsOf = (agentId: string) =>
          Effect.map(
            askTranscript({ bearer: owner, agentId }),
            ({ body }) =>
              Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).queries.reactions?.rows,
          );

        const queueOf = (agentId: string) =>
          Effect.map(
            askTranscript({ bearer: owner, agentId }),
            ({ body }) =>
              Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).queries.queueRevision
                ?.rows,
          );

        assert.deepEqual(yield* queueOf(agent.id), [{ revision: 0 }]);
        yield* queueAgentMessage(owner, agent.id, { id: randomUUID(), text: "Next" });
        assert.deepEqual(yield* queueOf(agent.id), [{ revision: 1 }]);
        assert.deepEqual(yield* queueOf(peer.id), [{ revision: 0 }]);

        assert.deepEqual(yield* reactionsOf(agent.id), []);
        yield* react("line-1", true);

        const own = yield* askTranscript({ bearer: owner, agentId: agent.id });
        assert.equal(own.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(own.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), [
          "agent",
          "boot",
          "calls",
          "conversation",
          "launch",
          "messages",
          "queueRevision",
          "reactions",
          "turns",
          "window",
          "windowParts",
          "workers",
        ]);

        const one = answer.queries.reactions?.rows;
        assert.equal(one?.length, 1);
        assert.deepEqual(yield* reactionsOf(peer.id), one);

        yield* react("line-2", true);
        const two = yield* reactionsOf(agent.id);
        assert.equal(two?.length, 1);
        assert.notDeepEqual(two, one);

        yield* react("line-1", false);
        const removed = yield* reactionsOf(agent.id);
        assert.equal(removed?.length, 1);
        assert.notDeepEqual(removed, two);
        assert.notDeepEqual(removed, one);

        const idsOf = (rows: readonly unknown[] | undefined) =>
          Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ id: Schema.String })))(rows).map(
            ({ id }) => id,
          );

        assert.deepEqual(idsOf(answer.queries.conversation.rows), [agent.conversationId]);
        assert.deepEqual(idsOf(answer.queries.agent.rows), [agent.id]);

        const worker = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(
          (yield* askTranscript({ bearer: owner, agentId: agent.id, call: "call-7" })).body,
        );

        assert.equal(worker.url, LIVE_POLL_URL);
        assert.deepEqual(idsOf(worker.queries.conversation.rows), []);
        assert.deepEqual(idsOf(worker.queries.agent.rows), [agent.id]);

        for (const call of [undefined, "call-7"]) {
          const named = call === undefined ? {} : { call };
          assert.deepEqual(
            yield* askTranscript({ bearer: stranger, agentId: agent.id, ...named }),
            { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
          );
        }

        assert.deepEqual(
          yield* askTranscript({
            bearer: owner,
            agentId: "not-an-agent",
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );

  it.effect(
    "an agent's own transcript and a worker's are each answered with their own head beside their rows where the reader asks for it, a worker not yet delegated as starting",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.API_KEY,
        });

        const { agent } = Option.getOrThrow(started);
        yield* renameAgentCommitted(yield* memberDb(owner), agent.id, "Invite flow");

        const headOf = (asked: ReturnType<typeof askTranscript>) =>
          Effect.map(
            asked,
            ({ body }) => Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).head,
          );

        const asked = { bearer: owner, agentId: agent.id, head: TRANSCRIPT_HEAD.ASKED };
        const own = yield* headOf(askTranscript(asked));
        const unasked = askTranscript({ bearer: owner, agentId: agent.id });
        const delegated = childConversationId(agent.conversationId, "call-8");
        const db = yield* Database;

        yield* db.insert(conversations).values({
          id: delegated,
          userId: owner,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: agent.conversationId,
          title: "Run the tests",
          delegation: { callId: "call-8", model: "m", effort: "high" },
        });

        const undelegated = yield* headOf(askTranscript({ ...asked, call: "call-7" }));
        const worker = yield* headOf(askTranscript({ ...asked, call: "call-8" }));

        assert.equal(own?.title, "Invite flow");
        assert.equal(own?.payer, AGENT_PAYER.API_KEY);
        assert.equal(own?.status, AGENT_STATUS.STARTING);
        assert.ok((own?.wakeIn ?? 0) > 0);
        assert.equal(undelegated?.status, AGENT_STATUS.STARTING);
        assert.equal(undelegated?.title, null);
        assert.ok((undelegated?.wakeIn ?? 0) > 0);
        assert.equal(worker?.title, "Run the tests");
        assert.equal(worker?.payer, undefined);
        assert.equal(yield* headOf(unasked), undefined);

        const { body } = yield* unasked;
        assert.deepEqual(
          Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).queries.workers?.rows,
          [{ id: delegated, title: "Run the tests", callId: "call-8" }],
        );

        const blank = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const idle = Option.getOrThrow(blank).agent;
        const idleWorker = askTranscript({ ...asked, agentId: idle.id, call: "call-7" });
        assert.deepEqual(yield* headOf(idleWorker), { status: AGENT_STATUS.CANCELED, title: null });
      }),
  );

  it.effect(
    "a host VM agent whose Mac went to sleep heads its transcript with the Mac's name for its owner, and with no name for a teammate",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: null,
          prompt: "Fix the invitations.",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(started);

        yield* movedOntoHostVm(owner, agent.id, "Studio Mac");

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const turnId = randomUUID();
        const target = { userId: owner, conversationId: agent.conversationId };
        yield* writer.enqueueTurn(target, {
          turnId,
          origin: TURN_ORIGIN.TYPED,
          runtimeTurnId: "turn_0",
        });

        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MACHINE_AWAY,
          HOST_VM_AWAY_DETAIL,
        );

        const asleepFor = (bearer: string) =>
          Effect.map(
            askTranscript({ bearer, agentId: agent.id, head: TRANSCRIPT_HEAD.ASKED }),
            ({ body }) =>
              Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).head?.hostAsleep,
          );

        assert.deepEqual(
          [yield* asleepFor(owner), yield* asleepFor(teammate)],
          [{ host: "Studio Mac" }, {}],
        );
      }),
  );

  it.effect("a host VM agent's failed turn heads its transcript with no Mac launch line", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const task = yield* startTask(owner, { name: "Teammate invitations" });

      const started = yield* createAgent(owner, {
        taskId: task.id,
        idempotencyKey: randomUUID(),
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository: "acme/relay",
        descriptionSnapshot: null,
        prompt: "Fix the invitations.",
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      });

      const { agent } = Option.getOrThrow(started);
      yield* movedOntoHostVm(owner, agent.id, "Studio Mac");
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      const target = { userId: owner, conversationId: agent.conversationId };
      yield* writer.enqueueTurn(target, { origin: TURN_ORIGIN.TYPED, runtimeTurnId: "turn_0" });

      yield* settleRunnerLostTurns(
        writer,
        agent.conversationId,
        yield* Clock.currentTimeMillis,
        TURN_FAILURE.MODEL,
        launchStoppedDetail(DEVICE_LAUNCH_STEP.FETCHING, DEVICE_LAUNCH_UNSTARTED.GITHUB_SIGN_IN),
      );

      const { body } = yield* askTranscript({
        bearer: owner,
        agentId: agent.id,
        head: TRANSCRIPT_HEAD.ASKED,
      });

      const head = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).head;

      assert.deepEqual([head?.launch, head?.launchUnstarted], [undefined, undefined]);
    }),
  );

  const delegatedAt = (agent: { readonly conversationId: string; readonly userId: string }) =>
    Effect.gen(function* () {
      const db = yield* Database;
      const now = yield* Clock.currentTimeMillis;
      const id = childConversationId(agent.conversationId, "call-8");

      return yield* db.insert(conversations).values({
        id,
        userId: agent.userId,
        kind: CONVERSATION_KIND.CHILD,
        parentConversationId: agent.conversationId,
        createdAt: new Date(now),
        delegation: { callId: "call-8", model: "m", effort: "high" },
      });
    });

  const HEAD_MOVES = [
    {
      moves: "its payer changes",
      before: () => Effect.void,
      after: (agentId: string) =>
        Effect.flatMap(Database, (db) =>
          db.update(agentTable).set({ payer: AGENT_PAYER.APP }).where(eq(agentTable.id, agentId)),
        ),
      seen: (head?: TranscriptHead) => head?.payer,
      expected: AGENT_PAYER.APP,
    },
    {
      moves: "its starting grace runs out with no turn begun",
      before: () => TestClock.adjust(Duration.millis(STARTING_GRACE_MILLIS - 10_000)),
      after: () => Effect.void,
      seen: (head?: TranscriptHead) => head?.status,
      expected: AGENT_STATUS.FAILED,
    },
    {
      moves: "a delegated worker's starting grace runs out with no turn begun",
      call: "call-8",
      before: (agent: { readonly conversationId: string; readonly userId: string }) =>
        Effect.andThen(
          delegatedAt(agent),
          TestClock.adjust(Duration.millis(STARTING_GRACE_MILLIS - 10_000)),
        ),
      after: () => Effect.void,
      seen: (head?: TranscriptHead) => head?.status,
      expected: AGENT_STATUS.FAILED,
    },
  ] as const;

  it.effect.each(HEAD_MOVES)(
    "a held poll of an agent's transcript answers once $moves, though none of its rows moved",
    (row) =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.API_KEY,
        });

        const { agent } = Option.getOrThrow(started);
        const { after: moved, seen, expected } = row;
        yield* row.before(agent);

        const asked = {
          bearer: owner,
          agentId: agent.id,
          head: TRANSCRIPT_HEAD.ASKED,
          poll: true,
          ...("call" in row ? { call: row.call } : undefined),
        };

        const read = (polled: ReturnType<typeof askTranscript>) =>
          Effect.map(polled, ({ body }) =>
            Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body),
          );

        const first = yield* read(askTranscript({ ...asked, cursor: AGENT_CURSOR_START }));
        const after = liveDigestOf(first.queries);
        const cursor = first.queries.window.cursor?.next;
        assert.ok(after !== undefined && cursor !== undefined);

        const held = yield* Effect.forkChild(read(askTranscript({ ...asked, after, cursor })));
        yield* moved(agent.id);
        yield* TestClock.adjust(Duration.seconds(25));
        const answered = yield* Fiber.join(held);

        assert.notEqual(liveDigestOf(answered.queries), after, "answered as moved");
        assert.equal(seen(answered.head), expected);
      }),
  );

  it.effect(
    "polls held at once by two callers each build their own statements once however often they look, and whole ones once a rewind takes the cursor away",
    () =>
      Effect.gen(function* () {
        const built = vi.spyOn(agentTranscriptRead, "statements");
        yield* Effect.addFinalizer(() => Effect.sync(() => built.mockRestore()));

        const opened = () =>
          Effect.gen(function* () {
            const owner = yield* openUser;
            const task = yield* startTask(owner, { name: "Teammate invitations" });

            const { agent } = Option.getOrThrow(
              yield* createAgent(owner, {
                taskId: task.id,
                idempotencyKey: randomUUID(),
                model: "anthropic/claude-opus-5.5",
                effort: "high",
                repository: "acme/relay",
                descriptionSnapshot: "# Teammate invitations\n",
                prompt: null,
                runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              }),
            );

            yield* (yield* Database)
              .update(conversations)
              .set({ journalRevision: 4 })
              .where(eq(conversations.id, agent.conversationId));

            const asked = { bearer: owner, agentId: agent.id, poll: true };

            const read = (polled: ReturnType<typeof askTranscript>) =>
              Effect.map(polled, ({ body }) =>
                Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body),
              );

            const first = yield* read(askTranscript({ ...asked, cursor: AGENT_CURSOR_START }));
            const after = liveDigestOf(first.queries);
            const cursor = first.queries.window.cursor?.next;
            assert.ok(after !== undefined && cursor !== undefined);

            return { owner, agent, cursor, held: read(askTranscript({ ...asked, after, cursor })) };
          });

        const one = yield* opened();
        const other = yield* opened();
        built.mockClear();

        const pastsOf = (caller: typeof one) =>
          built.mock.calls.flatMap(([params, past]) =>
            params.conversationId === caller.agent.conversationId && params.userId === caller.owner
              ? [past]
              : [],
          );

        const held = yield* Effect.forkChild(
          Effect.all([one.held, other.held], { concurrency: "unbounded" }),
        );

        for (let look = 0; look < 4; look += 1) yield* TestClock.adjust(Duration.seconds(1));

        assert.deepEqual([pastsOf(one), pastsOf(other)], [[one.cursor], [other.cursor]]);

        for (const { agent } of [one, other]) {
          yield* (yield* Database)
            .update(conversations)
            .set({ journalRevision: 5, rewoundRevision: 5 })
            .where(eq(conversations.id, agent.conversationId));
        }

        yield* TestClock.adjust(Duration.seconds(25));
        const answers = yield* Fiber.join(held);

        assert.deepEqual(
          answers.map(({ queries }) => queries.window.cursor?.past),
          [undefined, undefined],
        );

        assert.deepEqual(
          [one, other].map((caller) => [...new Set(pastsOf(caller).slice(1))]),
          [[undefined], [undefined]],
        );
      }),
  );

  it.effect("a line from a Slack teammate with no account reads as Slack's", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const task = yield* startTask(owner, { name: "Team dinner" });

      const { agent } = Option.getOrThrow(
        yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Team dinner\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        }),
      );

      yield* (yield* Database).insert(messages).values({
        userId: owner,
        conversationId: agent.conversationId,
        seq: 1,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [],
        metadata: { channel: MESSAGE_CHANNEL.SLACK, words: "8 of us, Friday 7pm", by: "Hunter" },
        placedAt: new Date(0),
        sender: MESSAGE_SENDER.SLACK,
        senderName: "Hunter",
      });

      const sql = yield* SqlClient.SqlClient;

      const senders = () => {
        const statement = Option.getOrThrow(
          agentTranscriptRead.statements({
            userId: owner,
            id: agent.id,
            call: "",
            head: "",
            held: "",
            ownerId: owner,
            conversationId: agent.conversationId,
            parentConversationId: agent.conversationId,
            agentId: agent.id,
          }),
        ).window;

        return Effect.map(sql.unsafe(statement.sql, [...statement.params]), (rows) =>
          Schema.decodeUnknownSync(
            Schema.Array(
              Schema.Struct({
                sender: Schema.NullOr(Schema.String),
                senderName: Schema.NullOr(Schema.String),
              }),
            ),
          )(rows),
        );
      };

      assert.deepEqual(yield* senders(), [{ sender: MESSAGE_SENDER.SLACK, senderName: "Hunter" }]);
    }),
  );

  it.effect("a call whose output is cut leaves its canonical output out too", () =>
    Effect.gen(function* () {
      const owner = yield* openUser;
      const task = yield* startTask(owner, { name: "Build log" });

      const { agent } = Option.getOrThrow(
        yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Build log\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        }),
      );

      const input = { command: "pnpm build" };
      const output = "built one more file\n".repeat(1_000);
      const canonical = { tool: CANONICAL_TOOL.BASH, input, traits: { name: "Bash" } };
      const { OUTPUT_AVAILABLE: state } = TOOL_PART_STATE;
      const call = { type: toolPartType("Bash"), toolCallId: "call-1", state, input };

      const stored: StoredToolPart & CanonicalPartField = {
        ...call,
        output,
        canonical: { ...canonical, output: { stdout: output } },
      };

      yield* (yield* Database).insert(messages).values({
        userId: owner,
        conversationId: agent.conversationId,
        seq: 1,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [stored],
        placedAt: new Date(0),
      });

      const { body } = yield* askTranscript({ bearer: owner, agentId: agent.id });
      const answer = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body);

      const parts = Schema.decodeUnknownSync(
        Schema.Array(Schema.Struct({ part: Schema.Unknown, cutField: Schema.String })),
      )(answer.queries.windowParts?.rows);

      assert.deepEqual(parts, [{ part: { ...call, canonical }, cutField: "output" }]);
    }),
  );

  it.effect(
    "an agent's first launch is delivered on its transcript to a member of its workspace, and to no account outside it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        yield* joinWorkspace(task.workspaceId, teammate);

        const started = yield* createAgent(owner, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(started);
        yield* beginAgentBoot(agent.id, new Date(0), undefined);
        const sql = yield* SqlClient.SqlClient;

        const bootRowsFor = (reader: string) => {
          const statement = Option.getOrThrow(
            agentTranscriptRead.statements({
              userId: reader,
              id: agent.id,
              call: "",
              head: "",
              held: "",
              ownerId: owner,
              conversationId: agent.conversationId,
              parentConversationId: agent.conversationId,
              agentId: agent.id,
            }),
          ).boot;

          return sql.unsafe(statement.sql, [...statement.params]);
        };

        assert.equal((yield* bootRowsFor(teammate)).length, 1);
        assert.deepEqual(yield* bootRowsFor(stranger), []);
      }),
  );

  it.effect(
    "a read naming another account than the caller's, or none, is answered as signed out, as no session is",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });

        const signedOut = {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        };

        for (const forUser of ["user-eli", ""]) {
          assert.deepEqual(
            yield* askTask({ bearer: dana, forUser, taskId: started.id }),
            signedOut,
          );
          assert.deepEqual(yield* askTask({ bearer: dana, forUser }), signedOut);
        }
      }),
  );
});

const words = (text: string) => ({ type: "text" as const, text });

const openReply = Effect.gen(function* () {
  const owner = yield* openUser;
  const task = yield* startTask(owner, { name: "Teammate invitations" });
  const agentId = yield* openTaskAgent(owner, task.workspaceId, task.id);
  const conversationId = yield* conversationOf(agentId);
  const sql = yield* SqlClient.SqlClient;
  const revised = drizzleSql`${conversations.journalRevision} + 1`;

  const begin = (seq: number, parts: (typeof messages.$inferInsert)["parts"]) =>
    Effect.gen(function* () {
      const id = randomUUID();

      yield* (yield* Database).insert(messages).values({
        id,
        userId: owner,
        conversationId,
        seq,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        parts,
        placedAt: new Date(0),
      });

      return id;
    });

  const write = (id: string, change: Partial<typeof messages.$inferInsert>) =>
    sql.withTransaction(
      Effect.gen(function* () {
        const db = yield* Database;

        const [moved] = yield* db
          .update(conversations)
          .set({ journalRevision: revised })
          .where(eq(conversations.id, conversationId))
          .returning({ revision: conversations.journalRevision });

        yield* db
          .update(messages)
          .set({ ...change, revision: moved?.revision ?? assert.fail("no conversation") })
          .where(eq(messages.id, id));

        const [written] = yield* sql<{ readonly id: string }>`
          select pg_current_xact_id()::text as id
        `;

        return BigInt(written?.id ?? assert.fail("no transaction"));
      }),
    );

  const rewind = Database.use((db) =>
    db
      .update(conversations)
      .set({ journalRevision: revised, rewoundRevision: revised })
      .where(eq(conversations.id, conversationId)),
  );

  const read = (asked: { readonly cursor?: string; readonly held?: string } = {}) =>
    Effect.map(
      askTranscript({ bearer: owner, agentId, poll: true, cursor: AGENT_CURSOR_START, ...asked }),
      ({ body }) => {
        const { window, windowParts } = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(
          body,
        ).queries;

        const rows = Schema.decodeUnknownSync(Schema.Array(AGENT_TRANSCRIPT_READ.parts.window.row))(
          window.rows,
        );

        const parts = Schema.decodeUnknownSync(
          Schema.Array(AGENT_TRANSCRIPT_READ.parts.windowParts.row),
        )(windowParts.rows);

        return {
          rows,
          parts,
          cursor: window.cursor?.next ?? assert.fail("no cursor"),
          snapshot: windowParts.snapshot ?? assert.fail("no snapshot"),
          sent: parts.map(({ messageId, index }) => [messageId, index]),
          counts: rows.map(({ partCount, places }) => [partCount, places]),
        };
      },
    );

  return { owner, agentId, begin, write, rewind, read };
});

const agentWithWorker = Effect.gen(function* () {
  const owner = yield* openUser;
  const { id: taskId, workspaceId } = yield* startTask(owner, { name: "Teammate invitations" });
  const agentId = yield* openTaskAgent(owner, workspaceId, taskId);
  const reactorAgentId = yield* openTaskAgent(owner, workspaceId, taskId);
  const conversationId = yield* conversationOf(agentId);
  const worker = childConversationId(conversationId, "call-1");
  const now = new Date(yield* Clock.currentTimeMillis);

  yield* openRunningTurn({ userId: owner, conversationId }, []);

  yield* (yield* Database).insert(conversations).values({
    id: worker,
    userId: owner,
    kind: CONVERSATION_KIND.CHILD,
    parentConversationId: conversationId,
    title: "Run the tests",
    delegation: { callId: "call-1", model: "m", effort: "high" },
  });

  yield* openRunningTurn({ userId: owner, conversationId: worker }, []);
  yield* queueAgentMessage(owner, agentId, { id: randomUUID(), text: "Next, it's $1" });

  yield* insertVoiceCall(yield* memberDb(owner), {
    liveSessionId: randomUUID(),
    agentId,
    voice: "marin",
    startedAt: now,
    leaseUntil: new Date(now.getTime() + 60_000),
  });

  yield* reactAgentMessage({
    senderAgentId: agentId,
    lineId: "line-1",
    reactorAgentId,
    kind: "thumbsup",
    emoji: "👍",
    reacted: true,
    now,
  });

  return { owner, agentId, conversationId };
});

const countedRun = <A extends object>(statement: Statement.Statement<A>, count: () => void) =>
  new Proxy(statement, {
    get: (run, name: keyof Statement.Statement<A>) => {
      if (name === "values") count();

      return run[name];
    },
  });

it.layer(getTestDB())("a transcript's head", (it) => {
  it.effect(
    "is read in three statements, as its reads answer alone, and ends at the access check for an account that does not reach the agent",
    () =>
      Effect.gen(function* () {
        const { owner, agentId, conversationId } = yield* agentWithWorker;
        const outsider = yield* openUser;
        const sql = yield* SqlClient.SqlClient;
        const ran: string[] = [];

        const counted = new Proxy(sql, {
          get: (client, key: keyof SqlClient.SqlClient) =>
            key === "unsafe"
              ? (statement: string, params?: readonly unknown[]) =>
                  countedRun(client.unsafe(statement, params), () => ran.push(statement))
              : client[key],
        });

        const overCounted = Layer.provideMerge(
          Layer.effect(Database, makeDatabase),
          Layer.mergeAll(
            // SAFETY: Drizzle runs its statements through `unsafe` alone, which every SqlClient has.
            Layer.succeed(PgClient.PgClient, counted as PgClient.PgClient),
            Layer.succeed(SqlClient.SqlClient, counted),
            modelCatalogOf([]),
          ),
        );

        const besideFor = (userId: string) => {
          ran.length = 0;

          const read =
            agentTranscriptRead.beside?.({
              request: new Request("https://vespin.test/api/live/agent-transcript"),
              params: {
                id: agentId,
                call: "",
                head: TRANSCRIPT_HEAD.ASKED,
                held: "",
                userId,
                ownerId: owner,
                conversationId,
                parentConversationId: conversationId,
                agentId,
              },
            }) ?? assert.fail("the read has no head");

          // SAFETY: a head is read from the database and the model catalog alone.
          return (
            read as Effect.Effect<
              Effect.Success<typeof read>,
              Effect.Error<typeof read>,
              DatabaseServices | ModelCatalog
            >
          ).pipe(Effect.provide(overCounted));
        };

        const { head } = yield* besideFor(owner);
        assert.equal(ran.length, 3);

        const alone = yield* Effect.flatMap(
          Effect.flatMap(memberDb(owner), (db) => shownAgentById(db, agentId)),
          ({ agent, target }) => agentTranscriptHead(owner, agent, target),
        ).pipe(Effect.provide(modelCatalogOf([])));

        assert.deepEqual(head, alone);
        assert.equal(head?.subagents?.length, 1);
        assert.equal(head?.queue?.messages.length, 1);
        assert.equal(head?.calls?.length, 1);
        assert.equal(head?.reactions?.length, 1);

        assert.equal(yield* Effect.flip(besideFor(outsider)), HOSTED_REFUSAL.NOT_FOUND);
        assert.equal(ran.length, 1);
        assert.deepEqual(
          (yield* besideFor(owner)).head,
          head,
          "an outsider's read changes none of it",
        );
      }),
  );
});

it.layer(getTestDB())("a transcript read past a reply its reader holds", (it) => {
  it.effect("answers a reader that names no held reply every part, and no count of places", () =>
    Effect.gen(function* () {
      const { begin, write, read } = yield* openReply;
      const id = yield* begin(1, [words("One."), words("Two.")]);
      const first = yield* read();
      yield* write(id, { parts: [words("One."), words("Two."), words("Three.")] });

      const unnamed = yield* read({ cursor: first.cursor });
      const none = yield* read({ cursor: first.cursor, held: HELD_REPLY.NONE });

      assert.deepEqual(unnamed.sent, [
        [id, 0],
        [id, 1],
        [id, 2],
      ]);
      assert.ok([...first.rows, ...unnamed.rows].every((row) => !("places" in row)));
      assert.deepEqual(none.parts, unnamed.parts);
      assert.deepEqual(
        none.rows,
        unnamed.rows.map((row) => ({ ...row, places: 3 })),
      );

      for (const held of [
        "",
        id,
        `${id}:1`,
        `not-an-id:${first.snapshot}`,
        `${id}:9${"9".repeat(18)}:1:`,
      ]) {
        assert.deepEqual((yield* read({ cursor: first.cursor, held })).parts, unnamed.parts);
      }
    }),
  );

  it.effect(
    "answers only the held reply's parts written since the snapshot, and every other reply whole",
    () =>
      Effect.gen(function* () {
        const { begin, write, rewind, read } = yield* openReply;
        const opening = [words("One."), words("Two."), words("Three.")];
        const id = yield* begin(1, opening);
        const first = yield* read({ held: HELD_REPLY.NONE });
        const held = `${id}:${first.snapshot}`;

        yield* write(id, {
          parts: [words("One."), words("Changed."), words("Three."), words("Four.")],
        });
        const grown = yield* read({ cursor: first.cursor, held });
        assert.deepEqual(grown.sent, [
          [id, 1],
          [id, 3],
        ]);

        yield* write(id, { parts: opening.slice(0, 1) });
        const cut = yield* read({ cursor: grown.cursor, held: `${id}:${grown.snapshot}` });
        assert.deepEqual([cut.sent, cut.counts], [[], [[1, 1]]]);

        const next = yield* begin(2, [words("Another."), words("Reply.")]);
        const replaced = yield* read({ cursor: cut.cursor, held: `${id}:${cut.snapshot}` });
        assert.deepEqual(replaced.sent, [
          [next, 0],
          [next, 1],
        ]);

        yield* rewind;
        const named = { cursor: replaced.cursor, held: `${next}:${replaced.snapshot}` };
        assert.deepEqual(
          new Set((yield* read(named)).sent.map(String)),
          new Set([`${id},0`, `${next},0`, `${next},1`]),
        );
      }),
  );

  it.effect("answers a part whose write was still open when the snapshot was taken", () =>
    Effect.gen(function* () {
      const { begin, write, read } = yield* openReply;
      const id = yield* begin(1, [words("One."), words("Two.")]);
      const first = yield* read();
      const open = yield* write(id, { parts: [words("One."), words("Late.")] });
      yield* write(id, { parts: [words("One."), words("Late."), words("Three.")] });

      const taken = `${id}:${open}:${open + 1n}:${open}`;
      assert.deepEqual((yield* read({ cursor: first.cursor, held: taken })).sent, [
        [id, 1],
        [id, 2],
      ]);

      const after = `${id}:${open + 1n}:${open + 1n}:`;
      assert.deepEqual((yield* read({ cursor: first.cursor, held: after })).sent, [[id, 2]]);
    }),
  );

  it.effect(
    "answers the parts a retired tool's call moves, and the held reply whole once it finishes and where the snapshot is not of this database's past",
    () =>
      Effect.gen(function* () {
        const { begin, write, read } = yield* openReply;
        const [one, two] = [words("One."), words("Two.")];

        const gone = {
          type: "tool-gone_tool" as const,
          toolCallId: "call-1",
          state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
          input: {},
          output: "",
        };

        const id = yield* begin(1, [one, two]);

        const whole = [
          [id, 0],
          [id, 1],
        ];

        const first = yield* read();
        const newest = yield* write(id, { parts: [one, two] });
        const ahead = (by: bigint) => `${id}:${newest + by}:${newest + by}:`;

        for (const by of [1_000_000n, 2n ** 32n, 2n ** 32n + 1_000_000n]) {
          assert.deepEqual((yield* read({ cursor: first.cursor, held: ahead(by) })).sent, whole);
        }

        const past = yield* read({ cursor: first.cursor, held: `${id}:${first.snapshot}` });
        assert.deepEqual(past.sent, []);

        yield* write(id, { parts: [gone, two] });

        const hidden = yield* read({
          cursor: past.cursor,
          held: `${id}:${past.snapshot}`,
        });

        assert.deepEqual([hidden.sent, hidden.counts], [[[id, 0]], [[1, 2]]]);

        yield* write(id, { parts: [one, two] });
        const settled = yield* read({ cursor: hidden.cursor });
        yield* write(id, { finishedAt: new Date(0) });
        const finished = yield* read({ cursor: settled.cursor, held: `${id}:${settled.snapshot}` });
        assert.deepEqual(finished.sent, whole);
      }),
  );

  it.effect(
    "is read in one statement a look, which holds nothing of it for an account that does not reach the agent",
    () =>
      Effect.gen(function* () {
        const { owner, agentId, begin } = yield* openReply;
        const outsider = yield* openUser;
        const conversationId = yield* conversationOf(agentId);
        const id = yield* begin(1, [words("Theirs.")]);
        const sql = yield* SqlClient.SqlClient;
        const ran: string[] = [];

        const counted = new Proxy(sql, {
          get: (client, key: keyof SqlClient.SqlClient) =>
            key === "unsafe"
              ? (statement: string, params?: readonly unknown[]) => {
                  ran.push(statement);

                  return client.unsafe(statement, params);
                }
              : client[key],
        });

        const lookedBy = (userId: string) =>
          Effect.map(
            liveCursorParts(
              agentTranscriptRead,
              {
                id: agentId,
                call: "",
                head: "",
                held: "",
                userId,
                ownerId: owner,
                conversationId,
                parentConversationId: conversationId,
                agentId,
              },
              {
                [LIVE_POLL.CURSOR]: AGENT_CURSOR_START,
                [LIVE_POLL.AFTER]: "moved",
                [LIVE_POLL.HOLD]: LIVE_POLL.UNHELD,
              },
            ).pipe(Effect.provideService(SqlClient.SqlClient, counted)),
            ({ queries }) => EffectRecord.map(queries, ({ rows }) => rows ?? []),
          );

        const own = yield* lookedBy(owner);
        assert.equal(ran.length, 1);
        assert.deepEqual(keysOf({ rows: own.window }, "id"), [id]);
        assert.deepEqual(keysOf({ rows: own.windowParts }, "messageId"), [id]);

        const { messages: counts, ...others } = yield* lookedBy(outsider);
        assert.deepEqual(counts, [{ rows: 0, seq: 0 }]);
        assert.deepEqual(Object.values(others).flat(), []);
        assert.deepEqual(yield* lookedBy(owner), own, "an outsider's look changes none of it");
      }),
  );

  it.effect("tells another account naming a held reply nothing of it", () =>
    Effect.gen(function* () {
      const theirs = yield* openReply;
      const own = yield* openReply;
      const secret = yield* theirs.begin(1, [words("Theirs.")]);
      const mine = yield* own.begin(1, [words("Mine.")]);
      const { snapshot } = yield* own.read();

      assert.deepEqual(
        yield* askTranscript({
          bearer: own.owner,
          agentId: theirs.agentId,
          cursor: AGENT_CURSOR_START,
          held: `${secret}:${snapshot}`,
        }),
        { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
      );

      const named = yield* own.read({ held: `${secret}:${snapshot}` });
      const absent = yield* own.read({ held: `${randomUUID()}:${snapshot}` });
      assert.deepEqual(named.sent, [[mine, 0]]);
      assert.deepEqual([named.rows, named.parts], [absent.rows, absent.parts]);
    }),
  );
});

const openDevice = (userId: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    yield* registerDevice(userId, { id: deviceId, name: "Laptop", ...DEVICE_LAYOUT });

    return deviceId;
  });

const HELD_WRITES = Effect.gen(function* () {
  const owner = yield* openUser;
  const reader = yield* openUser;
  const task = yield* startTask(owner, { name: "Teammate invitations" });
  yield* joinWorkspace(task.workspaceId, reader);
  const agentId = yield* openTaskAgent(owner, task.workspaceId, task.id);
  const peerId = yield* openTaskAgent(owner, task.workspaceId, task.id);
  const conversationId = yield* conversationOf(agentId);
  const deviceId = yield* openDevice(owner);
  const db = yield* Database;
  const messageId = randomUUID();

  yield* db.insert(messages).values({
    id: messageId,
    userId: owner,
    conversationId,
    seq: 1,
    clientId: randomUUID(),
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [words("Looking")],
    placedAt: new Date(0),
  });

  const revise = Effect.gen(function* () {
    const revised = { journalRevision: 1 };
    yield* db.update(conversations).set(revised).where(eq(conversations.id, conversationId));
    yield* db
      .update(messages)
      .set({ parts: [words("Looking into it")], revision: 1 })
      .where(eq(messages.id, messageId));
  });

  return { owner, reader, task, agentId, peerId, conversationId, deviceId, revise };
});

type HeldWrites = Effect.Success<typeof HELD_WRITES>;

const heldTranscript = Effect.fnUntraced(function* (on: HeldWrites) {
  const sync = Context.get(yield* Layer.build(syncHub), Sync);
  const waits = yield* Queue.unbounded<void>();
  const looks = yield* Ref.make<readonly (readonly string[])[]>([]);

  const waiting = Layer.mergeAll(
    Layer.succeed(Sync, {
      watch: (topics, fallback) =>
        Effect.map(sync.watch(topics, fallback), (watch) => ({
          ...watch,
          next: Effect.andThen(Queue.offer(waits, undefined), watch.next),
        })),
    }),
    Layer.succeed(LookLane, {
      woken: (look, txids) =>
        Effect.andThen(
          Ref.update(looks, (taken) => [...taken, txids]),
          look,
        ),
      wrote: () => Effect.void,
    }),
  );

  const asked = { bearer: on.reader, agentId: on.agentId, poll: true };

  const read = (polled: ReturnType<typeof askTranscript>) =>
    Effect.map(
      polled,
      ({ body }) => Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(body).queries,
    );

  const first = yield* read(askTranscript({ ...asked, cursor: AGENT_CURSOR_START }));
  const after = liveDigestOf(first) ?? assert.fail("no digest");
  const cursor = first.window.cursor?.next ?? assert.fail("no cursor");

  const answer = yield* Effect.forkScoped(
    read(askTranscript({ ...asked, after, cursor, waiting })),
  );

  yield* Queue.take(waits);

  return { after, answer, looks };
});

const TRANSCRIPT_WRITES: readonly {
  readonly of: string;
  readonly write: (on: HeldWrites) => Effect.Effect<unknown, unknown, DatabaseServices>;
}[] = [
  { of: "a growing reply", write: ({ revise }) => revise },
  {
    of: "a new line and its turn",
    write: ({ owner, conversationId }) =>
      openRunningTurn({ userId: owner, conversationId }, [{ member: owner }]),
  },
  {
    of: "a worker it delegates to",
    write: ({ owner, conversationId }) =>
      Database.use((db) =>
        db.insert(conversations).values({
          id: childConversationId(conversationId, "call-8"),
          userId: owner,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: conversationId,
          delegation: { callId: "call-8", model: "m", effort: "high" },
        }),
      ),
  },
  {
    of: "a voice call",
    write: ({ owner, agentId }) =>
      Effect.flatMap(memberDb(owner), (db) =>
        insertVoiceCall(db, {
          liveSessionId: randomUUID(),
          agentId,
          voice: "marin",
          startedAt: new Date(0),
          leaseUntil: new Date(0),
        }),
      ),
  },
  {
    of: "a reaction",
    write: ({ agentId, peerId }) =>
      reactAgentMessage({
        senderAgentId: agentId,
        lineId: "line-1",
        reactorAgentId: peerId,
        kind: "thumbsup",
        emoji: "👍",
        reacted: true,
        now: new Date(0),
      }),
  },
  {
    of: "a queued message",
    write: ({ owner, agentId }) =>
      queueAgentMessage(owner, agentId, { id: randomUUID(), text: "Next" }),
  },
  {
    of: "its agent's own row",
    write: ({ agentId }) =>
      Database.use((db) =>
        db.update(agentTable).set({ title: "Invites" }).where(eq(agentTable.id, agentId)),
      ),
  },
  {
    of: "its launch on a Mac",
    write: ({ owner, agentId, deviceId }) =>
      Database.use((db) =>
        db.insert(deviceAgentLine).values({
          agentId,
          userId: owner,
          deviceId,
          kind: DEVICE_AGENT_LINE_KIND.LAUNCH,
          payload: {},
        }),
      ),
  },
];

it.layer(getTestDB(), { excludeTestServices: true })(
  "a held transcript read on the sync hub",
  (it) => {
    it.effect.each(TRANSCRIPT_WRITES)(
      "sleeps through its reader's read marks, pins and preferences, and another agent's changes, then answers $of in one look",
      ({ write }) =>
        Effect.scoped(
          Effect.gen(function* () {
            const on = yield* HELD_WRITES;
            const { reader, peerId, task } = on;
            const { after, answer, looks } = yield* heldTranscript(on);
            const db = yield* Database;
            const account = yield* memberDb(reader);
            const now = new Date(0);

            yield* markTargetRead(account, { kind: READ_STATE_TARGET.AGENT, id: peerId }, now);
            yield* writePin(account, USER_PIN_TARGET.TASK, task.id, { pinned: true, now });
            yield* db.update(user).set({ preferences: {} }).where(eq(user.id, reader));
            yield* db.update(agentTable).set({ title: "Peer" }).where(eq(agentTable.id, peerId));
            yield* Effect.sleep(Duration.millis(300));
            assert.deepEqual(yield* Ref.get(looks), []);

            yield* write(on);
            assert.notEqual(liveDigestOf(yield* Fiber.join(answer)), after);
            assert.equal((yield* Ref.get(looks)).length, 1);
          }),
        ),
    );

    it.effect(
      "sends a reader removed from the workspace nothing written after, and ends there",
      () =>
        Effect.scoped(
          Effect.gen(function* () {
            const on = yield* HELD_WRITES;
            const { answer } = yield* heldTranscript(on);
            yield* leaveWorkspace(on.task.workspaceId, on.reader);
            yield* on.revise;

            const { window, windowParts } = yield* Fiber.join(answer);
            assert.deepEqual([window.rows, windowParts.rows], [[], []]);

            const { status } = yield* askTranscript({ bearer: on.reader, agentId: on.agentId });
            assert.equal(status, HOSTED_HTTP_STATUS.NOT_FOUND);
          }),
        ),
    );
  },
);

const sinceOf = (part: SealedLiveQueryWire | undefined) =>
  part?.sync?.next ?? assert.fail("no sync id");

const deltaOf = (part: SealedLiveQueryWire | undefined, key = "id") => ({
  whole: part?.sync?.past === undefined,
  rows: keysOf(part, key),
  gone: [...(part?.gone ?? [])].toSorted(),
});

it.layer(getTestDB())("the agent views' reads in delta mode", (it) => {
  it.effect(
    "an account's Mac commands and asks past their sync id answer what moved, a claimed command as standing, an answered one as gone, and nothing of another device's or another account's",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];

        const [danaMac, danaPhone, eliMac] = [
          yield* openDevice(dana),
          yield* openDevice(dana),
          yield* openDevice(eli),
        ];

        const shell = (command: string) => ({
          id: randomUUID(),
          kind: MACHINE_COMMAND_KIND.SHELL,
          command,
          timeoutSeconds: 60,
        });

        const first = shell("git status");
        yield* queueMachineCommand(dana, first, danaMac);
        const commands = `/api/live/mac-commands?kinds=shell&device=${danaMac}`;
        const asks = "/api/live/machine-asks";
        const commandsBefore = yield* askParts(MACHINE_COMMANDS_READ, dana, commands, "");
        const asksBefore = yield* askParts(MACHINE_ASKS_READ, dana, asks, "");
        assert.deepEqual(keysOf(commandsBefore.commands, "id"), [first.id]);

        const second = shell("git push");
        yield* queueMachineCommand(dana, second, danaMac);
        const theirs = shell("git log");
        yield* queueMachineCommand(eli, theirs, eliMac);
        yield* queueMachineCommand(dana, shell("ls"), danaPhone);
        const since = new Date(0);

        for (const { id } of [first, second]) {
          yield* claimMachineCommand(
            yield* memberDb(dana),
            id,
            since,
            [MACHINE_COMMAND_KIND.SHELL],
            danaMac,
          );
        }

        yield* claimMachineCommand(
          yield* memberDb(eli),
          theirs.id,
          since,
          [MACHINE_COMMAND_KIND.SHELL],
          eliMac,
        );

        const ask = (userId: string, id: string, deviceId: string) =>
          Effect.flatMap(memberDb(userId), (db) =>
            postMachineAsk(db, {
              id,
              deviceId,
              subject: { command: "git push" },
              windowSeconds: 300,
            }),
          );

        yield* ask(dana, first.id, danaMac);
        yield* ask(eli, theirs.id, eliMac);
        yield* settleMachineCommand(yield* memberDb(dana), first.id, { refused: "Not run." });

        const commandsMoved = yield* askParts(
          MACHINE_COMMANDS_READ,
          dana,
          commands,
          sinceOf(commandsBefore.commands),
        );

        const asksMoved = yield* askParts(MACHINE_ASKS_READ, dana, asks, sinceOf(asksBefore.asks));

        assert.deepEqual(
          [deltaOf(commandsMoved.commands), deltaOf(asksMoved.asks)],
          [
            { whole: false, rows: [second.id], gone: [first.id] },
            { whole: false, rows: [first.id], gone: [] },
          ],
        );
      }),
  );

  it.effect(
    "a task's browser tabs past their sync id answer a tab opened and a tab closed as gone, and answer whole without an agent's tabs once it moves to another task",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const other = yield* startTask(dana, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const conversationId = yield* conversationOf(agentId);

        const open = (address: string) =>
          upsertBrowserTab({
            conversationId,
            targetId: randomUUID(),
            address,
            title: address,
            openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
          });

        const closed = yield* open("http://localhost:3000/");
        const path = `/api/live/task-browser-tabs?id=${started.id}`;
        const before = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tabs, "id"), [closed.id]);

        const opened = yield* open("http://localhost:3000/invites");
        yield* closeBrowserTab(conversationId, closed.id);
        const moved = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(before.tabs));
        assert.deepEqual(deltaOf(moved.tabs), {
          whole: false,
          rows: [opened.id],
          gone: [closed.id],
        });

        const db = yield* Database;
        yield* db.update(agentTable).set({ taskId: other.id }).where(eq(agentTable.id, agentId));
        const left = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(moved.tabs));
        assert.deepEqual(deltaOf(left.tabs), { whole: true, rows: [], gone: [] });
      }),
  );

  it.effect(
    "a task's browser tabs past their sync id name nothing of a teammate's restricted agent, neither its tab closing as gone nor its edit as a whole answer",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(started.workspaceId, eli);
        const seen = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const hidden = yield* openTaskAgent(eli, started.workspaceId, started.id);
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "octo-member/side" })
          .where(eq(agentTable.id, hidden));

        const open = (agentId: string, address: string) =>
          Effect.flatMap(conversationOf(agentId), (conversationId) =>
            upsertBrowserTab({
              conversationId,
              targetId: randomUUID(),
              address,
              title: address,
              openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
            }),
          );

        const shown = yield* open(seen, "http://localhost:3000/");
        const closing = yield* open(hidden, "https://side.test/");
        yield* open(hidden, "https://side.test/payroll");
        const path = `/api/live/task-browser-tabs?id=${started.id}`;
        const before = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tabs, "id"), [shown.id]);

        const opened = yield* open(seen, "http://localhost:3000/invites");
        yield* closeBrowserTab(yield* conversationOf(hidden), closing.id);
        const closed = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(before.tabs));

        yield* db.update(agentTable).set({ title: "Payroll" }).where(eq(agentTable.id, hidden));
        const later = yield* open(seen, "http://localhost:3000/billing");
        const edited = yield* askParts(TASK_BROWSER_TABS_READ, dana, path, sinceOf(closed.tabs));

        assert.deepEqual(
          [deltaOf(closed.tabs), deltaOf(edited.tabs)],
          [
            { whole: false, rows: [opened.id], gone: [] },
            { whole: false, rows: [later.id], gone: [] },
          ],
        );
      }),
  );

  it.effect(
    "an agent's browser tabs past their sync id answer whole and empty once its task is restricted and a tab moves",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];
        const started = yield* startTask(dana, { name: "Payroll" });
        yield* joinWorkspace(started.workspaceId, eli);
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const conversationId = yield* conversationOf(agentId);

        const tab = yield* upsertBrowserTab({
          conversationId,
          targetId: randomUUID(),
          address: "https://payroll.test/",
          title: "Payroll",
          openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
        });

        const path = `/api/live/agent-browser-tabs?id=${agentId}`;
        const before = yield* askParts(AGENT_BROWSER_TABS_READ, eli, path, "");
        assert.deepEqual(keysOf(before.tabs, "id"), [tab.id]);

        const held = yield* Effect.forkChild(
          askParts(AGENT_BROWSER_TABS_READ, eli, path, sinceOf(before.tabs)),
        );

        yield* TestClock.adjust(Duration.seconds(1));
        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, started.id));

        yield* db
          .update(agentBrowserTab)
          .set({ title: "Payroll run" })
          .where(eq(agentBrowserTab.id, tab.id));

        yield* TestClock.adjust(Duration.seconds(25));
        const moved = yield* Fiber.join(held);
        assert.deepEqual(deltaOf(moved.tabs), { whole: true, rows: [], gone: [] });
      }),
  );

  it.effect(
    "a Manager's followers past their sync id answer a follower who joined and one who left as gone, and answer whole once a follower leaves the workspace",
    () =>
      Effect.gen(function* () {
        const [dana, ben, eli] = [yield* openUser, yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, ben);
        yield* joinWorkspace(workspaceId, eli);
        const manager = yield* openManagerAgent(dana, workspaceId);
        yield* followAgent(yield* memberDb(dana), {
          agentId: manager.id,
          followerId: ben,
          machines: false,
        });
        const path = `/api/live/agent-followers?id=${manager.id}`;
        const before = yield* askParts(AGENT_FOLLOWERS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.followers, "userId"), [ben]);

        yield* followAgent(yield* memberDb(dana), {
          agentId: manager.id,
          followerId: eli,
          machines: true,
        });
        yield* unfollowAgent(yield* memberDb(dana), manager.id, ben);
        const moved = yield* askParts(AGENT_FOLLOWERS_READ, dana, path, sinceOf(before.followers));

        assert.deepEqual(deltaOf(moved.followers, "userId"), {
          whole: false,
          rows: [eli],
          gone: [ben],
        });

        const held = yield* Effect.forkChild(
          askParts(AGENT_FOLLOWERS_READ, dana, path, sinceOf(moved.followers)),
        );

        yield* TestClock.adjust(Duration.seconds(1));
        yield* leaveWorkspace(workspaceId, eli);
        yield* TestClock.adjust(Duration.seconds(25));
        const left = yield* Fiber.join(held);
        assert.deepEqual(deltaOf(left.followers, "userId"), { whole: true, rows: [], gone: [] });
      }),
  );

  it.effect(
    "an agent's origin and pages past their sync id answer the origin whole once a teammate who ran it renames themselves, only the page shown since, and the pages whole once the agent is deleted",
    () =>
      Effect.gen(function* () {
        const [dana, ben] = [yield* openUser, yield* openUser];
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, ben);
        const chief = yield* openChiefOfStaff(dana, workspaceId);

        const { id: taskId } = yield* createTask(dana, {
          organizationId: workspaceId,
          name: "Triage",
        });

        const started = yield* createAgent(dana, {
          taskId,
          descriptionSnapshot: null,
          prompt: "Triage the inbox.",
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          automationOrigin: {
            name: "Daily triage",
            firing: { kind: AUTOMATION_FIRING.MANUAL, userId: ben },
            prompt: "Triage the inbox.",
          },
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(started).agent.id;

        const show = (title: string) =>
          Effect.map(
            writePage(
              dana,
              agentPageOwner(chief.id),
              { title, html: `<p>${title}</p>` },
              { kind: PAGE_SHOWER.AGENT, agentId: chief.id },
            ),
            (page) => Option.getOrThrow(page).id,
          );

        yield* show("Week ahead");
        const originPath = `/api/live/agent-origin?id=${agentId}`;
        const pagesPath = `/api/live/agent-pages?id=${chief.id}`;
        const originBefore = yield* askParts(AGENT_ORIGIN_READ, dana, originPath, "");
        const pagesBefore = yield* askParts(AGENT_PAGES_READ, dana, pagesPath, "");
        assert.deepEqual(keysOf(originBefore.origin, "runnerName"), ["Test User"]);

        const db = yield* Database;
        yield* db.update(user).set({ name: "Ben Renamed" }).where(eq(user.id, ben));
        const shown = yield* show("Hiring plan");

        const heldOrigin = yield* Effect.forkChild(
          askParts(AGENT_ORIGIN_READ, dana, originPath, sinceOf(originBefore.origin)),
        );

        yield* TestClock.adjust(Duration.seconds(25));
        const origin = yield* Fiber.join(heldOrigin);

        const pages = yield* askParts(
          AGENT_PAGES_READ,
          dana,
          pagesPath,
          sinceOf(pagesBefore.pages),
        );

        assert.deepEqual(
          [deltaOf(origin.origin, "runnerName"), deltaOf(pages.pages)],
          [
            { whole: true, rows: ["Ben Renamed"], gone: [] },
            { whole: false, rows: [shown], gone: [] },
          ],
        );

        const heldPages = yield* Effect.forkChild(
          askParts(AGENT_PAGES_READ, dana, pagesPath, sinceOf(pages.pages)),
        );

        yield* TestClock.adjust(Duration.seconds(1));
        yield* db.delete(agentTable).where(eq(agentTable.id, chief.id));
        yield* TestClock.adjust(Duration.seconds(25));
        const deleted = yield* Fiber.join(heldPages);
        assert.deepEqual(deltaOf(deleted.pages), { whole: true, rows: [], gone: [] });
      }),
  );
});
