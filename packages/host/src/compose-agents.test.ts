import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { CALL_FAULT, ServiceReach } from "@repo/features";
import { type AgentBoot, BOOT_PHASE } from "@repo/features/agent-boot";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND, TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  AGENT_CURSOR_START,
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentStatus,
  type AgentSummary,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { FAILURE_FACT, GATE_CLOSED_BY } from "@repo/features/failure-facts";
import { GITHUB_IMAGE_TYPE } from "@repo/features/github-image";
import { FAILED_RUN_WINDOW_MILLIS } from "@repo/features/inbox-live";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  ACCOUNT_INBOX_ITEMS,
  type LIVE_READ,
  LIVE_SIGNED_OUT,
  type TranscriptNowAnswer,
} from "@repo/features/live-wire";
import { type CatalogModel, MODEL_PROVIDER, type ModelsAnswer } from "@repo/features/models-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { REPLY_BUTTON_ACTION, type ReplyButtonView } from "@repo/features/reply-button-wire";
import { taskSummaryOf } from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import { GATEWAY_METHOD } from "@repo/gateway";
import { ForegroundClock } from "@repo/runtime/effect";
import { temporaryDirectoryScoped, testForegroundClock } from "@repo/runtime/testing";
import {
  type EntityPool,
  entityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  NOT_KEPT,
  type RowKind,
} from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { isRecord, type WireRecord, type WireValue } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { createLiveQueryCollection } from "@tanstack/db";
import {
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Predicate,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect";
import { TestClock } from "effect/testing";
import {
  type AppAccountPreferences,
  type AppManagerChats,
  type AppState,
  type AppTranscript,
  OWN_TRANSCRIPT,
} from "./app-state.js";
import type { KeptModels } from "./compose-agents.js";
import { INBOX_CHANGE, INBOX_KEEPING, INBOX_THREAD, placedRow } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import { inboxRowsSource } from "./inbox-rows.js";
import { FOLLOW_RESEAL, LIVE_RESTART } from "./live-follow.js";
import { type LocalCopy, localCopy } from "./local-copy.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { taskListCollections } from "./task-list-collections.js";
import {
  type ACCOUNT_PARTS,
  AGENT,
  AGENT_ID,
  ATTACHMENT_ID,
  FOLLOWED,
  GATE_CLOSED_SIGNED_OUT,
  holding,
  ITEM,
  type ItemsLive,
  KEPT,
  LIVE_ANSWERED,
  MESSAGE_ID,
  NOW,
  nextPoll,
  OFFLINE,
  PAGE,
  PICTURE_ID,
  settled,
  subject,
  TASK_ID,
  type TranscriptLive,
  TURN_CHANGES,
  WAITING,
  WORKSPACE_ID,
} from "./testing/agents-subject.js";
import { localPlatform, localStore } from "./testing/local-store.js";
import type { PolledLive } from "./testing/polled-live.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";
import { HELD_TRANSCRIPTS } from "./transcript-follow.js";

it.effect("each method asks the service once and answers what it said, whole", () =>
  Effect.gen(function* () {
    const { acts, asked, sealTranscript } = yield* subject();
    sealTranscript(LIVE_ANSWERED);

    assert.deepEqual(
      yield* acts.AGENTS_DEFAULT_WRITE({
        model: "openai/gpt-6.1-sol",
        effort: "xhigh",
      }),
      { choice: { model: "openai/gpt-6.1-sol", effort: "xhigh" } },
    );
    assert.deepEqual(
      yield* acts.AGENTS_CHAPTERS_PROVIDER_WRITE({ provider: MODEL_PROVIDER.OPENAI }),
      { provider: MODEL_PROVIDER.OPENAI },
    );
    assert.deepEqual(yield* acts.AGENTS_LIST({ taskId: TASK_ID }), {
      agents: [AGENT],
    });
    assert.deepEqual(yield* acts.AGENTS_LIST({ taskId: TASK_ID, includeArchived: true }), {
      agents: [AGENT],
    });
    assert.deepEqual(
      yield* acts.AGENTS_WORKSPACE_LIST({
        workspaceId: "workspace-1",
        repository: "acme/relay",
      }),
      { agents: [AGENT] },
    );
    assert.deepEqual(
      yield* acts.AGENTS_START({
        taskId: TASK_ID,
        idempotencyKey: "press-1",
      }),
      { agent: { ...AGENT, status: AGENT_STATUS.STARTING } },
    );
    assert.deepEqual(
      yield* acts.AGENTS_MESSAGES({
        agentId: AGENT_ID,
        after: AGENT_CURSOR_START,
      }),
      {
        messages: [{ id: "m-1", role: "assistant", parts: [{ type: "text", text: "Hi" }] }],
        cursor: "2:1",
        status: AGENT_STATUS.RUNNING,
        title: null,
      },
    );
    assert.deepEqual(
      yield* acts.AGENTS_MESSAGES({
        agentId: AGENT_ID,
        after: AGENT_CURSOR_START,
        callId: "call-7",
      }),
      {
        messages: [{ id: "m-1", role: "assistant", parts: [{ type: "text", text: "Hi" }] }],
        cursor: "2:1",
        status: AGENT_STATUS.RUNNING,
        title: null,
      },
    );
    assert.deepEqual(
      yield* acts.AGENTS_MESSAGE({
        agentId: AGENT_ID,
        text: "Also expire them after a week.",
        clientKey: "send-1",
      }),
      { agent: AGENT },
    );
    assert.deepEqual(
      yield* acts.AGENTS_CHOOSE({
        agentId: AGENT_ID,
        model: "openai/gpt-6.1-sol",
        effort: "low",
      }),
      { agent: { ...AGENT, model: "openai/gpt-6.1-sol", effort: "low" } },
    );
    assert.deepEqual(
      yield* acts.AGENTS_RENAME({
        agentId: AGENT_ID,
        title: "Sign-out button",
      }),
      { agent: { ...AGENT, title: "Sign-out button" } },
    );
    assert.deepEqual(
      yield* acts.AGENTS_SERVERS({
        agentId: AGENT_ID,
        disabledServers: [INTEGRATION_PROVIDER.LINEAR],
      }),
      { agent: { ...AGENT, disabledServers: [INTEGRATION_PROVIDER.LINEAR] } },
    );
    assert.deepEqual(yield* acts.AGENTS_STOP({ agentId: AGENT_ID }), {
      agent: { ...AGENT, status: AGENT_STATUS.CANCELED },
    });
    assert.deepEqual(yield* acts.AGENTS_ARCHIVE({ agentId: AGENT_ID, archived: true }), {
      agent: { ...AGENT, archivedAt: 1_800_000_120_000 },
    });
    assert.deepEqual(yield* acts.AGENTS_PIN({ agentId: AGENT_ID, pinned: true }), {
      agent: AGENT,
    });
    assert.deepEqual(yield* acts.AGENTS_DELETE({ agentId: AGENT_ID }), {
      deleted: true,
      txid: "9102",
    });
    assert.deepEqual(yield* acts.AGENTS_PAGE({ agentId: AGENT_ID }), {
      agent: PAGE,
    });
    assert.deepEqual(
      yield* acts.AGENTS_TURN_CHANGES({ agentId: AGENT_ID, messageId: "line-1" }),
      TURN_CHANGES,
    );
    assert.deepEqual(
      yield* acts.AGENTS_GITHUB_IMAGE({
        agentId: AGENT_ID,
        src: "https://camo.githubusercontent.com/abc",
      }),
      { contentType: GITHUB_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" },
    );
    assert.deepEqual(
      yield* acts.AGENTS_INBOX_ATTACHMENT({
        itemId: ITEM.id,
        attachmentId: ATTACHMENT_ID,
      }),
      { contentType: INBOX_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" },
    );
    assert.deepEqual(
      yield* acts.AGENTS_PICTURE({
        agentId: AGENT_ID,
        pictureId: PICTURE_ID,
        callId: "call-worker",
      }),
      { contentType: INBOX_IMAGE_TYPE.PNG, base64: "iVBORw0KGgo=" },
    );
    assert.deepEqual(
      yield* acts.AGENTS_PART({
        agentId: AGENT_ID,
        messageId: "message-1",
        index: 2,
      }),
      { part: { type: "reasoning", text: "Whole." } },
    );
    assert.deepEqual(
      yield* acts.AGENTS_INBOX_ANSWER({
        itemId: ITEM.id,
        revision: 2,
        reply: INBOX_REPLY.ACKNOWLEDGED,
        clientKey: "answer-1",
      }),
      { item: { ...ITEM, revision: 3, status: INBOX_STATUS.ANSWERED }, taken: true },
    );
    assert.deepEqual(
      yield* acts.AGENTS_INBOX_CLOSE({
        itemId: ITEM.id,
        revision: 2,
        clientKey: "close-1",
      }),
      {
        item: { ...ITEM, status: INBOX_STATUS.CLOSED, closedBy: { userId: "u1", name: "Dana" } },
        taken: true,
      },
    );
    assert.deepEqual(
      yield* acts.AGENTS_INBOX_MESSAGE({
        itemId: ITEM.id,
        text: "Also page on-call.",
        attachments: [{ name: "pager.txt", mediaType: "text/plain", data: "b24tY2FsbA==" }],
        clientKey: "message-1",
      }),
      {
        item: {
          ...ITEM,
          messages: [
            {
              id: MESSAGE_ID,
              author: INBOX_MESSAGE_AUTHOR.MEMBER,
              text: "Also page on-call.",
              createdAt: ITEM.updatedAt,
            },
          ],
        },
      },
    );
    yield* acts.AGENTS_INBOX_MESSAGE({
      itemId: ITEM.id,
      text: "Ship it.",
      clientKey: "message-2",
      answers: { ask: MESSAGE_ID, reply: INBOX_REPLY.CHOSE, choices: ["Ship it"] },
    });
    assert.deepEqual(
      yield* acts.AGENTS_INBOX_START({
        agentId: AGENT_ID,
        title: "Annual plan copy",
        text: "Draft the annual plan's line too.",
        clientKey: "start-1",
      }),
      {
        item: {
          ...ITEM,
          title: "Annual plan copy",
          messages: [
            {
              id: MESSAGE_ID,
              author: INBOX_MESSAGE_AUTHOR.MEMBER,
              text: "Draft the annual plan's line too.",
              createdAt: ITEM.updatedAt,
            },
          ],
        },
      },
    );
    assert.deepEqual(yield* acts.AGENTS_INBOX_READ_STATE({ itemId: ITEM.id, unread: true }), {
      id: ITEM.id,
      unread: true,
    });
    assert.deepEqual(
      yield* acts.AGENTS_INBOX_READ_STATE({
        itemId: ITEM.id,
        unread: false,
      }),
      { id: ITEM.id, unread: false },
    );
    assert.deepEqual(yield* acts.AGENTS_INBOX_REMIND({ itemId: ITEM.id, until: 5_000 }), {
      id: ITEM.id,
      unread: false,
    });
    assert.deepEqual(
      yield* acts.AGENTS_INBOX_READ_ALL({
        workspaceId: WORKSPACE_ID,
        itemIds: [],
      }),
      { marked: 2 },
    );

    assert.deepEqual(asked, [
      "default:openai/gpt-6.1-sol:xhigh",
      `chapters-provider:${MODEL_PROVIDER.OPENAI}`,
      `list:${TASK_ID}`,
      `list:${TASK_ID}:archived`,
      "workspace:workspace-1:acme/relay",
      `start:${TASK_ID}:press-1:default`,
      `messages-now:${AGENT_ID}:${AGENT_CURSOR_START}`,
      `worker-now:${AGENT_ID}:call-7:${AGENT_CURSOR_START}`,
      `message:${AGENT_ID}:send-1:Also expire them after a week.`,
      `choose:${AGENT_ID}:openai/gpt-6.1-sol:low`,
      `rename:${AGENT_ID}:Sign-out button`,
      `servers:${AGENT_ID}:linear`,
      `stop:${AGENT_ID}`,
      `archive:${AGENT_ID}:true`,
      `pin:${AGENT_ID}:true`,
      `delete:${AGENT_ID}`,
      `page:${AGENT_ID}`,
      `turn-changes:${AGENT_ID}:line-1`,
      `github-image:${AGENT_ID}:https://camo.githubusercontent.com/abc`,
      `attachment:${ITEM.id}:${ATTACHMENT_ID}`,
      `picture:${AGENT_ID}:${PICTURE_ID}:call-worker`,
      `part:${AGENT_ID}:message-1:2:`,
      `answer:${ITEM.id}:2:${INBOX_REPLY.ACKNOWLEDGED}:answer-1`,
      `close:${ITEM.id}:2:close-1`,
      `inbox-message:${ITEM.id}:Also page on-call.:pager.txt:message-1`,
      `inbox-message:${ITEM.id}:Ship it.::message-2:answers ${MESSAGE_ID} chose Ship it`,
      `inbox-start:${AGENT_ID}:Annual plan copy:Draft the annual plan's line too.:start-1`,
      `inbox-unread:${ITEM.id}`,
      `inbox-read:${ITEM.id}`,
      `inbox-remind:${ITEM.id}:5000`,
      `inbox-read-all:${WORKSPACE_ID}`,
    ]);
  }),
);

it.effect(
  "behind a closed account gate, or on a run that sends nothing, every ask is unanswered",
  () =>
    Effect.gen(function* () {
      const signedOut = yield* subject({ signedIn: false });
      const offline = yield* subject({ sendsNetwork: false });

      assert.deepEqual(
        yield* signedOut.acts.AGENTS_LIST({ taskId: TASK_ID }),
        GATE_CLOSED_SIGNED_OUT,
      );
      assert.deepEqual(yield* offline.acts.AGENTS_LIST({ taskId: TASK_ID }), {
        failure: AGENT_CALL_FAILURE.UNANSWERED,
        cause: { _tag: FAILURE_FACT.GATE_CLOSED, code: GATE_CLOSED_BY.NO_NETWORK },
      });
      assert.deepEqual(signedOut.asked, []);
      assert.deepEqual(offline.asked, []);
    }),
);

it.effect(
  "a Start from an agent that names no task asks the service to start where that agent is, and one on a task still starts on it",
  () =>
    Effect.gen(function* () {
      const { acts, asked } = yield* subject();

      const fromTaskless = yield* acts.AGENTS_START({
        idempotencyKey: "press-continue",
        from: { agentId: AGENT_ID },
      });

      yield* acts.AGENTS_START({
        taskId: TASK_ID,
        idempotencyKey: "press-fork",
        from: { agentId: AGENT_ID },
      });

      assert.deepEqual(fromTaskless, { agent: { ...AGENT, status: AGENT_STATUS.STARTING } });
      assert.deepEqual(asked, [
        `start-from:${AGENT_ID}:press-continue`,
        `start:${TASK_ID}:press-fork:default`,
      ]);
    }),
);

/** The transcript's statements as they stand: `seq` its newest message, `turns` how many it has opened. */
function transcriptRows(live: { readonly transcript: TranscriptLive }, seq: number, turns = 1) {
  live.transcript.set({
    messages: [],
    turns: [{ status: "running", rows: turns, stopped: 0, changedAt: NOW - 1_000 }],
    conversation: [{ id: "conversation-1", title: null, revision: seq }],
    agent: [{ id: AGENT_ID, title: "Invites" }],
    workers: [],
    window: [],
    windowParts: [],
    queueRevision: [],
    launch: [],
    boot: [],
  });
}

/** One message of the window as its rows deliver it: a line of the agent's at `seq`, saying `text` in one part. */
function windowRow(seq: number, text: string) {
  return {
    row: {
      id: `m-${seq}`,
      seq,
      clientId: `client-${seq}`,
      turnId: null,
      role: "assistant",
      partCount: 1,
      metadata: null,
      placedAt: NOW,
      finishedAt: null,
      sender: null,
      senderName: null,
      senderModel: null,
      memberId: null,
      memberName: null,
      agentId: null,
      agentTaskId: null,
      journalId: null,
      afterStep: null,
      askTurnId: null,
      askAfterStep: null,
      turnStartedAt: null,
      turnStatus: null,
      turnModel: null,
      turnEffort: null,
      turnUsage: null,
      turnFailure: null,
      turnFastRefused: null,
    },
    part: {
      messageId: `m-${seq}`,
      index: 0,
      part: { type: "text", text },
      cutField: null,
      bytes: null,
      head: null,
      tail: null,
    },
  };
}

/** A page the service answers read at once: its messages, its cursor, its status, and whether its held read would have held. */
function pageNow(
  cursor: string,
  options: { holds: boolean; text?: string; status?: AgentStatus },
): TranscriptNowAnswer {
  return {
    messages:
      options.text === undefined
        ? []
        : [{ id: `m-${cursor}`, role: "assistant", parts: [{ type: "text", text: options.text }] }],
    cursor,
    status: options.status ?? AGENT_STATUS.RUNNING,
    title: "Invites",
    holds: options.holds,
  };
}

/** A page's read as the host times it while the test's clock stands at its start. */
const UNMOVED_READ = { followedAt: 0, askedAt: 0, answeredAt: 0, laidAt: 0 };

/** The newest page the service answers: one message, the cursor to follow on from, and where the older page is read below. */
function newestPage(cursor: string, text: string, before?: string): AgentNewestAnswer {
  return {
    messages: [{ id: `m-${cursor}`, role: "assistant", parts: [{ type: "text", text }] }],
    cursor,
    status: AGENT_STATUS.RUNNING,
    title: "Invites",
    ...(before === undefined ? undefined : { before }),
  };
}

it.effect(
  "a held transcript opens on its newest page, read once beside the live read and laid on the held transcripts, and reads on from its cursor once, as the live read's first rows land, so a message written while the live read was sealed is laid, once, and the page caught up; a short page is caught up, and the next is read only as the statements move or at the edge the service names; letting it go stops the following",
  () =>
    Effect.gen(function* () {
      const {
        acts,
        asked,
        held,
        sealTranscript,
        pageNow: script,
        pageNewest,
        live,
      } = yield* subject();

      sealTranscript(LIVE_ANSWERED);
      const newest = newestPage("1:0", "Reading the invites.", "40");
      pageNewest(newest);

      // A message is written after the newest page is read, while the live read is sealed.
      const between = {
        ...pageNow("2:0", { holds: true, text: "Writing the expiry." }),
        wakeIn: 3_000,
      };

      script(between);
      const letGo = yield* holding(acts.AGENTS_TRANSCRIPT.hold(FOLLOWED));
      yield* settled;
      const word = { status: AGENT_STATUS.RUNNING, title: "Invites" };

      // Note that nothing is read past the newest page before the live read's first rows land, since it was read just now up to its cursor.
      assert.deepEqual(held(), [
        {
          messages: newest.messages,
          before: "40",
          cursor: "1:0",
          word: { ...word, caughtUp: false },
          pages: 1,
          // The clock stands at the start, so every time of the read is its start; the fake service answers at once.
          read: UNMOVED_READ,
          newest: { from: newest.messages[0]?.id, before: "40" },
        },
      ]);
      assert.deepEqual(asked.toSorted(), [
        `messages-newest:${AGENT_ID}:cut`,
        `transcript-live:${AGENT_ID}`,
      ]);

      // The live read's first rows read on from the newest page's cursor, never from the start, and the message written between is laid once.
      transcriptRows(live, 2);
      yield* settled;
      assert.deepEqual(held()[1], {
        messages: [...newest.messages, ...between.messages],
        before: "40",
        cursor: "2:0",
        word: { ...word, caughtUp: true },
        pages: 2,
        read: { ...UNMOVED_READ, newest: { askedAt: 0, answeredAt: 0, laidAt: 0, pastAskedAt: 0 } },
        newest: { from: newest.messages[0]?.id, before: "40" },
      });
      const reads = asked.filter((ask) => ask.startsWith("messages-"));

      assert.deepEqual(reads, [`messages-newest:${AGENT_ID}:cut`, `messages-now:${AGENT_ID}:1:0`]);

      // Note that a short page is caught up, so nothing is read again until the clock reaches the edge the service named.
      yield* TestClock.adjust("2 seconds");
      yield* settled;
      assert.equal(held().length, 2);
      yield* TestClock.adjust("1 second");
      yield* settled;
      assert.equal(held().length, 3);
      assert.equal(asked.at(-1), `messages-now:${AGENT_ID}:2:0`);
      assert.deepEqual(ids(held().at(-1)), ["m-1:0", "m-2:0"]);

      const moved = pageNow("3:0", { holds: false, text: "Testing the expiry." });
      script(moved);
      // A turn opening is what reads the page again; its messages come as rows (see the window's own test).
      transcriptRows(live, 3, 2);
      yield* settled;
      assert.deepEqual(ids(held().at(-1)), ["m-1:0", "m-2:0", "m-3:0"]);
      assert.equal(asked.filter((ask) => ask.startsWith("messages-newest")).length, 1);
      assert.ok(!asked.includes(`messages-now:${AGENT_ID}:${AGENT_CURSOR_START}`));

      yield* letGo;
      const laidBefore = held().length;
      const askedBefore = asked.length;
      transcriptRows(live, 4, 3);
      yield* nextPoll;
      assert.equal(held().length, laidBefore, "a transcript let go moves no more");
      assert.equal(asked.length, askedBefore, "nor reads anything");
    }),
);

it.effect(
  "a transcript's reads say how long the process stood still, from the loop stalls the platform provided beside the composer, and a page read past a newest page says the newest page's own read",
  () =>
    Effect.gen(function* () {
      const {
        acts,
        held,
        sealTranscript,
        pageNow: script,
        pageNewest,
        live,
      } = yield* subject({
        stalls: { worstWithin: () => 7 },
      });

      sealTranscript(LIVE_ANSWERED);
      pageNewest(newestPage("1:0", "Reading the invites.", "40"));
      script(pageNow("2:0", { holds: true, text: "Writing the expiry." }));
      yield* holding(acts.AGENTS_TRANSCRIPT.hold(FOLLOWED));
      yield* settled;
      transcriptRows(live, 2);
      yield* settled;

      assert.deepEqual(
        held().map((rows) => rows?.read),
        [
          { ...UNMOVED_READ, stalledMs: 7 },
          {
            ...UNMOVED_READ,
            stalledMs: 7,
            newest: { askedAt: 0, answeredAt: 0, laidAt: 0, pastAskedAt: 0 },
          },
        ],
      );
    }),
);

it.effect(
  "a page read past a newest page after its first read failed says the wait on the live read's first rows ended as that first read was asked, not as it was asked again",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, pageNow: script, pageNewest, live } = yield* subject();
      sealTranscript(LIVE_ANSWERED);
      pageNewest(newestPage("1:0", "Reading the invites.", "40"));
      script(
        { failure: "unanswered" },
        pageNow("2:0", { holds: true, text: "Writing the expiry." }),
      );
      yield* holding(acts.AGENTS_TRANSCRIPT.hold(FOLLOWED));
      yield* settled;
      // The live read's first rows land at once, and the first read past the newest page gets no answer.
      transcriptRows(live, 2);
      yield* settled;
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      const read = held().at(-1)?.read;

      assert.deepEqual(ids(held().at(-1)), ["m-1:0", "m-2:0"]);
      assert.ok((read?.askedAt ?? 0) > 0, "the page that landed was asked again, after the wait");
      assert.equal(read?.newest?.pastAskedAt, 0);
    }),
);

it.effect(
  "a held transcript's newest messages are laid as its window's rows draw them, each once and as caught up, beside what the last page said of the agent, with no page read again; a message whose parts are not all in waits for them",
  () =>
    Effect.gen(function* () {
      const {
        acts,
        asked,
        held,
        sealTranscript,
        pageNow: script,
        pageNewest,
        live,
      } = yield* subject();

      sealTranscript(LIVE_ANSWERED);
      pageNewest(newestPage("1:0", "Reading the invites."));
      script(pageNow("1:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 1);
      yield* settled;
      const reads = () => asked.filter((ask) => ask.startsWith("messages-")).length;
      const readBefore = reads();
      const laidBefore = held().length;

      const first = windowRow(2, "Writing the expiry.");
      const second = windowRow(3, "Testing the expiry.");
      // The second message's part has not landed yet, so only the first is drawn.
      live.transcript.set({ window: [first.row, second.row], windowParts: [first.part] });
      yield* nextPoll;
      live.transcript.set({ windowParts: [first.part, second.part] });
      yield* nextPoll;
      // Rows answered again alike lay nothing more.
      live.transcript.set({ window: [first.row, second.row] });
      yield* nextPoll;

      assert.deepEqual(
        held()
          .slice(laidBefore)
          .map((rows) => [rows?.messages.slice(1), rows?.word?.caughtUp]),
        [
          [[said(2, "Writing the expiry.")], true],
          [[said(2, "Writing the expiry."), said(3, "Testing the expiry.")], true],
        ],
      );
      assert.equal(reads(), readBefore);

      // A turn moving reads the page past the messages the rows laid.
      transcriptRows(live, 3, 2);
      yield* nextPoll;
      assert.equal(asked.at(-1), `messages-now:${AGENT_ID}:3:0`);
    }),
);

it.effect(
  "the window's rows drawing messages older than the newest page told never join them after its newest, so the window stays in order and a launch keeps the newest page, while one an older page laid on the transcript is still told as it moves",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, pageNow: script, pageNewest, live } = yield* subject();
      sealTranscript(LIVE_ANSWERED);
      pageNewest({ ...newestPage("3:0", "", "40"), messages: [said(3, "Sending the invites.")] });
      script(pageNow("3:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 3);
      yield* settled;
      // The reader scrolls back, and an older page lays the first message on the transcript shown.
      yield* acts.AGENTS_TRANSCRIPT_OLDER({ ...FOLLOWED, before: "40" });
      assert.deepEqual(ids(held().at(-1)), ["m-1", "m-3"]);

      // The live read's first rows are the newest it holds, the page's message among them and two older than it.
      const rows = [
        windowRow(1, "Still reading the invites."),
        windowRow(2, "Writing the invites."),
        windowRow(3, "Sending the invites."),
      ];

      live.transcript.set({
        window: rows.map((each) => each.row),
        windowParts: rows.map((each) => each.part),
      });
      yield* nextPoll;

      assert.deepEqual(ids(held().at(-1)), ["m-1", "m-3"]);
      assert.deepEqual(held().at(-1)?.messages[0], said(1, "Still reading the invites."));
    }),
);

it.effect(
  "a line of the developer's that lands awaiting its turn after a stopped turn is laid with the agent at work, never under the stopped turn's word",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, pageNow: script, pageNewest, live } = yield* subject();
      sealTranscript(LIVE_ANSWERED);
      pageNewest(newestPage("1:0", "Reading the invites.", "40"));
      script(
        pageNow("1:0", {
          holds: false,
          text: "Reading the invites.",
          status: AGENT_STATUS.CANCELED,
        }),
      );
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 1);
      yield* nextPoll;

      // A queue's Resume hands on the member's line, which lands before any turn takes it.
      const line = windowRow(2, "Open the pull request.");
      live.transcript.set({
        window: [{ ...line.row, role: "user", turnStatus: null }],
        windowParts: [line.part],
      });
      yield* nextPoll;

      const laid = held().find((rows) => ids(rows)?.includes("m-2"));
      assert.ok(laid, "the line was laid");
      assert.equal(laid.word?.status, AGENT_STATUS.RUNNING);
    }),
);

it.effect(
  "a held transcript reads its page again when only the agent's queue moves, the page laid with the queue's revision it was read at, when only its first launch's boot moves, or when a line of the developer's lands awaiting its turn, whoever wrote it",
  () =>
    Effect.gen(function* () {
      const {
        acts,
        asked,
        held,
        sealTranscript,
        pageNow: script,
        pageNewest,
        live,
      } = yield* subject();

      sealTranscript(LIVE_ANSWERED);
      pageNewest(newestPage("1:0", "Reading the invites.", "40"));
      script(pageNow("1:0", { holds: false, text: "Reading the invites." }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 1);
      yield* settled;
      const reads = () => asked.filter((ask) => ask.startsWith("messages-now")).length;

      // A message queued, edited, sent, or the queue paused: nothing but its revision moves.
      const beforeQueue = reads();
      live.transcript.set({ queueRevision: [{ revision: 1 }] });
      yield* nextPoll;
      assert.equal(reads(), beforeQueue + 1, "the queue moving reads the page");
      assert.equal(held().at(-1)?.word?.queueRevision, 1, "its queue is at least that new");

      // A first launch's boot moving on, from Starting to its hand-off, moves nothing else.
      const beforeBoot = reads();
      live.transcript.set({ boot: [{ attempt: 1, phase: "handing-off", failure: null }] });
      yield* nextPoll;
      assert.equal(reads(), beforeBoot + 1, "the boot moving reads the page");

      // A queue's hand-off writes the member's line before its turn is opened; the page says the agent runs.
      const beforeLine = reads();
      const line = windowRow(2, "Open the pull request.");
      live.transcript.set({
        window: [{ ...line.row, role: "user", turnStatus: null }],
        windowParts: [line.part],
      });
      yield* nextPoll;
      assert.equal(reads(), beforeLine + 1, "a line awaiting its turn reads the page");
    }),
);

/** A queued message's id, as its window minted it. */
const QUEUED_ID = "4e2d6c8a-1f3b-4a5c-9d7e-8b0a2c4e6f13";

/** The agent's queue holding the one message, saying `text`, at `revision`. */
function queueOf(text: string, revision: number) {
  return { messages: [{ id: QUEUED_ID, text, queuedBy: "user-dana" }], revision };
}

/** The words of the queued messages the held transcript last laid. */
function queuedTexts(held: () => readonly (AppTranscript | undefined)[]) {
  return held()
    .at(-1)
    ?.word?.queue?.messages.map((message) => message.text);
}

/** An edit of the queued message, as the window asks it. */
const EDITED = {
  agentId: AGENT_ID,
  change: { change: QUEUE_CHANGE.EDIT, messageId: QUEUED_ID, text: "Run the tests and fix them" },
};

/** A held transcript whose newest page and first page past it carry the queue holding "Run the tests" at its first revision. */
function queueFollowed(accountId?: () => string | undefined, boot?: AgentBoot) {
  return Effect.gen(function* () {
    const harness = yield* subject(accountId === undefined ? {} : { accountId });
    const booted = boot === undefined ? {} : { boot };
    harness.sealTranscript(LIVE_ANSWERED);
    harness.pageNewest({
      ...newestPage("1:0", "Reading the invites."),
      queue: queueOf("Run the tests", 1),
      ...booted,
    });
    harness.pageNow({
      ...pageNow("1:0", { holds: false }),
      queue: queueOf("Run the tests", 1),
      ...booted,
    });
    yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
    yield* settled;
    transcriptRows(harness.live, 1);
    yield* settled;
    assert.deepEqual(queuedTexts(harness.held), ["Run the tests"]);

    return harness;
  });
}

it.effect(
  "an edit of a queued message is drawn in the agent's transcript before the service answers it, and taken back where the service refused it",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerQueue } = yield* queueFollowed();
      const answered = yield* Deferred.make<void>();
      answerQueue({ failure: AGENT_CALL_FAILURE.NOT_FOUND }, Deferred.await(answered));

      const edit = yield* Effect.forkChild(acts.AGENTS_QUEUE(EDITED));
      yield* settled;
      assert.deepEqual(queuedTexts(held), ["Run the tests and fix them"]);

      yield* Deferred.succeed(answered, undefined);
      assert.deepEqual(yield* Fiber.join(edit), { failure: AGENT_CALL_FAILURE.NOT_FOUND });
      assert.deepEqual(queuedTexts(held), ["Run the tests"]);
    }),
);

it.effect(
  "an edit the service answered stands until a page carries its queue, so a page read before it lands without putting the old words back",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerQueue, pageNow: script, live } = yield* queueFollowed();
      answerQueue({ queue: queueOf("Run the tests and fix them", 3) });
      yield* acts.AGENTS_QUEUE(EDITED);
      assert.deepEqual(queuedTexts(held), ["Run the tests and fix them"]);

      // A page read before the edit landed answers after it.
      script({ ...pageNow("1:0", { holds: false }), queue: queueOf("Run the tests", 1) });
      live.transcript.set({ queueRevision: [{ revision: 1 }] });
      yield* nextPoll;
      assert.deepEqual(queuedTexts(held), ["Run the tests and fix them"]);

      // A page carrying a later change of the queue is drawn as it says.
      script({
        ...pageNow("1:0", { holds: false }),
        queue: queueOf("Run the tests, then open the pull request", 3),
      });
      live.transcript.set({ queueRevision: [{ revision: 3 }] });
      yield* nextPoll;
      assert.deepEqual(queuedTexts(held), ["Run the tests, then open the pull request"]);
    }),
);

/** The key a message sent from a window goes under. */
const SENT_KEY = "a3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

/** A message sent to the agent, as the window asks it. */
const SENT = { agentId: AGENT_ID, text: "Deploy to staging", clientKey: SENT_KEY };

/** Where the message saying `text` stands in each transcript laid from the `from`th on: queued, sending, both, or neither. */
function placesOf(
  held: () => readonly (AppTranscript | undefined)[],
  from: number,
  text: string,
): readonly string[] {
  return held()
    .slice(from)
    .map((transcript) => {
      const queued = transcript?.word?.queue?.messages.some((each) => each.text === text) === true;
      const sending = transcript?.sending?.some((each) => each.text === text) === true;

      return queued && sending ? "both" : queued ? "queued" : sending ? "sending" : "neither";
    });
}

/** The places a message stood in, each once, in the order it stood in them. */
function placesIn(places: readonly string[]): readonly string[] {
  return places.filter((place, at) => places[at - 1] !== place);
}

it.effect(
  "a message sent while the agent's machine boots stands in its queue from the moment it is sent, where the service puts it, and never in the transcript",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerMessage, answerQueue, queueChanges } = yield* queueFollowed(
        undefined,
        { phase: BOOT_PHASE.STARTING, since: NOW },
      );

      const from = held().length;
      const answered = yield* Deferred.make<void>();

      const queued = {
        id: "6b1e0c9d-2a3f-4b5c-8d7e-9f0a1b2c3d4e",
        text: SENT.text,
        queuedBy: "user-dana",
        sendKey: SENT_KEY,
      };

      answerMessage(
        {
          agent: AGENT,
          queued: { messages: [...queueOf("Run the tests", 1).messages, queued], revision: 2 },
        },
        Deferred.await(answered),
      );

      const sent = yield* Effect.forkChild(acts.AGENTS_MESSAGE(SENT));
      yield* settled;
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(sent);
      yield* settled;

      assert.deepEqual(placesIn(placesOf(held, from, SENT.text)), ["queued"]);

      // An edit asked under the key it was drawn by reaches the row the service stored it under.
      answerQueue({ queue: { messages: queueOf("Run the tests", 1).messages, revision: 3 } });
      yield* acts.AGENTS_QUEUE({
        agentId: AGENT_ID,
        change: { change: QUEUE_CHANGE.DELETE, messageId: SENT_KEY },
      });
      assert.deepEqual(queueChanges.at(-1), { change: QUEUE_CHANGE.DELETE, messageId: queued.id });
    }),
);

it.effect(
  "a message sent while the agent's machine boots that the service did not answer stands in its queue alone while it waits to go again, never refused beside it",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerMessage } = yield* queueFollowed(undefined, {
        phase: BOOT_PHASE.STARTING,
        since: NOW,
      });

      const from = held().length;
      answerMessage(OFFLINE);
      const sent = yield* Effect.forkChild(acts.AGENTS_MESSAGE(SENT));
      yield* settled;
      yield* TestClock.adjust("2 seconds");
      assert.deepEqual(placesIn(placesOf(held, from, SENT.text)), ["queued"]);
      yield* Fiber.interrupt(sent);
    }),
);

it.effect(
  "a message sent to an agent just made, before its transcript's first page says it boots, stands in its queue too",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({
        agentListed: () => ({ ...AGENT, status: AGENT_STATUS.STARTING, turnId: null }),
      });

      const answered = yield* Deferred.make<void>();
      harness.answerMessage({ agent: AGENT }, Deferred.await(answered));
      const sent = yield* Effect.forkChild(harness.acts.AGENTS_MESSAGE(SENT));
      yield* settled;

      // The first page lands after the send was asked.
      harness.sealTranscript(LIVE_ANSWERED);
      harness.pageNewest({
        ...newestPage("1:0", "Reading the invites."),
        queue: queueOf("Run the tests", 1),
      });
      harness.pageNow({ ...pageNow("1:0", { holds: false }), queue: queueOf("Run the tests", 1) });
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(harness.live, 1);
      yield* settled;

      assert.deepEqual(placesIn(placesOf(harness.held, 0, SENT.text)), ["queued"]);
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.interrupt(sent);
    }),
);

it.effect(
  "a queued message steered moves out of the queue and into the transcript as the member's line in one draw, before the service answers",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerQueue } = yield* queueFollowed();
      const from = held().length;
      const answered = yield* Deferred.make<void>();
      answerQueue({ queue: { messages: [], revision: 2 } }, Deferred.await(answered));

      const steer = yield* Effect.forkChild(
        acts.AGENTS_QUEUE({
          agentId: AGENT_ID,
          change: { change: QUEUE_CHANGE.STEER, messageId: QUEUED_ID },
        }),
      );

      yield* settled;
      assert.deepEqual(
        held()
          .at(-1)
          ?.sending?.map((each) => each.id),
        [sentLineId(QUEUED_ID)],
        "it stands under the id its row lands under",
      );

      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(steer);
      yield* settled;
      assert.deepEqual(placesIn(placesOf(held, from, "Run the tests")), ["sending"]);
    }),
);

it.effect(
  "a message the service refused stands where it went, marked with why, until it is sent again under its key, which draws it on its way in its place, or let go",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerMessage } = yield* queueFollowed();
      answerMessage({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.AGENTS_MESSAGE(SENT);
      yield* settled;
      const refused = () => held().at(-1)?.sending ?? [];
      assert.deepEqual(
        refused().map((each) => each.refused?.failure),
        [AGENT_CALL_FAILURE.UNANSWERED],
      );

      // Sent again under its key, it stands once, on its way.
      const from = held().length;
      const answered = yield* Deferred.make<void>();
      answerMessage({ agent: AGENT }, Deferred.await(answered));
      const again = yield* Effect.forkChild(acts.AGENTS_MESSAGE(SENT));
      yield* settled;
      assert.deepEqual(
        refused().map((each) => each.refused?.failure),
        [undefined],
      );
      assert.ok(
        held()
          .slice(from)
          .every((transcript) => transcript?.sending?.length === 1),
        "the line never leaves the transcript, nor stands twice",
      );

      // Refused once more, and let go.
      answerMessage({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(again);
      yield* acts.AGENTS_MESSAGE(SENT);
      yield* acts.AGENTS_UNSEND({ agentId: AGENT_ID, lineId: sentLineId(SENT_KEY) });
      yield* settled;
      assert.deepEqual(refused(), []);
    }),
);

it.effect(
  "a message the service did not answer stands on its way, never refused, and is sent again under its key once the service answers",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerMessage, asked } = yield* queueFollowed();
      answerMessage(OFFLINE);
      const going = yield* Effect.forkChild(acts.AGENTS_MESSAGE(SENT));
      yield* settled;
      assert.deepEqual(
        (held().at(-1)?.sending ?? []).map((each) => [each.clientKey, each.refused]),
        [[SENT_KEY, undefined]],
      );

      answerMessage({ agent: AGENT });
      yield* TestClock.adjust("2 seconds");
      assert.deepEqual(yield* Fiber.join(going), { agent: AGENT });
      assert.deepEqual(
        asked.filter((ask) => ask.startsWith("message:")),
        [
          `message:${AGENT_ID}:${SENT_KEY}:${SENT.text}`,
          `message:${AGENT_ID}:${SENT_KEY}:${SENT.text}`,
        ],
      );
      assert.ok(
        (held().at(-1)?.sending ?? []).every((each) => each.refused === undefined),
        "the line goes on standing on its way until its row lands",
      );
    }),
);

/** Dana's local database over `stateRoot` opened as a sign-in opens it, laying back `harness`'s refused messages. */
function signedInLocal(
  stateRoot: string,
  harness: Effect.Success<ReturnType<typeof queueFollowed>>,
) {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();
    const local = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(Scope.provide(scope));
    yield* local.open("user-dana", harness.refused);
    yield* settled;

    return { local, quit: Scope.close(scope, Exit.void) };
  });
}

/** The refused messages the agent's held transcript last drew. */
function refusedDrawn(harness: Effect.Success<ReturnType<typeof queueFollowed>>) {
  return (harness.held().at(-1)?.sending ?? []).map(({ text, clientKey, refused }) => ({
    text,
    clientKey,
    failure: refused?.failure,
  }));
}

/** `SENT` as it is drawn refused, under the key it went under. */
const SENT_REFUSED = {
  text: SENT.text,
  clientKey: SENT.clientKey,
  failure: AGENT_CALL_FAILURE.UNANSWERED,
};

/** A held transcript whose message `SENT` the service refused. */
const refusedSent = Effect.gen(function* () {
  const harness = yield* queueFollowed();
  harness.answerMessage({ failure: AGENT_CALL_FAILURE.UNANSWERED });
  yield* harness.acts.AGENTS_MESSAGE(SENT);
  yield* settled;

  return harness;
});

it.effect(
  "a message the service refused is drawn where it went again after a relaunch, from the account's local database, its key the one it went under and the comment line it carried",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const before = yield* queueFollowed();
      const first = yield* signedInLocal(stateRoot, before);
      const comment = { title: "Checkout", words: '> button "Place order"\n\nMake it primary' };
      before.answerMessage({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* before.acts.AGENTS_MESSAGE({ ...SENT, comment });
      yield* settled;
      yield* first.quit;

      const after = yield* queueFollowed();
      yield* (yield* signedInLocal(stateRoot, after)).quit;
      assert.deepEqual(refusedDrawn(after), [SENT_REFUSED]);
      assert.deepEqual(
        (after.held().at(-1)?.sending ?? []).map((message) => message.comment),
        [comment],
      );
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "two messages sent to an agent while the service does not answer are both drawn refused where they went after a relaunch, the second though it waited its turn behind the first",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const before = yield* queueFollowed();
      const first = yield* signedInLocal(stateRoot, before);

      const second = {
        ...SENT,
        text: "Then ship it",
        clientKey: "c5d6e7f8-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
      };

      before.answerMessage(OFFLINE);
      yield* Effect.forkChild(before.acts.AGENTS_MESSAGE(SENT));
      yield* Effect.forkChild(before.acts.AGENTS_MESSAGE(second));
      yield* settled;
      yield* first.quit;

      const after = yield* queueFollowed();
      yield* (yield* signedInLocal(stateRoot, after)).quit;
      assert.deepEqual(refusedDrawn(after), [
        SENT_REFUSED,
        { text: second.text, clientKey: second.clientKey, failure: AGENT_CALL_FAILURE.UNANSWERED },
      ]);
    }).pipe(Effect.provide(localPlatform)),
);

it.effect("a message refused is let go at a sign-out, and drawn no more at the next sign-in", () =>
  Effect.gen(function* () {
    const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
    const before = yield* refusedSent;
    const first = yield* signedInLocal(stateRoot, before);
    yield* before.refused.forgotten;
    yield* first.local.forget;
    yield* first.quit;

    const after = yield* queueFollowed();
    yield* (yield* signedInLocal(stateRoot, after)).quit;
    assert.deepEqual(refusedDrawn(after), []);
  }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a message one account sent, on its way or refused, is never drawn for another account signed in to the same host",
  () =>
    Effect.gen(function* () {
      let signedIn = "user-dana";
      const { acts, held, answerMessage, answerQueue } = yield* queueFollowed(() => signedIn);

      // On its way: drawn for its sender, and for nobody else.
      const answered = yield* Deferred.make<void>();
      answerMessage({ agent: AGENT }, Deferred.await(answered));

      const going = yield* Effect.forkChild(
        acts.AGENTS_MESSAGE({ ...SENT, clientKey: "b4e2d3c5-6f7a-4b8c-9d0e-1f2a3b4c5d6e" }),
      );

      yield* settled;
      assert.equal(held().at(-1)?.sending?.length, 1);
      signedIn = "user-ravi";
      answerQueue({ queue: queueOf("Run the tests and fix them", 2) });
      // Note that the change waits behind the send, but is drawn as it is asked, which draws the transcript again.
      const resumed = yield* Effect.forkChild(acts.AGENTS_QUEUE(EDITED));
      yield* settled;
      assert.equal(held().at(-1)?.sending, undefined);
      signedIn = "user-dana";
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(going);
      yield* Fiber.join(resumed);

      // Refused: kept for its sender, and drawn for nobody else.
      answerMessage({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.AGENTS_MESSAGE(SENT);
      yield* settled;
      assert.equal(
        held()
          .at(-1)
          ?.sending?.filter((each) => each.refused !== undefined).length,
        1,
      );
      signedIn = "user-ravi";
      answerQueue({ queue: queueOf("Run the tests, then ship it", 3) });
      yield* acts.AGENTS_QUEUE({
        agentId: AGENT_ID,
        change: {
          change: QUEUE_CHANGE.EDIT,
          messageId: QUEUED_ID,
          text: "Run the tests, then ship it",
        },
      });
      yield* settled;
      assert.deepEqual(queuedTexts(held), ["Run the tests, then ship it"]);
      assert.equal(held().at(-1)?.sending, undefined);
    }),
);

/**
 * A follow whose rows draw `m-2` as "Writing the expiry." at the
 * conversation's revision 2 while a moved turn's page is read, the page
 * answering `pageText` for it at the cursor named: every transcript laid
 * from the moment the turn moved, once the page and a delivery of the rows
 * after it landed.
 */
function laidBesideRead(pageCursor: string, pageText: string) {
  return Effect.gen(function* () {
    const {
      acts,
      held,
      sealTranscript,
      pageNow: script,
      holdPages,
      pageNewest,
      live,
    } = yield* subject();

    sealTranscript(LIVE_ANSWERED);
    pageNewest(newestPage("1:0", "Reading the invites."));
    script(pageNow("1:0", { holds: true }));
    yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
    yield* settled;
    transcriptRows(live, 1);
    yield* settled;
    const laidBefore = held().length;

    const answer = yield* Deferred.make<void>();
    holdPages(Deferred.await(answer));

    const read: TranscriptNowAnswer = {
      ...pageNow(pageCursor, { holds: false }),
      messages: [said(2, pageText), said(3, "Testing the expiry.")],
    };

    script(read);
    // A turn opening reads the page, which the service is slow to answer.
    transcriptRows(live, 2, 2);
    yield* nextPoll;
    const drawn = windowRow(2, "Writing the expiry.");
    live.transcript.set({ window: [drawn.row], windowParts: [drawn.part] });
    yield* nextPoll;
    const beside = held().slice(laidBefore);

    yield* Deferred.succeed(answer, undefined);
    yield* settled;
    // The rows answer again as they stood, which lays nothing older than the page.
    live.transcript.set({ windowParts: [drawn.part] });
    yield* nextPoll;

    return { beside, after: held().slice(laidBefore + beside.length) };
  });
}

/** One of the agent's messages, at `seq`, saying `text` in one part. */
function said(seq: number, text: string) {
  return { id: `m-${seq}`, role: "assistant" as const, parts: [{ type: "text", text }] };
}

/** The ids of the messages a held transcript holds, in order. */
function ids(rows: AppTranscript | undefined): readonly string[] | undefined {
  return rows?.messages.map((message) => message.id);
}

it.effect(
  "a message the window's rows draw while a moved turn's page is read is laid at once, and the page's older copy of it is left out where the page read it at an older revision",
  () =>
    Effect.gen(function* () {
      const { beside, after } = yield* laidBesideRead("3:0", "Writ");

      assert.deepEqual(
        beside.map((rows) => rows?.messages.slice(1)),
        [[said(2, "Writing the expiry.")]],
      );
      assert.deepEqual(
        after.map((rows) => rows?.messages.slice(1)),
        [[said(2, "Writing the expiry."), said(3, "Testing the expiry.")]],
      );
    }),
);

it.effect(
  "a page read at the rows' revision or later lays its newer copy of a message the rows drew beside it, and the rows never draw the older one back over it",
  () =>
    Effect.gen(function* () {
      const newer = "Writing the expiry, then testing it.";
      const { after } = yield* laidBesideRead("3:5", newer);

      assert.deepEqual(
        after.map((rows) => rows?.messages.slice(1)),
        [[said(2, newer), said(3, "Testing the expiry.")]],
      );
    }),
);

it.effect(
  "a full page is followed by the next at once, and the short one after it is caught up",
  () =>
    Effect.gen(function* () {
      const { acts, asked, held, sealTranscript, pageNow: script, live } = yield* subject();
      sealTranscript(LIVE_ANSWERED);

      const full: TranscriptNowAnswer = {
        ...pageNow("2:0", { holds: false }),
        messages: Array.from({ length: AGENT_BOUNDS.MESSAGES_PAGE }, (_, index) => ({
          id: `m-full-${index}`,
          role: "assistant" as const,
          parts: [{ type: "text" as const, text: `Step ${index}` }],
        })),
      };

      const rest = pageNow("3:0", { holds: true, text: "Done." });
      script(full, rest);
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 2);
      yield* settled;
      const laid = held().map((rows) => rows?.word?.caughtUp);
      assert.deepEqual(laid.slice(0, 3), [false, false, true]);
      assert.deepEqual(asked.filter((ask) => ask.startsWith("messages-now")).slice(0, 2), [
        `messages-now:${AGENT_ID}:1:0`,
        `messages-now:${AGENT_ID}:2:0`,
      ]);
    }),
);

it.effect(
  "a live read that gets no answer is asked again past the bound on a backoff, and the transcript reads on the moment the service answers again",
  () =>
    Effect.gen(function* () {
      const answeredAt = (yield* ForegroundClock).now();
      const reach = yield* SubscriptionRef.make({ reachable: false, answeredAt });
      yield* Effect.gen(function* () {
        const { acts, asked, held, sealTranscript, live } = yield* subject();
        const seals = () => asked.filter((ask) => ask === `transcript-live:${AGENT_ID}`).length;
        sealTranscript(OFFLINE);
        yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
        yield* settled;
        yield* TestClock.adjust("2 minutes");
        yield* settled;
        // Note that the waits double from two seconds, asking at 0, 2, 6, 14, 30, and 62 seconds: past the bound of refusals, and nowhere near once a second.
        assert.equal(seals(), 6);
        assert.deepEqual(
          held().at(-1)?.failure,
          OFFLINE,
          "the read said it got no answer, never that it gave up",
        );

        // Note that the read never gave up, so the service answering again asks at once, a minute short of its wait.
        sealTranscript(LIVE_ANSWERED);
        yield* SubscriptionRef.set(reach, { reachable: true, answeredAt });
        yield* settled;
        assert.equal(seals(), 7);
        transcriptRows(live, 2);
        yield* settled;
        assert.equal(held().at(-1)?.failure, undefined, "the failure is let go once it reads");
        assert.ok(
          asked.includes(`messages-now:${AGENT_ID}:1:0`),
          "the page past the newest is read once the live read stands",
        );
      }).pipe(Effect.provideService(ServiceReach, reach));
    }),
);

it.effect(
  "a live read the service does not answer leaves the newest page laid, is asked again a bounded number of times, then lays that the transcript could not be read beside it; Try again reads on from what is held",
  () =>
    Effect.gen(function* () {
      const { acts, asked, held, sealTranscript } = yield* subject();
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.deepEqual(ids(held()[0]), ["m-1"]);
      assert.equal(held()[0]?.cursor, "1:0");

      yield* TestClock.adjust("1 minute");
      yield* settled;
      const seals = asked.filter((ask) => ask === `transcript-live:${AGENT_ID}`).length;
      assert.ok(seals > 1 && seals < 60, `read ${seals} times`);
      assert.deepEqual(held().at(-1)?.failure, {
        failure: AGENT_CALL_FAILURE.UNANSWERED,
        cause: { _tag: FAILURE_FACT.SEAL_UNANSWERED, code: AGENT_CALL_FAILURE.UNANSWERED },
      });
      assert.deepEqual(ids(held().at(-1)), ["m-1"], "the messages held stand");
      yield* TestClock.adjust("1 minute");
      yield* settled;
      assert.equal(asked.filter((ask) => ask === `transcript-live:${AGENT_ID}`).length, seals);

      sealTranscript(LIVE_ANSWERED);
      yield* acts.AGENTS_TRANSCRIPT.retry(FOLLOWED);
      yield* settled;
      assert.equal(asked.filter((ask) => ask === `transcript-live:${AGENT_ID}`).length, seals + 1);
      assert.equal(held().at(-1)?.failure, undefined, "reading again lets the failure go");
      // Note that the newest page laid before stands, so reading again opens on it rather than reading it anew.
      assert.equal(asked.filter((ask) => ask === `messages-newest:${AGENT_ID}:cut`).length, 1);
    }),
);

it.effect(
  "a live read refused as not found ends the follow at once, though the newest page beside it keeps getting no answer",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, pageNewest } = yield* subject();
      sealTranscript({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      pageNewest(OFFLINE);
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      yield* TestClock.adjust("2 minutes");
      yield* settled;

      assert.equal(held().at(-1)?.failure?.failure, AGENT_CALL_FAILURE.NOT_FOUND);
    }),
);

it.effect(
  "a poll refused as signed out while the account it was read for still stands is asked again, and the transcript reads on once the service answers",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, live } = yield* subject();
      sealTranscript(LIVE_ANSWERED);
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 1);
      yield* nextPoll;

      // The hourly access token lapsed and its renewal did not land, so the service refuses the poll's session.
      live.transcript.refuse(LIVE_SIGNED_OUT);
      yield* TestClock.adjust("10 seconds");
      yield* settled;
      live.transcript.refuse(undefined);
      yield* TestClock.adjust("10 seconds");
      yield* settled;

      assert.equal(held().at(-1)?.failure, undefined, "the transcript is never laid unread");
      assert.deepEqual(ids(held().at(-1)), ["m-1"]);
    }),
);

it.effect(
  "a newest page the service keeps not answering is asked for a bounded number of times, then the follow ends on the failure laid",
  () =>
    Effect.gen(function* () {
      const { acts, asked, held, sealTranscript, pageNewest } = yield* subject();
      sealTranscript(LIVE_ANSWERED);
      pageNewest({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      yield* TestClock.adjust("1 minute");
      yield* settled;
      const newest = () => asked.filter((ask) => ask === `messages-newest:${AGENT_ID}:cut`).length;
      const read = newest();
      assert.ok(read > 1 && read < 60, `read the newest page ${read} times`);
      assert.deepEqual(held().at(-1), {
        messages: [],
        pages: 0,
        failure: { failure: AGENT_CALL_FAILURE.UNANSWERED },
      });
      yield* TestClock.adjust("1 minute");
      yield* settled;
      assert.equal(newest(), read);
      assert.ok(!asked.some((ask) => ask.startsWith("messages-now")));
    }),
);

it.effect(
  "a page read at another rewind than the one held has the follow read the newest page afresh and lay it in place of what was held, though it meets it, so the messages the rewind dropped go",
  () =>
    Effect.gen(function* () {
      const {
        acts,
        asked,
        held,
        sealTranscript,
        pageNow: script,
        pageNewest,
        live,
      } = yield* subject();

      sealTranscript(LIVE_ANSWERED);
      pageNewest({
        ...newestPage("2:0", "Writing the expiry."),
        messages: [said(1, "Reading the invites."), said(2, "Writing the expiry.")],
      });
      script(pageNow("2:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 2);
      yield* settled;
      assert.deepEqual(ids(held().at(-1)), ["m-1", "m-2"]);

      // The agent is taken back to before its second line: every page says so from now on.
      const rewound = {
        ...newestPage("3:1", "Reading the invites."),
        messages: [said(1, "Reading the invites.")],
        rewound: 1,
      };

      pageNewest(rewound);
      script({ ...pageNow("3:1", { holds: true }), rewound: 1 });
      transcriptRows(live, 3, 2);
      yield* nextPoll;

      assert.deepEqual(ids(held().at(-1)), ["m-1"]);
      assert.equal(held().at(-1)?.word?.rewound, 1);
      assert.equal(asked.filter((ask) => ask.startsWith("messages-newest")).length, 2);
    }),
);

it.effect(
  "an older page read below the place the window names is laid before the messages held and answers that it landed; one asked below a place they no longer begin at, as once a newer page took their place, is dropped, and a worker's is read under its call",
  () =>
    Effect.gen(function* () {
      const { acts, asked, held, sealTranscript, pageNewest, pageNow: script } = yield* subject();

      sealTranscript(LIVE_ANSWERED);
      pageNewest(newestPage("1:0", "Reading the invites.", "40"));
      // Nothing was written past the newest page.
      script(pageNow("1:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(held().at(-1)?.before, "40");

      assert.deepEqual(yield* acts.AGENTS_TRANSCRIPT_OLDER({ ...FOLLOWED, before: "40" }), {
        landed: true,
      });
      assert.deepEqual(ids(held().at(-1)), ["m-1", "m-1:0"]);
      assert.equal(held().at(-1)?.before, "3");

      // The messages held begin below "40" now, so a page read for it would leave a gap or repeat itself.
      const laid = held().length;
      assert.deepEqual(yield* acts.AGENTS_TRANSCRIPT_OLDER({ ...FOLLOWED, before: "40" }), {
        landed: false,
      });
      assert.equal(held().length, laid);

      assert.deepEqual(
        yield* acts.AGENTS_TRANSCRIPT_OLDER({
          ...FOLLOWED,
          callId: "call-7",
          before: "40",
        }),
        { landed: false },
      );
      assert.deepEqual(
        asked.filter((ask) => ask.includes("-before:")),
        [
          `messages-before:${AGENT_ID}:40:cut`,
          `messages-before:${AGENT_ID}:40:cut`,
          `worker-before:${AGENT_ID}:call-7:40:cut`,
        ],
      );
    }),
);

it.effect(
  "a held transcript the account does not reach is laid not found once; behind a closed gate nothing is read; and a sign-out lets every held transcript go",
  () =>
    Effect.gen(function* () {
      const worker = { ...FOLLOWED, callId: "call-7" };
      const refused = yield* subject();
      refused.sealTranscript({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* refused.acts.AGENTS_TRANSCRIPT.hold(worker);
      yield* settled;
      yield* TestClock.adjust("5 seconds");
      yield* settled;
      assert.deepEqual(refused.held(worker), [
        { messages: [], pages: 0, failure: { failure: AGENT_CALL_FAILURE.NOT_FOUND } },
      ]);

      const signedOut = yield* subject({ signedIn: false });
      yield* signedOut.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.deepEqual(signedOut.held(), []);
      assert.deepEqual(signedOut.asked, []);

      const followed = yield* subject();
      followed.sealTranscript(LIVE_ANSWERED);
      followed.pageNow(pageNow("1:0", { holds: true }));
      yield* followed.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(followed.live.transcript.held(), 1, "its poll is held while nothing moves");
      yield* followed.reset;
      yield* settled;
      assert.equal(followed.live.transcript.held(), 0, "a sign-out lets its poll go");
      assert.equal(followed.held().at(-1), undefined, "and what was held of it");
    }),
);

/** A held transcript opened on its newest page and caught up past it, then let go, as a window that showed it last left it. */
function followedOnce(
  harness: Effect.Success<ReturnType<typeof subject>>,
  transcript: { readonly kind: "agent"; readonly agentId: string } = FOLLOWED,
) {
  return Effect.gen(function* () {
    harness.sealTranscript(LIVE_ANSWERED);
    harness.pageNewest(newestPage("1:0", "Reading the invites.", "40"));
    harness.pageNow(pageNow("2:0", { holds: false, text: "Writing the expiry." }));
    const letGo = yield* holding(harness.acts.AGENTS_TRANSCRIPT.hold(transcript));
    yield* settled;
    transcriptRows(harness.live, 2);
    yield* settled;
    yield* letGo;
  });
}

it.effect(
  "a transcript held again stands as the host held it before the service is asked anything, then is read on from its cursor at once, so a message written while away arrives, and again from there once the live read stands",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      yield* followedOnce(harness);
      const { asked, transcripts, live } = harness;
      assert.deepEqual(ids(harness.held().at(-1)), ["m-1:0", "m-2:0"], "let go, it stays held");
      assert.equal(harness.held().at(-1)?.word?.caughtUp, false, "but no longer caught up");

      // Written while no window held it.
      const away = pageNow("3:0", { holds: false, text: "Written while away." });
      harness.pageNow(away);
      yield* TestClock.adjust("5 seconds");
      transcriptRows(live, 3);
      yield* settled;
      assert.deepEqual(ids(harness.held().at(-1)), ["m-1:0", "m-2:0"], "nor moves while let go");

      const laidBefore = transcripts().length;
      const askedBefore = asked.length;
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      const laid = transcripts().slice(laidBefore);
      // Note that what was held stands on the slice as it was let go, so nothing is laid before the read on from its cursor.
      assert.ok(
        laid.every((each) => each.asked > askedBefore),
        "what was held stands before any read",
      );
      assert.deepEqual(ids(laid.at(-1)?.rows), ["m-1:0", "m-2:0", "m-3:0"]);
      assert.deepEqual(asked.slice(askedBefore), [
        `messages-now:${AGENT_ID}:2:0`,
        `messages-now:${AGENT_ID}:3:0`,
      ]);
    }),
);

it.effect(
  "a held message rewritten while away arrives on the read past the held cursor, laid in place",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      yield* followedOnce(harness);
      const { held, live } = harness;

      // The service answers a message older than the cursor again once its revision passed it.
      const rewrite = {
        ...pageNow("2:1", { holds: false }),
        messages: [
          {
            id: "m-1:0",
            role: "assistant" as const,
            parts: [{ type: "text" as const, text: "Read them all." }],
          },
        ],
      };

      harness.pageNow(rewrite);
      transcriptRows(live, 2);
      yield* settled;

      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(held().at(-1)?.cursor, "2:1");
      assert.deepEqual(held().at(-1)?.messages, [
        rewrite.messages[0],
        { id: "m-2:0", role: "assistant", parts: [{ type: "text", text: "Writing the expiry." }] },
      ]);
    }),
);

it.effect(
  "a held cursor the service refuses is let go for the newest page, as a follow holding nothing opens, laid after the messages held with those between as a gap, and the refusal is never laid",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      yield* followedOnce(harness);
      const { asked, held } = harness;
      const fresh = newestPage("5:0", "Read afresh.", "41");
      harness.pageNewest(fresh);
      harness.pageNow({ failure: AGENT_CALL_FAILURE.UNANSWERED }, pageNow("6:0", { holds: false }));

      const laidBefore = held().length;
      const askedBefore = asked.length;
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      const laid = held().slice(laidBefore);
      assert.ok(
        laid.every((rows) => rows?.failure === undefined),
        "the refusal is never laid",
      );
      assert.deepEqual(
        ids(laid.at(-1)),
        ["m-1:0", "m-2:0", "m-5:0"],
        "the messages held stay where they stood, the newest page after them",
      );
      assert.deepEqual(laid.at(-1)?.gaps, [{ before: "41", below: "m-2:0" }]);
      assert.deepEqual(asked.slice(askedBefore), [
        `messages-now:${AGENT_ID}:2:0`,
        `messages-newest:${AGENT_ID}:cut`,
        `messages-now:${AGENT_ID}:5:0`,
        `messages-now:${AGENT_ID}:6:0`,
      ]);
    }),
);

it.effect(
  "a transcript held again while the service answers no read at all stays followed, and reads on the moment the service is back",
  () =>
    Effect.gen(function* () {
      const answeredAt = (yield* ForegroundClock).now();
      const reach = yield* SubscriptionRef.make({ reachable: false, answeredAt });
      yield* Effect.gen(function* () {
        const harness = yield* subject();
        yield* followedOnce(harness);
        const { held } = harness;
        harness.pageNow({ failure: AGENT_CALL_FAILURE.UNANSWERED });
        harness.pageNewest({ failure: AGENT_CALL_FAILURE.UNANSWERED });
        yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
        yield* settled;
        yield* TestClock.adjust("40 seconds");
        yield* settled;

        const back = pageNow("3:0", { holds: false, text: "Back again." });
        harness.pageNow(back);
        harness.pageNewest(newestPage("3:0", "Back again.", "40"));
        yield* SubscriptionRef.set(reach, { reachable: true, answeredAt });
        yield* settled;
        assert.equal(held().at(-1)?.failure, undefined);
        assert.ok(JSON.stringify(held().at(-1)?.messages).includes("Back again."));
      }).pipe(Effect.provideService(ServiceReach, reach));
    }),
);

it.effect(
  "a sign-out lets go of every transcript held, and an archive of the agent's let go lately, so the next hold reads the newest page; one a window holds stays drawn",
  () =>
    Effect.gen(function* () {
      const newestReads = (asked: readonly string[]) =>
        asked.filter((ask) => ask === `messages-newest:${AGENT_ID}:cut`).length;

      const signedOut = yield* subject();
      yield* followedOnce(signedOut);
      yield* signedOut.reset;
      assert.equal(signedOut.held().at(-1), undefined);
      yield* signedOut.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(newestReads(signedOut.asked), 2);

      const archived = yield* subject();
      yield* followedOnce(archived);
      yield* archived.acts.AGENTS_ARCHIVE({ agentId: AGENT_ID, archived: true });
      assert.equal(archived.held().at(-1), undefined);
      yield* archived.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(newestReads(archived.asked), 2);

      const shown = yield* subject();
      yield* followedOnce(shown);
      yield* shown.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      yield* shown.acts.AGENTS_ARCHIVE({ agentId: AGENT_ID, archived: true });
      assert.deepEqual(ids(shown.held().at(-1)), ["m-1:0", "m-2:0"]);
    }),
);

it.effect(
  "an agent's picture read once is answered again without asking the service, until a switch of account, a sign-out, or the agent archived or deleted lets it go",
  () =>
    Effect.gen(function* () {
      const picture = { agentId: AGENT_ID, pictureId: PICTURE_ID };

      const pictureReads = (asked: readonly string[]) =>
        asked.filter((ask) => ask === `picture:${AGENT_ID}:${PICTURE_ID}:`).length;

      const kept = yield* subject();
      const first = yield* kept.acts.AGENTS_PICTURE(picture);
      const again = yield* kept.acts.AGENTS_PICTURE(picture);
      assert.deepEqual(again, first);
      assert.equal(pictureReads(kept.asked), 1);

      let account = "user-dana";
      const switched = yield* subject({ accountId: () => account });
      yield* switched.acts.AGENTS_PICTURE(picture);
      account = "user-eli";
      yield* switched.acts.AGENTS_PICTURE(picture);
      assert.equal(pictureReads(switched.asked), 2);

      type Harness = Effect.Success<ReturnType<typeof subject>>;

      const lettingGo = [
        (harness: Harness) => harness.reset,
        (harness: Harness) => harness.acts.AGENTS_ARCHIVE({ agentId: AGENT_ID, archived: true }),
        (harness: Harness) => harness.acts.AGENTS_DELETE({ agentId: AGENT_ID }),
      ];

      for (const letGo of lettingGo) {
        const harness = yield* subject();
        yield* harness.acts.AGENTS_PICTURE(picture);
        yield* letGo(harness);
        yield* harness.acts.AGENTS_PICTURE(picture);
        assert.equal(pictureReads(harness.asked), 2);
      }
    }),
);

it.effect(
  "a transcript let go past the bound is closed, the least recently let go first, and one a window holds never is",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      // One a window holds throughout, its tab shown.
      const shown = { kind: TRANSCRIPT_KIND.AGENT, agentId: "agent-shown" };
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(shown);
      yield* settled;

      const transcripts = Array.from({ length: HELD_TRANSCRIPTS + 1 }, (_, index) => ({
        kind: TRANSCRIPT_KIND.AGENT,
        agentId: `agent-${index}`,
      }));

      for (const transcript of transcripts) yield* followedOnce(harness, transcript);

      const newestReads = (agentId: string) =>
        harness.asked.filter((ask) => ask === `messages-newest:${agentId}:cut`).length;

      const first = transcripts[0] ?? FOLLOWED;
      const last = transcripts.at(-1) ?? FOLLOWED;
      assert.equal(harness.held(first).at(-1), undefined, "the least recently let go is closed");
      assert.notEqual(harness.held(last).at(-1), undefined);
      assert.notEqual(harness.held(shown).at(-1), undefined, "one a window holds stays drawn");

      yield* harness.acts.AGENTS_TRANSCRIPT.hold(last);
      yield* settled;
      assert.equal(newestReads(last.agentId), 1);
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(first);
      yield* settled;
      assert.equal(newestReads(first.agentId), 2);
    }),
);

/** That item as a reader who has read it reads it live. */
const LIVE_ITEM: InboxItem = { ...ITEM, unread: false };

/** That item as its row delivers it, what it leaves out held as null. */
const ITEM_ROW = {
  ...LIVE_ITEM,
  startedBy: "user-dana",
  startedByName: null,
  answeredBy: null,
  answeredByName: null,
  closedReason: null,
  closedBy: null,
  closedByName: null,
  openAskMessageId: null,
  settledAt: null,
};

const PLAN_SCOPE = { kind: "task", id: TASK_ID } as const;

/** Steps taken until the host has told `times` inboxes, since a row's digest is the platform's own promise. */
const toldTimes = (told: () => readonly unknown[], times: number) =>
  Effect.repeat(Effect.yieldNow, { until: () => told().length >= times, times: 10_000 });

/** One scope's read as the host last told the held inboxes, as a wire value; none where it holds none of the scope. */
function heldOf(
  told: () => readonly WireValue[],
  scope: { readonly kind: string; readonly id: string },
): WireValue | undefined {
  const last = told().at(-1);
  const ofKind = isRecord(last) ? last[scope.kind] : undefined;

  return isRecord(ofKind) ? ofKind[scope.id] : undefined;
}

it.effect(
  "a held plan's inbox is told on the held inboxes from its live read once its rows land, again each time they move and never when an answer moved nothing; let go, it stays told among the holders let go lately",
  () =>
    Effect.gen(function* () {
      const { acts, asked, sealScope, live, told } = yield* subject();
      sealScope(LIVE_ANSWERED);
      const letGo = yield* holding(acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE));
      yield* settled;
      assert.deepEqual(told(), []);

      live.scope.set({ messages: [], files: [], items: [ITEM_ROW] });
      yield* toldTimes(told, 1);
      live.scope.set({ items: [ITEM_ROW] });
      yield* nextPoll;

      const closed = {
        ...ITEM_ROW,
        revision: 3,
        status: INBOX_STATUS.CLOSED,
        closedReason: "Done",
      };

      live.scope.set({ items: [closed] });
      yield* nextPoll;
      yield* toldTimes(told, 2);
      assert.deepEqual(
        told().map((held) => heldOf(() => [held], PLAN_SCOPE)),
        [
          { rows: [LIVE_ITEM] },
          {
            rows: [
              { ...LIVE_ITEM, revision: 3, status: INBOX_STATUS.CLOSED, closedReason: "Done" },
            ],
          },
        ],
      );
      assert.deepEqual(asked, [`description-inbox-live:${TASK_ID}`]);

      // Let go, the plan stays held among those let go lately, so a change still tells it.
      yield* letGo;
      yield* settled;
      live.scope.set({ items: [ITEM_ROW] });
      yield* nextPoll;
      yield* toldTimes(told, 3);
      assert.deepEqual(heldOf(told, PLAN_SCOPE), { rows: [LIVE_ITEM] });
    }),
);

it.effect(
  "a holder let go and held again draws from where its read stands, nothing read from cold, until later holders let go push it out, when it is read anew",
  () =>
    Effect.gen(function* () {
      const { acts, asked, sealScope, live, told } = yield* subject();
      sealScope(LIVE_ANSWERED);
      const letGo = yield* holding(acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE));
      yield* settled;
      live.scope.set({ messages: [], files: [], items: [ITEM_ROW] });
      yield* toldTimes(told, 1);
      yield* letGo;
      yield* settled;

      const letGoAgain = yield* holding(acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE));
      yield* settled;
      assert.deepEqual(asked, [`description-inbox-live:${TASK_ID}`], "nothing is read from cold");
      assert.deepEqual(heldOf(told, PLAN_SCOPE), { rows: [LIVE_ITEM] });
      yield* letGoAgain;
      yield* settled;

      // Eight other holders held and let go push the plan out, and its read is let go with its rows.
      const others = Array.from({ length: 8 }, (_, at) => ({
        kind: INBOX_SCOPE_KIND.TASK,
        id: `0000000${at}-1111-4a6b-9c33-0d1e2f3a4b5c`,
      }));

      for (const scope of others) {
        const letGoOther = yield* holding(acts.AGENTS_INBOX_FOLLOW.hold(scope));
        yield* settled;
        yield* letGoOther;
        yield* settled;
      }

      assert.equal(heldOf(told, PLAN_SCOPE), undefined, "the plan is told no more");
      assert.equal(
        asked.filter((read) => read === `description-inbox-live:${TASK_ID}`).length,
        1,
        "letting it go reads nothing",
      );

      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      assert.equal(
        asked.filter((read) => read === `description-inbox-live:${TASK_ID}`).length,
        2,
        "held again past the bound, it is read anew",
      );
    }),
);

it.effect(
  "a message landing after its item's row is told as soon as it lands, its item's thread whole",
  () =>
    Effect.gen(function* () {
      const { acts, sealScope, live, told } = yield* subject();
      sealScope(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      live.scope.set({ messages: [], files: [], items: [ITEM_ROW] });
      yield* toldTimes(told, 1);

      const message = {
        id: "6f1d2a10-7b0f-4e3b-9a55-5e3b2c1d4c7a",
        itemId: ITEM.id,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        userId: null,
        name: null,
        text: "Also the staging branch?",
        ask: null,
        answers: null,
        createdAt: ITEM.updatedAt,
      };

      live.scope.set({ messages: [message] });
      yield* nextPoll;
      yield* toldTimes(told, 2);
      assert.equal(told().length, 2);
      assert.ok(JSON.stringify(heldOf(told, PLAN_SCOPE)).includes("Also the staging branch?"));
    }),
);

it.effect(
  "a plan's inbox the account does not reach is told failed, as is one the service answers nothing for, Try again reads it anew telling nothing meanwhile, and behind a closed gate a hold reads nothing until the gate opens",
  () =>
    Effect.gen(function* () {
      const refused = yield* subject();
      refused.sealScope({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* refused.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      assert.deepEqual(heldOf(refused.told, PLAN_SCOPE), { failed: true });

      const unsealed = yield* subject();
      yield* unsealed.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      assert.deepEqual(heldOf(unsealed.told, PLAN_SCOPE), { failed: true });
      assert.deepEqual(unsealed.asked, [`description-inbox-live:${TASK_ID}`]);
      unsealed.sealScope(LIVE_ANSWERED);
      yield* unsealed.acts.AGENTS_INBOX_FOLLOW.retry(PLAN_SCOPE);
      yield* settled;
      assert.deepEqual(heldOf(unsealed.told, PLAN_SCOPE), {});
      assert.deepEqual(unsealed.asked, [
        `description-inbox-live:${TASK_ID}`,
        `description-inbox-live:${TASK_ID}`,
      ]);

      const signedOut = yield* subject({ signedIn: false });
      yield* signedOut.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      assert.deepEqual(signedOut.told(), []);
      assert.deepEqual(signedOut.asked, []);
    }),
);

it.effect(
  "an agent's origin is read once however many holds stand on it, held again after a let go reads nothing, and a sign-out tells none held",
  () =>
    Effect.gen(function* () {
      const { acts, asked, live, origins, reset } = yield* subject();
      const agent = { agentId: AGENT_ID };
      const first = yield* Scope.make();
      const second = yield* Scope.make();
      live.origin.set({
        origin: [
          {
            origin: { firing: { kind: "webhook", bytes: 11 }, prompt: "Triage it.", body: "{}" },
            runnerName: null,
          },
        ],
      });
      yield* acts.AGENTS_ORIGIN_FOLLOW.hold(agent).pipe(Scope.provide(first));
      yield* acts.AGENTS_ORIGIN_FOLLOW.hold(agent).pipe(Scope.provide(second));
      yield* settled;
      assert.deepEqual(origins().at(-1), {
        [AGENT_ID]: { rows: { prompt: "Triage it.", body: "{}" } },
      });

      yield* Scope.close(first, Exit.void);
      yield* Scope.close(second, Exit.void);
      yield* settled;
      yield* acts.AGENTS_ORIGIN_FOLLOW.hold(agent);
      yield* settled;
      assert.deepEqual(asked, [`agent-origin-live:${AGENT_ID}`]);

      yield* reset;
      yield* settled;
      assert.deepEqual(origins().at(-1), {});
    }),
);

/** A Manager's chat's message as its row is delivered, by its `seq`: the Manager's words, written under a key of its own and sent at the instant its `seq` names. */
function chatRow(seq: number) {
  return {
    id: `m${seq}`,
    seq,
    clientKey: `key-${seq}`,
    authorKind: "agent",
    authorUserId: null,
    authorName: "Manager",
    text: `Message ${seq}.`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq,
    editedAt: null,
  };
}

/** One Manager thread the reader wrote the root of, with one reply, unread, as the threads read's rows deliver it. */
function oneManagerThread() {
  const root = { ...chatRow(1), authorKind: "person", authorUserId: "user-dana" };
  const reply = { ...chatRow(2), threadRoot: root.id };

  const thread = {
    agentId: AGENT_ID,
    rootId: root.id,
    rootSeq: 1,
    latestSeq: 2,
    replyCount: 1,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: 2,
    unread: true,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
  };

  return {
    root,
    reply,
    rows: {
      threads: [thread],
      messages: [root, reply].map((message) => ({ ...message, agentId: AGENT_ID })),
    },
  };
}

it.effect(
  "draws a thread's look and reminder on its row of the account's Manager threads as each is sent, before the read carries it",
  () =>
    Effect.gen(function* () {
      const { acts, asked, live, managerThreads } = yield* subject();
      const { root, reply, rows } = oneManagerThread();
      const drawn = () => managerThreads().at(-1)?.["user-dana"]?.rows?.threads[0];

      live.managerThreads.set(rows);
      yield* acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      assert.equal(drawn()?.unread, true);

      yield* acts.AGENTS_MARK_READ({
        agentId: AGENT_ID,
        readMark: READ_MARK.READ,
        thread: root.id,
      });
      yield* acts.AGENTS_REMIND_THREAD({
        agentId: AGENT_ID,
        thread: root.id,
        until: NOW + 60_000,
        messageId: reply.id,
      });

      assert.deepEqual(
        [
          drawn()?.unread,
          drawn()?.readThrough,
          drawn()?.remindAt,
          drawn()?.remindThrough,
          drawn()?.remindMessageId,
        ],
        [false, NOW, NOW + 60_000, 2, reply.id],
      );
      assert.ok(asked.includes(`remindThread:${AGENT_ID}:${root.id}:${NOW + 60_000}:${reply.id}`));
    }),
);

it.effect(
  "the account's Manager threads, refused as signed out while the account still stands, are read again after a rest and drawn once the service answers, with nothing pressed",
  () =>
    Effect.gen(function* () {
      const { acts, live, managerThreads } = yield* subject();
      const held = () => managerThreads().at(-1)?.["user-dana"];

      // A launch's read whose token was not renewed in time, as the app coming back to the foreground may ask it.
      live.managerThreads.refuse(LIVE_SIGNED_OUT);
      yield* acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      assert.equal(held()?.failed, true);

      live.managerThreads.refuse(undefined);
      live.managerThreads.set({ threads: [], messages: [] });
      yield* TestClock.adjust(FOLLOW_RESEAL.FIRST);
      yield* settled;

      assert.deepEqual(held()?.rows?.threads, []);
    }),
);

/** The `seq`s from `newest` down to `oldest`, newest first. */
function seqs(newest: number, oldest: number): readonly number[] {
  return Array.from({ length: newest - oldest + 1 }, (_, at) => newest - at);
}

/** The rows a page of a chat's statement delivers: from `newest` down to `oldest`, newest first. */
/**
 * Asserts that the messages a window drew, by `seq`, newest first, stand in
 * `after` as they stood: every one, in order, with only newer messages laid
 * before them and none laid past them, so no row the window drew moves. A
 * message the service itself moved, as a lost line handed again is moved to
 * the end (`moved`, read from the service's move, never from what the host
 * laid), may stand anywhere, but stands once.
 */
function assertHeldStill(
  drawn: readonly number[] | undefined,
  after: readonly number[] | undefined,
  moved: readonly number[] = [],
) {
  assert.ok(drawn !== undefined && after !== undefined, "both were drawn");
  const still = (seqs: readonly number[]) => seqs.filter((seq) => !moved.includes(seq));
  const stood = still(drawn);
  const stands = still(after);
  const newer = stands.slice(0, stands.length - stood.length);

  assert.deepEqual(
    stands.slice(stands.length - stood.length),
    stood,
    "the drawn messages stand as they stood",
  );
  assert.ok(
    newer.every((seq) => seq > (stood[0] ?? Number.NEGATIVE_INFINITY)),
    "only newer messages are laid before them",
  );

  for (const seq of moved) {
    assert.equal(
      after.filter((each) => each === seq).length,
      1,
      "a message the service moved stands once",
    );
  }
}

function chatRows(newest: number, oldest: number) {
  return seqs(newest, oldest).map(chatRow);
}

it.effect(
  "a Manager's chat lays an older page past its newest and keeps it as a message lands, lays none asked before a place it no longer ends at, and lays a newest page standing past every message held over them with the messages between as a gap, filled a page at a time as it is read",
  () =>
    Effect.gen(function* () {
      const { acts, asked, live, managerChats } = yield* subject();

      // The page's `seq`s, newest first, and where the next older page is read before, as the chat held stands.
      const held = () => {
        const chat = managerChats().at(-1)?.[AGENT_ID]?.rows;

        return chat === undefined
          ? undefined
          : {
              seqs: chat.messages.map((message) => message.seq),
              before: chat.before,
              ...(chat.gaps === undefined ? undefined : { gaps: chat.gaps }),
            };
      };

      // Note that the statement reads one row past a page of 50, which says an older page stands.
      live.managerChat.set({ messages: chatRows(200, 150) });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      assert.deepEqual(held(), { seqs: seqs(200, 151), before: 151 });

      live.managerChatOlder.set({ messages: chatRows(150, 121) });
      assert.deepEqual(yield* acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 151 }), {
        landed: true,
      });
      assert.deepEqual(held(), { seqs: seqs(200, 121), before: undefined });

      // A message lands: the newest page moves up one, and the older pages read stay past it.
      live.managerChat.set({ messages: chatRows(201, 151) });
      yield* nextPoll;
      assert.deepEqual(held(), { seqs: seqs(201, 121), before: undefined });

      // The chat held ends at its start now, so a page read before 151 would repeat what it holds.
      assert.deepEqual(yield* acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 151 }), {
        landed: false,
      });
      assert.deepEqual(held(), { seqs: seqs(201, 121), before: undefined });

      // A page standing past every message held is laid over them, every message held staying where it stood, and those between are a gap.
      live.managerChat.set({ messages: chatRows(400, 350) });
      yield* nextPoll;
      assert.deepEqual(held(), {
        seqs: [...seqs(400, 351), ...seqs(201, 121)],
        before: undefined,
        gaps: [{ above: 351, below: 201 }],
      });

      // The gap is read a page at a time below its top, each laid inside it, until a page reaches the messages under it.
      live.managerChatOlder.set({ messages: chatRows(350, 300) });
      assert.deepEqual(yield* acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 351 }), {
        landed: true,
      });
      assert.deepEqual(held(), {
        seqs: [...seqs(400, 301), ...seqs(201, 121)],
        before: undefined,
        gaps: [{ above: 301, below: 201 }],
      });

      live.managerChatOlder.set({ messages: chatRows(300, 250) });
      assert.deepEqual(yield* acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 301 }), {
        landed: true,
      });
      assert.deepEqual(held()?.gaps, [{ above: 251, below: 201 }]);

      live.managerChatOlder.set({ messages: chatRows(250, 200) });
      assert.deepEqual(yield* acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 251 }), {
        landed: true,
      });
      assert.deepEqual(held(), { seqs: seqs(400, 121), before: undefined });
      assert.deepEqual(
        asked.filter((ask) => ask.startsWith("manager-chat")),
        [
          `manager-chat-live:${AGENT_ID}`,
          `manager-chat-older:${AGENT_ID}:151`,
          `manager-chat-older:${AGENT_ID}:151`,
          `manager-chat-older:${AGENT_ID}:351`,
          `manager-chat-older:${AGENT_ID}:301`,
          `manager-chat-older:${AGENT_ID}:251`,
        ],
      );
    }),
);

it.effect(
  "a Manager's chat whose first read got no answer is told failed with what failed beneath it, so the window reports the network's failure rather than the app's",
  () =>
    Effect.gen(function* () {
      const { acts, live, managerChats } = yield* subject();
      const cause = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK };

      live.managerChat.refuse({ failure: AGENT_CALL_FAILURE.UNANSWERED, cause });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      assert.deepEqual(managerChats().at(-1)?.[AGENT_ID], { failed: true, cause });
    }),
);

it.effect(
  "a message sent to a Manager's chat stands drawn on it from its send until a row written under its key lands, the row landing before the send answers included, and one refused stands marked until it is let go",
  () =>
    Effect.gen(function* () {
      const { acts, live, managerChats, answerChat } = yield* subject();
      const sendingOf = (told: AppManagerChats | undefined) => told?.[AGENT_ID]?.rows?.sending;
      const sent = { clientKey: "send-1", text: "Ship it.", sentAt: NOW, sentBy: "user-dana" };

      live.managerChat.set({ messages: chatRows(3, 1) });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      const answered = yield* Deferred.make<void>();
      answerChat({ agent: AGENT, messageId: "a1b2c3d4" }, Deferred.await(answered));

      const sending = yield* Effect.forkChild(
        acts.AGENTS_CHAT_SEND({ agentId: AGENT_ID, text: "Ship it.", clientKey: "send-1" }),
      );

      yield* settled;
      assert.deepEqual(sendingOf(managerChats().at(-1)), [sent]);

      // The chat's read brings the message's row while its send has not answered.
      const landed = { ...chatRow(4), id: "a1b2c3d4", clientKey: "send-1" };
      live.managerChat.set({ messages: [landed, ...chatRows(3, 1)] });
      yield* nextPoll;
      assert.deepEqual(managerChats().at(-1)?.[AGENT_ID]?.rows, {
        messages: [landed, ...chatRows(3, 1)],
        asks: [],
      });

      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(sending);
      assert.equal(sendingOf(managerChats().at(-1)), undefined);

      const refused = { failure: AGENT_CALL_FAILURE.UNANSWERED };
      answerChat(refused);
      yield* acts.AGENTS_CHAT_SEND({ agentId: AGENT_ID, text: "Again.", clientKey: "send-2" });
      assert.deepEqual(sendingOf(managerChats().at(-1)), [
        { clientKey: "send-2", text: "Again.", sentAt: NOW, sentBy: "user-dana", refused },
      ]);

      yield* acts.AGENTS_CHAT_UNSEND({ agentId: AGENT_ID, clientKey: "send-2" });
      assert.equal(sendingOf(managerChats().at(-1)), undefined);
    }),
);

it.effect(
  "a message to a Manager's chat the service did not answer stands on its way until it is sent again under its key, and stands Not sent only once ten minutes pass unanswered",
  () =>
    Effect.gen(function* () {
      const { acts, live, managerChats, answerChat, asked } = yield* subject();
      const sendingOf = () => managerChats().at(-1)?.[AGENT_ID]?.rows?.sending;

      live.managerChat.set({ messages: chatRows(3, 1) });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      answerChat(OFFLINE);

      const going = yield* Effect.forkChild(
        acts.AGENTS_CHAT_SEND({ agentId: AGENT_ID, text: "Ship it.", clientKey: "send-1" }),
      );

      yield* settled;
      assert.deepEqual(sendingOf(), [
        { clientKey: "send-1", text: "Ship it.", sentAt: NOW, sentBy: "user-dana" },
      ]);

      answerChat({ agent: AGENT, messageId: "a1b2c3d4" });
      yield* TestClock.adjust("2 seconds");
      assert.deepEqual(yield* Fiber.join(going), { agent: AGENT, messageId: "a1b2c3d4" });
      assert.deepEqual(
        asked.filter((ask) => ask.startsWith("chatSend:")),
        [`chatSend:${AGENT_ID}:send-1:Ship it.`, `chatSend:${AGENT_ID}:send-1:Ship it.`],
      );

      // Unanswered all the while, it is still on its way at nine minutes, and Not sent past ten.
      answerChat(OFFLINE);

      const lost = yield* Effect.forkChild(
        acts.AGENTS_CHAT_SEND({ agentId: AGENT_ID, text: "Again.", clientKey: "send-2" }),
      );

      for (let step = 0; step < 18; step += 1) yield* TestClock.adjust("30 seconds");
      assert.deepEqual(
        sendingOf()?.map((each) => each.refused),
        [undefined, undefined],
      );

      for (let step = 0; step < 4; step += 1) yield* TestClock.adjust("30 seconds");
      assert.deepEqual(yield* Fiber.join(lost), OFFLINE);
      assert.deepEqual(
        sendingOf()?.flatMap((each) => (each.clientKey === "send-2" ? [each.refused] : [])),
        [OFFLINE],
      );
    }),
);

it.effect(
  "a message to a Manager's chat still on its way as the host quits is drawn Not sent where it went after a relaunch, from the account's local database",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const before = yield* subject();
      const first = yield* signedInLocal(stateRoot, before);
      before.answerChat(OFFLINE);

      yield* Effect.forkChild(
        before.acts.AGENTS_CHAT_SEND({
          agentId: AGENT_ID,
          text: "Ship it.",
          clientKey: "send-1",
          threadRoot: "c0ffee00",
        }),
      );

      yield* settled;
      yield* first.quit;

      const after = yield* subject();
      yield* (yield* signedInLocal(stateRoot, after)).quit;
      after.live.managerChat.set({ messages: chatRows(3, 1) });
      yield* after.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      assert.deepEqual(after.managerChats().at(-1)?.[AGENT_ID]?.rows?.sending, [
        {
          clientKey: "send-1",
          text: "Ship it.",
          sentAt: NOW,
          threadRoot: "c0ffee00",
          sentBy: "user-dana",
          refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
        },
      ]);
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a Manager's chat read before a relaunch is drawn from the account's local database as a window holds it after, marked kept, its first page laid over it with every kept message standing where it stood, and a refusal for good lets go of it on screen and on disk",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.managerChats().at(-1)?.[AGENT_ID];

      const seqsOf = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        opened(harness)?.rows?.messages.map((message) => message.seq);

      const OFFLINE_FACTS = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK };

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.live.managerChat.set({ messages: chatRows(50, 1) });
      yield* Effect.scoped(
        Effect.andThen(before.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID }), settled),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      const window = yield* Scope.make();
      yield* after.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID }).pipe(
        Scope.provide(window),
      );
      yield* settled;
      assert.deepEqual(seqsOf(after)?.slice(0, 2), [50, 49]);
      assert.equal(opened(after)?.kept, true);
      const drawn = seqsOf(after);

      // Note that the statement reads one row past a page of 50, which says an older page stands below `seq` 3; the kept 2 and 1 stay under it, as the window drew them.
      after.live.managerChat.set({ messages: chatRows(52, 2) });
      yield* nextPoll;
      assertHeldStill(drawn, seqsOf(after));
      assert.deepEqual(seqsOf(after), seqs(52, 1));
      assert.equal(opened(after)?.rows?.before, undefined);
      assert.equal(opened(after)?.kept, undefined);

      // Note that a refusal during a poll is read on the next sealing, after the follow's rest.
      after.live.managerChat.refuse({
        failure: AGENT_CALL_FAILURE.NOT_FOUND,
        cause: OFFLINE_FACTS,
      });
      yield* nextPoll;
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      assert.equal(opened(after)?.rows, undefined);
      yield* TestClock.adjust("10 seconds");
      // Note that the window lets the chat go before the quit, as leaving it does, so its let-go keep runs on the open database.
      yield* Scope.close(window, Exit.void);
      yield* settled;
      yield* second.quit;

      const third = yield* localStore(stateRoot);
      const later = yield* subject({ held: third.local.held });
      yield* third.local.open("user-dana", later.refused);
      later.live.managerChat.refuse({
        failure: AGENT_CALL_FAILURE.UNANSWERED,
        cause: OFFLINE_FACTS,
      });
      yield* later.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      assert.equal(opened(later)?.rows, undefined);
      yield* third.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a Manager's chat kept before a relaunch stays drawn as it stood under a newest page that no longer reaches it, the messages between a gap",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.managerChats().at(-1)?.[AGENT_ID];

      const seqsOf = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        opened(harness)?.rows?.messages.map((message) => message.seq);

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.live.managerChat.set({ messages: chatRows(50, 1) });
      yield* Effect.scoped(
        Effect.andThen(before.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID }), settled),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      // The Manager wrote 150 messages since, more than a page past the kept ones.
      after.live.managerChat.set({ messages: chatRows(200, 150) });
      const window = yield* Scope.make();
      yield* after.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID }).pipe(
        Scope.provide(window),
      );
      const drawn = seqs(50, 1);
      yield* settled;
      assertHeldStill(drawn, seqsOf(after));
      assert.deepEqual(seqsOf(after), [...seqs(200, 151), ...seqs(50, 1)]);
      assert.deepEqual(opened(after)?.rows?.gaps, [{ above: 151, below: 50 }]);
      assert.equal(opened(after)?.kept, undefined);
      // Note that the window lets the chat go before the quit, as leaving it does, so its let-go keep runs on the open database.
      yield* Scope.close(window, Exit.void);
      yield* settled;
      yield* second.quit;

      // A chat with a gap keeps its newest unbroken run, read below at the gap's top, so a launch never draws a gap it cannot place.
      const third = yield* localStore(stateRoot);
      const later = yield* subject({ held: third.local.held });
      yield* third.local.open("user-dana", later.refused);
      later.live.managerChat.refuse({
        failure: AGENT_CALL_FAILURE.UNANSWERED,
        cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
      });
      yield* later.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      assert.deepEqual(seqsOf(later), seqs(200, 151));
      assert.equal(opened(later)?.rows?.before, 151);
      yield* third.quit;
    }).pipe(Effect.provide(localPlatform)),
);

// Note that the regression this catches is an agent's own read kept on the phone holding the run that started it, its prompt and its webhook's payload, which no page draws from what was kept.
it.effect(
  "an agent's own read before a relaunch is drawn from the account's local database as a window holds it after, marked kept, without the run that started it",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const { origin: _origin, ...withoutOrigin } = PAGE;

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      yield* Effect.scoped(
        Effect.andThen(before.acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID }), settled),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      yield* after.acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;

      const tellings = after
        .shownAgents()
        .map((told) => (isRecord(told) ? told[AGENT_ID] : undefined));

      assert.deepEqual(
        tellings.find((read) => isRecord(read) && read.kept === true),
        { rows: withoutOrigin, kept: true },
      );
      assert.deepEqual(tellings.at(-1), { rows: PAGE });
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

// Note that the regression this catches is the reader's own model pick on an agent the list doesn't hold standing as the model it replaced until the agent is read again.
it.effect(
  "a model choice the service took stands on an agent's own read a window holds at once, before it is read again",
  () =>
    Effect.gen(function* () {
      const { acts, shownAgents } = yield* subject();
      yield* acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;

      yield* acts.AGENTS_CHOOSE({ agentId: AGENT_ID, model: "openai/gpt-6.1-sol", effort: "low" });
      const told = shownAgents().at(-1);
      const read = isRecord(told) ? told[AGENT_ID] : undefined;
      const rows = isRecord(read) && isRecord(read.rows) ? read.rows : undefined;

      assert.deepEqual(
        [rows?.model, rows?.effort, rows?.workspaceId],
        ["openai/gpt-6.1-sol", "low", PAGE.workspaceId],
      );
    }).pipe(Effect.scoped),
);

// Note that the regression this catches is a read of the agent asked before its delete, landing after it, drawing the deleted agent again in the page still standing, or that page left reading for good once that read is dropped.
it.effect(
  "an agent's own read asked before its delete and answered after it draws nothing of it, and stands refused for good",
  () =>
    Effect.gen(function* () {
      const { acts, shownAgents, holdAgentPage } = yield* subject();
      yield* acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;

      const answered = yield* Deferred.make<void>();
      holdAgentPage(Deferred.await(answered));
      yield* Effect.forkChild(acts.AGENTS_SHOWN_FOLLOW.retry({ agentId: AGENT_ID }));
      yield* settled;
      yield* acts.AGENTS_DELETE({ agentId: AGENT_ID });
      yield* Deferred.succeed(answered, undefined);
      yield* settled;

      const told = shownAgents().at(-1);
      const read = isRecord(told) ? told[AGENT_ID] : undefined;

      assert.equal(isRecord(read) ? read.rows : undefined, undefined);
      // Note that the page still holding it stands refused for good, so it offers Try again rather than reading on with nothing to read.
      assert.equal(isRecord(read) ? read.failed : undefined, true);
    }).pipe(Effect.scoped),
);

// Note that the regression this catches is an agent deleted from this device still named from what the phone kept of its own read, at the next launch, offline.
it.effect(
  "an agent deleted lets go of what the account's local database kept of its own read, so the next launch draws none",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const first = yield* localStore(stateRoot);
      const kept = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", kept.refused);
      yield* Effect.scoped(
        Effect.andThen(kept.acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID }), settled),
      );
      yield* kept.acts.AGENTS_DELETE({ agentId: AGENT_ID });
      yield* settled;
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.answerAgentPage({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* after.acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;

      assert.equal(
        after
          .shownAgents()
          .some(
            (told) =>
              isRecord(told) && isRecord(told[AGENT_ID]) && told[AGENT_ID].rows !== undefined,
          ),
        false,
      );
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

// Note that the regression this catches is a deleted agent, or one out of the account's reach, kept on the phone and named by its page for good.
it.effect(
  "an agent's own read the service no longer finds lets go of what the account's local database kept of it, so the next launch draws none",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const read = (harness: Effect.Success<ReturnType<typeof subject>>) => {
        const told = harness.shownAgents().at(-1);
        const agent = isRecord(told) ? told[AGENT_ID] : undefined;

        return isRecord(agent) ? agent : undefined;
      };

      const first = yield* localStore(stateRoot);
      const kept = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", kept.refused);
      yield* Effect.scoped(
        Effect.andThen(kept.acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID }), settled),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const gone = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", gone.refused);
      gone.answerAgentPage({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* Effect.scoped(
        Effect.andThen(gone.acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID }), settled),
      );
      assert.equal(read(gone)?.failed, true);
      assert.equal(read(gone)?.rows, undefined);
      yield* second.quit;

      const third = yield* localStore(stateRoot);
      const after = yield* subject({ held: third.local.held });
      yield* third.local.open("user-dana", after.refused);
      after.answerAgentPage({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* after.acts.AGENTS_SHOWN_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      assert.equal(
        after
          .shownAgents()
          .some(
            (told) =>
              isRecord(told) && isRecord(told[AGENT_ID]) && told[AGENT_ID].rows !== undefined,
          ),
        false,
      );
      yield* third.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "the account's Manager threads read before a relaunch are drawn from the account's local database as a window holds them after, marked kept, until the service's answer takes their place",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const { root, reply, rows } = oneManagerThread();

      const held = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.managerThreads().at(-1)?.["user-dana"];

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ keptManagerThreads: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.live.managerThreads.set(rows);
      yield* Effect.scoped(
        Effect.andThen(before.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined), settled),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ keptManagerThreads: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      yield* after.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      assert.deepEqual(
        held(after)?.rows?.threads.map((thread) => [thread.rootId, thread.replies[0]?.id]),
        [[root.id, reply.id]],
      );
      assert.equal(held(after)?.kept, true);

      after.live.managerThreads.set({ threads: [], messages: [] });
      yield* nextPoll;
      assert.deepEqual(held(after)?.rows?.threads, []);
      assert.equal(held(after)?.kept, undefined);
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "the account's own default read before a relaunch is drawn from the account's local database once its session opens after, marked kept, until the service's answer takes its place",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const preferencesRow = (agentModel: string) => ({
        agentModel,
        agentEffort: "high",
        agentContextWindow: null,
        chaptersModel: null,
        slackNotifications: null,
      });

      const told = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        // SAFETY: the host tells its own slices whole, as built.
        harness.preferences().map((held) => (held as AppAccountPreferences)["user-dana"]);

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.live.preferences.set({ preferences: [preferencesRow("anthropic/claude-opus-5.5")] });
      yield* before.open;
      yield* settled;
      // A default written but not yet answered is drawn at once, never kept: the device keeps only what the service answered.
      before.holdDefault(Effect.never);
      yield* Effect.forkChild(
        before.acts.AGENTS_DEFAULT_WRITE({ model: "openai/gpt-6.1-luna", effort: "low" }),
      );
      yield* settled;
      // The answer is kept as its stretch ends, since the session holds the read for good.
      yield* TestClock.adjust("10 seconds");
      yield* settled;
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.live.preferences.set({ preferences: [preferencesRow("openai/gpt-6.1-sol")] });
      yield* after.open;
      yield* settled;

      const drawn = told(after).filter((read) => read?.rows !== undefined);
      assert.deepEqual(
        drawn.map((read) => [read?.rows?.agent?.model, read?.kept]),
        [
          ["anthropic/claude-opus-5.5", true],
          ["openai/gpt-6.1-sol", undefined],
        ],
      );
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "the account's Manager threads held all session are kept as they last answered within a stretch, not only as they first answered",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const { root, rows } = oneManagerThread();
      const name = { read: "managerThreads", version: 1, key: "user-dana" };
      const store = yield* localStore(stateRoot);
      const harness = yield* subject({ keptManagerThreads: store.local.held });
      yield* store.local.open("user-dana", harness.refused);
      harness.live.managerThreads.set({ threads: [], messages: [] });
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;

      harness.live.managerThreads.set(rows);
      yield* nextPoll;
      yield* TestClock.adjust(Duration.seconds(10));
      yield* settled;

      const kept = yield* store.local.held?.loaded(name) ?? Effect.succeed(undefined);
      assert.ok(kept?.includes(root.id));
      yield* store.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "the account's Manager threads are kept as the service last answered them, never with a reminder drawn on them before the service takes it",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const { root, reply, rows } = oneManagerThread();
      const name = { read: "managerThreads", version: 1, key: "user-dana" };
      const store = yield* localStore(stateRoot);
      const harness = yield* subject({ keptManagerThreads: store.local.held });
      yield* store.local.open("user-dana", harness.refused);
      harness.live.managerThreads.set(rows);
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;

      yield* harness.acts.AGENTS_REMIND_THREAD({
        agentId: AGENT_ID,
        thread: root.id,
        until: NOW + 60_000,
        messageId: reply.id,
      });
      yield* TestClock.adjust(Duration.seconds(10));
      yield* settled;

      const kept = yield* store.local.held?.loaded(name) ?? Effect.succeed(undefined);
      assert.ok(kept?.includes(root.id));
      assert.ok(kept !== undefined && !kept.includes(String(NOW + 60_000)));
      yield* store.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a suggestion's button read before a relaunch is drawn from the account's local database as a window holds it after, marked kept, stands while the service does not answer, and goes once the service refuses it",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const BUTTON = { agentId: AGENT_ID, buttonId: "b0770000-0000-4000-8000-000000000001" };

      const view: ReplyButtonView = {
        id: BUTTON.buttonId,
        agentId: AGENT_ID,
        label: "Wire up the invite email",
        action: { kind: REPLY_BUTTON_ACTION.START, prompt: "Send the invite email." },
        repository: null,
        sendTo: null,
        pressed: null,
      };

      const drawn = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        // SAFETY: the host tells its own slices whole, as built.
        (harness.replyButtons().at(-1) as AppState[typeof LIVE_READ.REPLY_BUTTONS] | undefined)?.[
          AGENT_ID
        ]?.[BUTTON.buttonId];

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.answerButton(view);
      yield* Effect.scoped(
        Effect.andThen(before.acts.AGENTS_REPLY_BUTTON_FOLLOW.hold(BUTTON), settled),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      yield* after.acts.AGENTS_REPLY_BUTTON_FOLLOW.hold(BUTTON);
      yield* settled;
      assert.equal(drawn(after)?.rows?.label, "Wire up the invite email");
      assert.equal(drawn(after)?.kept, true);
      assert.equal(drawn(after)?.failed, undefined, "a kept button never reads as failed");
      yield* second.quit;

      // The service refuses the button for good: what the device kept of it goes.
      const third = yield* localStore(stateRoot);
      const refused = yield* subject({ held: third.local.held });
      yield* third.local.open("user-dana", refused.refused);
      refused.answerButton({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* Effect.scoped(
        Effect.andThen(refused.acts.AGENTS_REPLY_BUTTON_FOLLOW.hold(BUTTON), settled),
      );
      assert.equal(drawn(refused)?.rows, undefined);
      yield* third.quit;

      const fourth = yield* localStore(stateRoot);
      const later = yield* subject({ held: fourth.local.held });
      yield* fourth.local.open("user-dana", later.refused);
      yield* later.acts.AGENTS_REPLY_BUTTON_FOLLOW.hold(BUTTON);
      yield* settled;
      assert.equal(drawn(later)?.rows, undefined, "nothing kept is drawn after the refusal");
      yield* fourth.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an agent's transcript read before a relaunch is drawn from the account's local database as a window holds it after, marked kept through a read that fails, its first newest page joined on, and deleting the agent lets go of it on disk",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const idsOf = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        opened(harness)?.rows?.messages.map((message) => message.id);

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(newestPage("1:0", "Reading the invites.", "7"));
      before.pageNow(pageNow("1:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest(OFFLINE);
      // The agent's page, which stands open through the delete and closes after it, as deleting an agent from its own page does.
      const page = yield* Scope.make();
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED).pipe(Scope.provide(page));
      yield* settled;
      assert.deepEqual(idsOf(after), ["m-1:0"]);
      assert.equal(opened(after)?.kept, true);

      // Note that the newest page meets the kept window, so only a page that replaces it whole still names where the older page is read below.
      after.pageNewest({
        ...newestPage("2:0", "Sending the invites.", "9"),
        messages: [
          ...newestPage("1:0", "Reading the invites.").messages,
          ...newestPage("2:0", "Sending the invites.").messages,
        ],
      });
      after.pageNow(pageNow("2:0", { holds: false }));
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      assert.deepEqual(idsOf(after), ["m-1:0", "m-2:0"]);
      assert.equal(opened(after)?.rows?.before, "9");
      assert.equal(opened(after)?.kept, undefined);
      yield* after.acts.AGENTS_DELETE({ agentId: AGENT_ID });
      yield* settled;
      yield* Scope.close(page, Exit.void);
      yield* settled;

      // Note that a link to the deleted agent opened offline, before any answer says it is gone, draws and keeps nothing of it.
      after.pageNewest(OFFLINE);
      const reopened = yield* Scope.make();
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED).pipe(Scope.provide(reopened));
      yield* settled;
      assert.deepEqual(idsOf(after) ?? [], []);
      yield* Scope.close(reopened, Exit.void);
      yield* settled;
      yield* second.quit;

      const third = yield* localStore(stateRoot);
      const later = yield* subject({ held: third.local.held });
      yield* third.local.open("user-dana", later.refused);
      later.sealTranscript(LIVE_ANSWERED);
      later.pageNewest(OFFLINE);
      yield* later.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.deepEqual(idsOf(later), []);
      assert.equal(opened(later)?.kept, undefined);
      yield* third.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an agent's transcript whose newest page outgrows a kept answer's room keeps none of it, so the next launch never draws part of the page the service then answers whole",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      // A newest page of 50 messages of 11,000 characters each, past a kept transcript's room of 512 KiB.
      const page = newestPage("50:0", "", "1");

      const long = {
        ...page,
        messages: Array.from({ length: 50 }, (_, at) => ({
          id: `m-${at + 1}:0`,
          role: "assistant" as const,
          parts: [{ type: "text" as const, text: "w".repeat(11_000) }],
        })),
      };

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(long);
      before.pageNow(pageNow("50:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest(OFFLINE);
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(opened(after)?.rows?.messages.length ?? 0, 0);
      assert.equal(opened(after)?.kept, undefined);
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

/** A transcript's newest page of the messages `newest` back to `oldest`, oldest first, each a line of the agent's, read below `before` where older ones stand. */
function stepsPage(newest: number, oldest: number, before?: string) {
  return {
    ...newestPage(`${newest}:0`, "", before),
    messages: seqs(newest, oldest)
      .toReversed()
      .map((n) => ({
        id: `m-${n}:0`,
        role: "assistant" as const,
        parts: [{ type: "text" as const, text: `Step ${n}.` }],
      })),
  };
}

it.effect.each([
  {
    name: "meets the kept window, two messages on",
    page: stepsPage(52, 3, "2"),
    after: seqs(52, 1).toReversed(),
    gaps: undefined,
  },
  {
    name: "stands past it, more than a page on",
    page: stepsPage(169, 120, "119"),
    after: [...seqs(50, 1).toReversed(), ...seqs(169, 120).toReversed()],
    gaps: [{ before: "119", below: "m-50:0" }],
  },
])(
  "an agent's transcript kept before a relaunch stays drawn as it stood under a newest page that $name, every kept message where it stood",
  ({ page, after: expected, gaps }) =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const stepsOf = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        opened(harness)?.rows?.messages.map((message) => Number(message.id.slice(2, -2)));

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(stepsPage(50, 1));
      before.pageNow(pageNow("50:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest(OFFLINE);
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(opened(after)?.kept, true);
      const drawn = stepsOf(after);
      assert.deepEqual(drawn, seqs(50, 1).toReversed());

      after.pageNewest(page);
      after.pageNow(pageNow(page.cursor, { holds: false }));
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      // Note that the transcript runs oldest first, so the rows a window drew stand first, as they stood, and only newer ones after them.
      assertHeldStill(drawn?.toReversed(), stepsOf(after)?.toReversed());
      assert.deepEqual(stepsOf(after), expected);
      assert.deepEqual(opened(after)?.rows?.gaps, gaps);
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an agent's transcript the account no longer reaches lets go of what the device kept of it, even as its window lets it go, so the next launch draws nothing of it",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(newestPage("1:0", "Reading the invites."));
      before.pageNow(pageNow("1:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const refused = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", refused.refused);
      refused.sealTranscript({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* refused.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
          yield* settled;
          assert.equal(opened(refused)?.rows?.failure?.failure, AGENT_CALL_FAILURE.NOT_FOUND);
        }),
      );
      yield* settled;
      yield* second.quit;

      const third = yield* localStore(stateRoot);
      const later = yield* subject({ held: third.local.held });
      yield* third.local.open("user-dana", later.refused);
      later.sealTranscript(LIVE_ANSWERED);
      later.pageNewest(OFFLINE);
      yield* later.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.deepEqual(opened(later)?.rows?.messages, []);
      assert.equal(opened(later)?.kept, undefined);
      yield* third.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a reaction the service takes stands in the Manager's chat held from its answer, before a read carries it, and one refused leaves the chat as it stood",
  () =>
    Effect.gen(function* () {
      const { acts, live, managerChats, answerReact } = yield* subject();

      const reactionsOf = (id: string) =>
        managerChats()
          .at(-1)
          ?.[AGENT_ID]?.rows?.messages.find((message) => message.id === id)?.reactions;

      // The Manager gave its own 👍 to m2 before the reader pressed anything.
      const managers = {
        reactionKinds: ["thumbsup"],
        reactionCounts: [1],
        reactionsReacted: [false],
      };

      live.managerChat.set({ messages: [chatRow(3), { ...chatRow(2), ...managers }, chatRow(1)] });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      answerReact({ changed: true });

      const press = {
        agentId: AGENT_ID,
        messageId: "m2",
        kind: "thumbsup",
        reacted: true,
      } as const;

      yield* acts.AGENTS_CHAT_REACT(press);
      assert.deepEqual(reactionsOf("m2"), [{ kind: "thumbsup", count: 2, reacted: true }]);

      answerReact({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.AGENTS_CHAT_REACT({ ...press, messageId: "m3", kind: "thumbsdown" });
      assert.equal(reactionsOf("m3"), undefined);
    }),
);

it.effect(
  "a sign-out lets every held inbox go and tells none held, and the gate opening again reads what the windows still hold",
  () =>
    Effect.gen(function* () {
      const { acts, asked, sealScope, live, told, reset, open } = yield* subject();
      sealScope(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      assert.equal(live.scope.held(), 1, "its poll is held while nothing moves");
      yield* reset;
      yield* settled;
      assert.equal(live.scope.held(), 0, "a sign-out lets its poll go");
      assert.deepEqual(told().at(-1), { task: {} });

      yield* open;
      yield* settled;
      assert.equal(live.scope.held(), 1, "the window's hold reads again");
      assert.equal(asked.filter((read) => read === `description-inbox-live:${TASK_ID}`).length, 2);
    }),
);

/** A run of the account's own automation that failed a second short of a week before now. */
const FAILED_RUN = {
  id: "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  automationId: "8d2e3f4a-5b6c-4d7e-9f8a-0b1c2d3e4f5a",
  automationName: "Nightly flaky-test sweep",
  workspaceId: WORKSPACE_ID,
  reason: null,
  failedAt: NOW - FAILED_RUN_WINDOW_MILLIS + 1_000,
};

/** Every part of the account's read delivered, the item and run given and nothing else. */
function deliverAccount(
  live: { readonly account: PolledLive<(typeof ACCOUNT_PARTS)[number]> },
  rows: { readonly items?: readonly unknown[]; readonly failedRuns?: readonly unknown[] },
) {
  live.account.set({
    items: rows.items ?? [],
    taskless: [],
    tasks: [],
    automations: [],
    failedRuns: rows.failedRuns ?? [],
  });
}

it.effect(
  "what waits across the account is told from its live read each time it moves, whole, and a failed run aging out of the week tells it again",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const { call, asked, sealAccount, live, accountInboxes } = yield* subject();
      sealAccount(LIVE_ANSWERED);

      yield* call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW);
      yield* settled;
      deliverAccount(live, { items: [WAITING], failedRuns: [FAILED_RUN] });
      yield* settled;
      const [answered] = accountInboxes();
      assert.ok(isRecord(answered) && Predicate.isString(answered.cursor));
      assert.deepEqual(
        { ...answered, cursor: "" },
        {
          items: [WAITING],
          tasks: [],
          taskless: [],
          automations: [],
          failedRuns: [FAILED_RUN],
          cursor: "",
          readAt: NOW,
        },
      );
      deliverAccount(live, {
        items: [{ ...WAITING, revision: 3, updatedAt: NOW }],
        failedRuns: [FAILED_RUN],
      });
      yield* nextPoll;
      const moved = accountInboxes().at(-1);
      assert.ok(isRecord(moved) && Predicate.isString(moved.cursor));
      assert.notEqual(moved.cursor, answered.cursor);
      assert.deepEqual(moved.items, [{ ...WAITING, revision: 3, updatedAt: NOW }]);

      // No row moves as the run ages out of the week, and it is told all the same.
      yield* TestClock.adjust("2 seconds");
      yield* settled;
      const aged = accountInboxes().at(-1);
      assert.ok(isRecord(aged));
      assert.deepEqual(aged.failedRuns, []);
      assert.notEqual(aged.cursor, moved.cursor);
      assert.deepEqual(asked, ["account-inbox-live:user-dana"]);

      // Let go, nothing more is told.
      yield* call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_UNFOLLOW);
      const told = accountInboxes().length;
      deliverAccount(live, { items: [] });
      yield* nextPoll;
      assert.equal(accountInboxes().length, told);
    }),
);

it.effect(
  "the account inbox is told unanswered with nobody signed in, and a session the service signs out is read again after a rest, telling nothing meanwhile",
  () =>
    Effect.gen(function* () {
      const nobody = yield* subject({ accountId: () => undefined });
      nobody.sealAccount(LIVE_ANSWERED);
      yield* nobody.call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW);
      yield* settled;
      assert.deepEqual(nobody.accountInboxes(), [GATE_CLOSED_SIGNED_OUT]);
      assert.deepEqual(nobody.asked, []);

      const { call, asked, sealAccount, accountInboxes } = yield* subject();
      sealAccount(LIVE_SIGNED_OUT);
      yield* call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW);
      yield* settled;
      assert.deepEqual(asked, ["account-inbox-live:user-dana"]);
      yield* TestClock.adjust("5 seconds");
      yield* settled;
      assert.deepEqual(asked, ["account-inbox-live:user-dana", "account-inbox-live:user-dana"]);
      assert.deepEqual(accountInboxes(), []);
      yield* call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_UNFOLLOW);
    }),
);

/** The item as the account's items read sends it. */
const HELD_ITEM: InboxItem = LIVE_ITEM;

/** A second task of the account's, and an item on it changed a minute before the first. */
const OTHER_TASK_ID = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";

const OTHER_ITEM: InboxItem = {
  ...HELD_ITEM,
  id: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
  key: "deploy",
  title: "Deploy to staging?",
  updatedAt: ITEM.updatedAt - 60_000,
};

/** Where an item on `taskId` stands as its stamp carries it, waiting on Dana with nothing on its thread, unless `moved` says otherwise. */
function stampOf(item: InboxItem, taskId: string | null, moved: WireRecord = {}) {
  return {
    id: item.id,
    taskId,
    agentId: item.agentId,
    revision: item.revision,
    version: item.version,
    status: item.status,
    updatedAt: item.updatedAt,
    unread: item.unread ?? false,
    waitsOn: "user-dana",
    messages: 0,
    ...moved,
  };
}

/** The account's items' read moved to the stamps given, the items given its rows, each as `row` writes it. */
function deliverItems(
  live: { readonly items: ItemsLive },
  stamps: readonly unknown[],
  items: readonly (InboxItem | WireRecord)[],
) {
  live.items.set({
    stamps,
    items: items.map((item) => ({ ...ITEM_ROW, ...item })),
    messages: [],
    files: [],
  });
}

/** The account's items as the window is told them, by plan. */
function byPlan(tasks: Readonly<Record<string, readonly InboxItem[]>>) {
  return { rows: { [INBOX_SCOPE_KIND.TASK]: tasks } };
}

it.effect(
  "the account's items are told whole by plan once the gate opens and their rows land, and again as an item moves, each plan it did not move on told as the very list told before",
  () =>
    Effect.gen(function* () {
      const { open, sealItems, live, accountItems } = yield* subject();
      sealItems(LIVE_ANSWERED);
      yield* open;
      yield* settled;
      const both = [stampOf(HELD_ITEM, TASK_ID), stampOf(OTHER_ITEM, OTHER_TASK_ID)];
      deliverItems(live, both, [HELD_ITEM, OTHER_ITEM]);
      yield* toldTimes(accountItems, 1);

      const moved = { ...HELD_ITEM, revision: 3, updatedAt: HELD_ITEM.updatedAt + 1_000 };
      deliverItems(live, [stampOf(moved, TASK_ID), both[1]], [moved, OTHER_ITEM]);
      yield* nextPoll;
      yield* toldTimes(accountItems, 2);

      assert.deepEqual(accountItems(), [
        byPlan({ [TASK_ID]: [HELD_ITEM], [OTHER_TASK_ID]: [OTHER_ITEM] }),
        byPlan({ [TASK_ID]: [moved], [OTHER_TASK_ID]: [OTHER_ITEM] }),
      ]);

      const otherPlanOf = (told: WireValue | undefined) => {
        const rows = isRecord(told) ? told.rows : undefined;
        const tasks = isRecord(rows) ? rows[INBOX_SCOPE_KIND.TASK] : undefined;

        return isRecord(tasks) ? tasks[OTHER_TASK_ID] : undefined;
      };

      const [first, second] = accountItems();
      assert.equal(otherPlanOf(second), otherPlanOf(first));
    }),
);

/** One launch as the host makes it on `root`'s local database: the pool on the local copy, the agents on the pool, then the database opened. */
function localLaunch(
  root: string,
  tasksListed?: (taskIds: readonly string[]) => readonly TaskSummary[],
) {
  return Effect.gen(function* () {
    const local = yield* localCopy(yield* sqliteBackend(root));

    const pool = yield* entityPool({
      mintKey: () => "key",
      replayRefused: Effect.void,
      store: local.store,
    });

    const launch = yield* subject({
      pool,
      ...(tasksListed === undefined ? undefined : { tasksListed }),
    });

    yield* local.open("user-dana", {
      kept: () => [],
      moves: Stream.empty,
      restored: () => Effect.void,
    });

    return launch;
  });
}

it.effect(
  "the Inbox kept on the local database is told at the next launch beside the tasks its items stand on, as the task list summed them up when they were kept, before the service answers",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-kept-inbox-");
      const holder = taskSummaryOf(planListRow(TASK_ID, "Teammate invitations"), undefined);
      const quit = yield* Scope.make();

      const first = yield* Scope.provide(quit)(
        localLaunch(root, (taskIds) => (taskIds.includes(TASK_ID) ? [holder] : [])),
      );

      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;
      deliverItems(first.live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(first.accountItems, 1);
      yield* Scope.close(quit, Exit.void);

      const next = yield* localLaunch(root);
      yield* next.open;
      yield* settled;

      assert.deepEqual(next.accountItems()[0], {
        ...byPlan({ [TASK_ID]: [HELD_ITEM] }),
        kept: true,
        keptHolders: [holder],
      });
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an Inbox kept on the local database however large is kept whole, so the next launch reads past the sync id kept rather than whole",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-kept-large-inbox-");
      // Note that its JSON runs past a megabyte, as a busy account's Inbox does.
      const large: InboxItem = { ...HELD_ITEM, title: "Review ".repeat(200_000) };
      const quit = yield* Scope.make();
      const first = yield* Scope.provide(quit)(localLaunch(root));
      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;
      deliverItems(first.live, [stampOf(large, TASK_ID)], [large]);
      yield* toldTimes(first.accountItems, 1);
      yield* Scope.close(quit, Exit.void);

      const next = yield* localLaunch(root);
      next.sealItems(LIVE_ANSWERED);
      yield* next.open;
      yield* settled;

      assert.deepEqual(
        next.asked.filter((each) => each.startsWith("account-items-")),
        [],
        "the next launch reads past the sync id kept, never whole",
      );
    }).pipe(Effect.provide(localPlatform)),
);

/** The database the kept messages' words stand in at `file`, on Node's own SQLite, each statement answered as the iPhone's async API answers it. */
function nodeWordsDatabase(file: string) {
  const database = new DatabaseSync(file);
  // SAFETY: the words bind text and numbers alone, each of which `node:sqlite` takes.
  const bound = (params: readonly unknown[]) => params as SQLInputValue[];

  return {
    exec: async (sql: string) => {
      database.exec(sql);
    },
    run: async (sql: string, params: readonly unknown[]) => {
      database.prepare(sql).run(...bound(params));
    },
    all: async (sql: string, params: readonly unknown[]) =>
      database.prepare(sql).all(...bound(params)),
    close: async () => database.close(),
  };
}

/** The platform a local database stands on with its collections kept on disk whole, as the iPhone's are: Node's SQLite under both. */
const keptPlatform = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  Layer.effect(
    LocalDatabaseDriver,
    Effect.gen(function* () {
      const driver = yield* LocalDatabaseDriver;

      return {
        ...driver,
        collections: async (file: string) => nodeKeptCollections(file),
        words: async (file: string) => nodeWordsDatabase(file),
      };
    }),
  ).pipe(Layer.provide(nodeSqliteDriverLayer)),
);

/** The platform `keptPlatform` is, but that the words' database will not open, as a file the platform refuses would. */
const unopenedWordsPlatform = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  Layer.effect(
    LocalDatabaseDriver,
    Effect.gen(function* () {
      const driver = yield* LocalDatabaseDriver;

      return {
        ...driver,
        collections: async (file: string) => nodeKeptCollections(file),
        words: () => Promise.reject(new Error("the words' database would not open")),
      };
    }),
  ).pipe(Layer.provide(nodeSqliteDriverLayer)),
);

/** The ids of every item the Inbox kind's collection keeps now, as a live query loads them from the account's database. */
function keptItemIds(pool: EntityPool) {
  return Effect.flatMap(pool.collection(INBOX_THREAD), (collection) =>
    Effect.promise(async () => {
      const query = createLiveQueryCollection({
        query: (q) => q.from({ item: collection }),
        startSync: true,
        gcTime: 0,
      });

      await query.preload();
      const ids = query.toArray.map((item) => item.id).sort();
      await query.cleanup();

      return ids;
    }),
  );
}

/** One launch as the host makes it where the Inbox kind is kept on disk: the pool on the local copy, the agents on the pool, then `account`'s database opened. */
function keptLaunch(root: string, account = "user-dana") {
  return Effect.gen(function* () {
    const local = yield* localCopy(yield* sqliteBackend(root));

    const pool = yield* entityPool({
      mintKey: () => "key",
      replayRefused: Effect.void,
      store: local.store,
    });

    const launch = yield* subject({
      pool,
      inboxKeeping: INBOX_KEEPING.LEAN,
      keptWords: local.words,
    });

    yield* local.open(account, {
      kept: () => [],
      moves: Stream.empty,
      restored: () => Effect.void,
    });

    return { ...launch, local, pool };
  });
}

it.effect(
  "where the account's database keeps the Inbox kind, its items outlast the launch there and the next reads past the sync id kept beside them, the window told no item",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-inbox-");
      const quit = yield* Scope.make();
      const first = yield* Scope.provide(quit)(keptLaunch(root));
      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;
      deliverItems(first.live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(first.accountItems, 1);
      yield* Scope.close(quit, Exit.void);

      const next = yield* keptLaunch(root);
      next.sealItems(LIVE_ANSWERED);
      yield* next.open;
      yield* settled;

      assert.deepEqual(next.accountItems()[0], { rows: byPlan({}).rows, stored: true, kept: true });
      assert.deepEqual(yield* keptItemIds(next.pool), [HELD_ITEM.id]);
      assert.deepEqual(
        next.asked.filter((each) => each.startsWith("account-items-")),
        [],
        "the next launch reads past the sync id kept, never whole",
      );
    }).pipe(Effect.provide(keptPlatform)),
);

/** The ids of every message the message kind keeps now, as a live query loads them from the account's database. */
function keptMessageIds(pool: EntityPool) {
  return Effect.flatMap(pool.collection(INBOX_MESSAGE), (collection) =>
    Effect.promise(async () => {
      const query = createLiveQueryCollection({
        query: (q) => q.from({ message: collection }),
        startSync: true,
        gcTime: 0,
      });

      await query.preload();
      const ids = query.toArray.map((message) => message.id).sort();
      await query.cleanup();

      return ids;
    }),
  );
}

/** The thread `id` names as the lean Inbox kind keeps it in the account's database, as a live query loads it: whether it carries its thread, and its digest's latest messages. */
function keptThreadOf(pool: EntityPool, id: string) {
  return Effect.flatMap(pool.collection(INBOX_THREAD), (collection) =>
    Effect.promise(async () => {
      const query = createLiveQueryCollection({
        query: (q) => q.from({ thread: collection }),
        startSync: true,
        gcTime: 0,
      });

      await query.preload();
      const row = query.toArray.find((each) => each.id === id);
      await query.cleanup();

      return row === undefined
        ? undefined
        : { carriesThread: "thread" in row, tail: row.digest.tail.map((each) => each.id) };
    }),
  );
}

/** The threads whose kept messages a search for `tokens` finds, as a screen's search asks the account's kept words. */
function searchedThreads(launch: { readonly local: LocalCopy }, tokens: readonly string[]) {
  return Effect.promise(async () =>
    [...(await launch.local.words.threadsSaying(tokens)).keys()].sort(),
  );
}

/** A message on `item`'s thread as its row carries it, the agent's, at `createdAt`. */
function messageRowOf(item: InboxItem, id: string, createdAt: number) {
  return {
    id,
    itemId: item.id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    userId: null,
    name: null,
    text: `Said at ${createdAt}`,
    ask: null,
    answers: null,
    createdAt,
  };
}

it.effect(
  "where the account's database keeps the Inbox kind, each item's messages are kept there beside it, and an answer that moves the item keeps only the messages it carries",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-messages-");
      const first = "0d1e2f3a-4b5c-4d6e-8f7a-8b9c0d1e2f3a";
      const second = "1e2f3a4b-5c6d-4e7f-8a8b-9c0d1e2f3a4b";
      const third = "2f3a4b5c-6d7e-4f8a-9b9c-0d1e2f3a4b5c";
      const quit = yield* Scope.make();
      const launch = yield* Scope.provide(quit)(keptLaunch(root));
      launch.sealItems(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;

      launch.live.items.set({
        stamps: [stampOf(HELD_ITEM, TASK_ID)],
        items: [{ ...ITEM_ROW, ...HELD_ITEM }],
        messages: [messageRowOf(HELD_ITEM, first, 1), messageRowOf(HELD_ITEM, second, 2)],
        files: [],
      });

      yield* toldTimes(launch.accountItems, 1);
      const kept = yield* keptMessageIds(launch.pool);

      // Note that a word row is left for a message the thread no longer holds, as a write the collection took and the words missed would leave it, and another for a thread no collection holds.
      yield* Effect.promise(() =>
        launch.local.words.rewritten(
          [],
          [
            { messageId: "missed", threadId: HELD_ITEM.id, words: "stale" },
            { messageId: "orphan", threadId: "gone-thread", words: "stale" },
          ],
        ),
      );

      // Note that the item moves as a message lands on it, since the read's poll answers only once a stamp moves.
      const moved = { ...HELD_ITEM, updatedAt: HELD_ITEM.updatedAt + 1 };

      launch.live.items.set({
        stamps: [stampOf(moved, TASK_ID, { messages: 2 })],
        items: [{ ...ITEM_ROW, ...moved }],
        messages: [messageRowOf(moved, second, 2), messageRowOf(moved, third, 3)],
        files: [],
      });

      // Note that the follow polls again on its clock, and the delta is written through the database, which answers on its own time, so the case moves the clock and reads the kept messages until they move.
      yield* TestClock.adjust(Duration.seconds(30));
      yield* Effect.repeat(keptMessageIds(launch.pool), {
        until: (ids) => !ids.includes(first),
        times: 200,
      });
      yield* Scope.close(quit, Exit.void);

      const next = yield* keptLaunch(root);

      assert.deepEqual(kept, [first, second].sort());
      assert.deepEqual(yield* keptMessageIds(next.pool), [second, third].sort());
      assert.deepEqual(
        {
          kept: yield* searchedThreads(next, ["at 3"]),
          dropped: yield* searchedThreads(next, ["at 1"]),
          stale: yield* searchedThreads(next, ["stale"]),
        },
        { kept: [HELD_ITEM.id], dropped: [], stale: ["gone-thread"] },
        "a search finds a thread by the words its kept messages say, in SQLite, and the thread's words are rewritten whole as its next answer lands, so neither a message the delta took away nor one the words missed is found; a thread no answer names keeps its words, which no row the list draws reads",
      );
      assert.deepEqual(
        yield* keptThreadOf(next.pool, HELD_ITEM.id),
        { carriesThread: false, tail: [second, third] },
        "the thread is kept lean, its digest taken from the messages its answer carried",
      );
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "where the platform keeps the Inbox lean, a close stands over the kept thread as the service answered it, the task the thread stands on kept",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-close-");
      const launch = yield* keptLaunch(root);
      launch.sealItems(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;
      deliverItems(launch.live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(launch.accountItems, 1);

      const answer = yield* launch.acts.AGENTS_INBOX_CLOSE({
        itemId: HELD_ITEM.id,
        revision: HELD_ITEM.revision,
        clientKey: "close-1",
      });

      const drawn = launch.pool.row(INBOX_THREAD, HELD_ITEM.id);

      assert.ok("item" in answer && answer.taken);
      assert.deepEqual(
        { status: drawn?.status, taskId: drawn?.taskId },
        { status: INBOX_STATUS.CLOSED, taskId: TASK_ID },
      );
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "where the account's database keeps the Inbox kind, a thread's row read by its key while a close stands over it is drawn closed, the very object each time until it moves",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-row-by-key-");
      const launch = yield* keptLaunch(root);
      launch.sealItems(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;
      deliverItems(launch.live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(launch.accountItems, 1);
      launch.leaveWritesUnanswered(true);

      yield* launch.acts.AGENTS_INBOX_CLOSE({
        itemId: HELD_ITEM.id,
        revision: HELD_ITEM.revision,
        clientKey: "close-1",
      });

      // Note that a screen reads the row as an external store's snapshot, which must answer the same object until it moves or React draws it again without end.
      const rows = inboxRowsSource(launch.pool, launch.local.words);
      const first = rows.row(HELD_ITEM.id);

      assert.deepEqual(
        { status: first?.status, again: rows.row(HELD_ITEM.id) === first },
        { status: INBOX_STATUS.CLOSED, again: true },
      );
    }).pipe(Effect.provide(keptPlatform)),
);

/** The ids of every item the account's Inbox holds as its last telling drew them, by plan. */
function toldItemIds(told: readonly unknown[]): readonly string[] {
  // SAFETY: the account's items are told as wire values.
  const last = told.at(-1) as WireValue | undefined;
  const rows = isRecord(last) && isRecord(last.rows) ? last.rows[INBOX_SCOPE_KIND.TASK] : undefined;
  const items = isRecord(rows) ? Object.values(rows).flatMap((list) => list ?? []) : [];

  return items
    .flatMap((item) => (isRecord(item) && Predicate.isString(item.id) ? [item.id] : []))
    .sort();
}

it.effect.each([
  {
    holds: "the local database keeps each answer",
    platform: localPlatform,
    launch: (root: string) =>
      Effect.map(localLaunch(root), (launch) => ({
        ...launch,
        heldIds: Effect.sync(() => toldItemIds(launch.accountItems())),
      })),
  },
  {
    holds: "the account's database keeps the Inbox kind",
    platform: keptPlatform,
    launch: (root: string) =>
      Effect.map(keptLaunch(root), (launch) => ({ ...launch, heldIds: keptItemIds(launch.pool) })),
  },
])(
  "where $holds, an Inbox follow started again reads past the sync id of the last answer it took, never whole, and stands on every item it held",
  ({ platform, launch }) =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-inbox-restart-");
      const { open, sealItems, live, accountItems, itemsAsked, heldIds } = yield* launch(root);
      sealItems(LIVE_ANSWERED);
      yield* open;
      yield* settled;
      deliverItems(live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(accountItems, 1);
      yield* nextPoll;
      const firstAt = itemsAsked.at(-1);

      const moved = { ...HELD_ITEM, revision: 3, updatedAt: HELD_ITEM.updatedAt + 1_000 };
      const other = stampOf(OTHER_ITEM, OTHER_TASK_ID);
      deliverItems(live, [stampOf(moved, TASK_ID), other], [moved, OTHER_ITEM]);
      yield* nextPoll;
      const standsAt = itemsAsked.at(-1);

      // The session is refused as signed out while the account still stands, as a Mac just woken may be, so the follow ends and starts again after a rest; an item moves meanwhile.
      live.items.refuse(LIVE_SIGNED_OUT);
      yield* settled;
      live.items.refuse(undefined);
      const again = { ...moved, revision: 4, updatedAt: moved.updatedAt + 1_000 };
      deliverItems(live, [stampOf(again, TASK_ID), other], [again, OTHER_ITEM]);
      const restartedAt = itemsAsked.length;
      yield* TestClock.adjust(LIVE_RESTART);
      yield* settled;

      assert.ok(standsAt !== undefined && standsAt !== "" && standsAt !== firstAt);
      assert.deepEqual(
        itemsAsked.slice(restartedAt, restartedAt + 1),
        [standsAt],
        "the follow started again reads past the last answer's sync id, not the launch's or none",
      );
      assert.deepEqual(yield* heldIds, [HELD_ITEM.id, OTHER_ITEM.id].sort());
    }).pipe(Effect.provide(platform)),
);

it.effect(
  "where the account's database keeps the Inbox kind, a plan's inbox read never adds its items to the kept Inbox the list reads, so a thread opened from outside the feed stays out of it",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-scope-");
      const launch = yield* keptLaunch(root);
      launch.sealItems(LIVE_ANSWERED);
      launch.sealScope(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;
      yield* holding(launch.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE));
      yield* settled;
      launch.live.scope.set({ messages: [], files: [], items: [ITEM_ROW] });
      yield* toldTimes(launch.told, 1);
      assert.deepEqual(heldOf(launch.told, PLAN_SCOPE), { rows: [LIVE_ITEM] });

      // Note that the kept rows are read through the database, which answers on its own time, so the case reads them a few times before it judges.
      const kept = yield* Effect.repeat(keptItemIds(launch.pool), {
        until: (ids) => ids.length > 0,
        times: 20,
      });

      assert.deepEqual(kept, []);
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "where the account's database keeps the Inbox kind, a close on a thread a plan's read alone holds, sent while the service answers nothing, is answered as taken over the thread as that read draws it",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-scope-close-");
      const launch = yield* keptLaunch(root);
      launch.sealItems(LIVE_ANSWERED);
      launch.sealScope(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;
      yield* holding(launch.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE));
      yield* settled;
      launch.live.scope.set({ messages: [], files: [], items: [ITEM_ROW] });
      yield* toldTimes(launch.told, 1);
      launch.leaveWritesUnanswered(true);

      const answer = yield* launch.acts.AGENTS_INBOX_CLOSE({
        itemId: ITEM.id,
        revision: ITEM.revision,
        clientKey: "close-1",
      });

      assert.ok("item" in answer, "a close that waits is answered as taken, not unanswered");
      assert.deepEqual({ id: answer.item.id, taken: answer.taken }, { id: ITEM.id, taken: true });
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "where the account's database keeps the Inbox kind, a reminder on an unread thread a plan's read alone holds, sent while the service answers nothing, is answered unread as that read draws it",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-scope-remind-");
      const launch = yield* keptLaunch(root);
      launch.sealItems(LIVE_ANSWERED);
      launch.sealScope(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;
      yield* holding(launch.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE));
      yield* settled;
      launch.live.scope.set({ messages: [], files: [], items: [{ ...ITEM_ROW, unread: true }] });
      yield* toldTimes(launch.told, 1);
      launch.leaveWritesUnanswered(true);

      assert.deepEqual(yield* launch.acts.AGENTS_INBOX_REMIND({ itemId: ITEM.id, until: 5_000 }), {
        id: ITEM.id,
        unread: true,
      });
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "an item kept on disk that settled before the read's window is deleted from the account's database as the next launch stands, which no answer says",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-aged-");

      const settledItem = {
        ...HELD_ITEM,
        status: INBOX_STATUS.ANSWERED,
        settledAt: HELD_ITEM.updatedAt,
      };

      yield* TestClock.adjust(Duration.millis(HELD_ITEM.updatedAt));
      const quit = yield* Scope.make();
      const first = yield* Scope.provide(quit)(keptLaunch(root));
      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;

      deliverItems(
        first.live,
        [stampOf(settledItem, TASK_ID), stampOf(OTHER_ITEM, OTHER_TASK_ID)],
        [settledItem, OTHER_ITEM],
      );

      yield* toldTimes(first.accountItems, 1);
      yield* Scope.close(quit, Exit.void);

      yield* TestClock.adjust(Duration.millis(ACCOUNT_INBOX_ITEMS.SETTLED_WINDOW_MILLIS + 1));
      const next = yield* keptLaunch(root);
      yield* next.open;
      yield* settled;

      assert.deepEqual(yield* keptItemIds(next.pool), [OTHER_ITEM.id]);
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "an aged item kept on disk that a write still stands over stays there, so the write goes on drawing over it",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-aged-written-");

      const settledItem = {
        ...HELD_ITEM,
        status: INBOX_STATUS.ANSWERED,
        settledAt: HELD_ITEM.updatedAt,
      };

      yield* TestClock.adjust(Duration.millis(HELD_ITEM.updatedAt));
      const quit = yield* Scope.make();
      const first = yield* Scope.provide(quit)(keptLaunch(root));
      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;
      deliverItems(first.live, [stampOf(settledItem, TASK_ID)], [settledItem]);
      yield* toldTimes(first.accountItems, 1);
      yield* Scope.close(quit, Exit.void);

      yield* TestClock.adjust(Duration.millis(ACCOUNT_INBOX_ITEMS.SETTLED_WINDOW_MILLIS + 1));
      const next = yield* keptLaunch(root);

      // Note that the reopen is sent to a service that never answers, so it stands over the item as a write waiting offline does.
      yield* Effect.forkChild(
        next.pool.write(
          {
            kind: INBOX_THREAD,
            keys: () => [settledItem.id],
            change: () => ({
              kind: INBOX_CHANGE.REOPENED,
              itemId: settledItem.id,
              item: (item) => ({ ...item, status: INBOX_STATUS.OPEN }),
            }),
            send: () => Effect.never,
          },
          undefined,
        ),
      );

      yield* settled;
      yield* next.open;
      yield* settled;

      assert.deepEqual(yield* keptItemIds(next.pool), [settledItem.id]);
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "where the words' database will not open, the kept Inbox still stands and a search finds a thread by its messages' words, kept in memory for the launch",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-words-unopened-");
      const launch = yield* keptLaunch(root);
      launch.sealItems(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;

      launch.live.items.set({
        stamps: [stampOf(HELD_ITEM, TASK_ID)],
        items: [{ ...ITEM_ROW, ...HELD_ITEM }],
        messages: [messageRowOf(HELD_ITEM, "0d1e2f3a-4b5c-4d6e-8f7a-8b9c0d1e2f3a", 1)],
        files: [],
      });

      yield* toldTimes(launch.accountItems, 1);

      assert.deepEqual(
        { kept: yield* keptItemIds(launch.pool), said: yield* searchedThreads(launch, ["said"]) },
        { kept: [HELD_ITEM.id], said: [HELD_ITEM.id] },
      );
    }).pipe(Effect.provide(unopenedWordsPlatform)),
);

it.effect(
  "a sign-out deletes the account's kept Inbox with its folder, and the next account signed in on the same host reads none of the first's items",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-isolated-");
      const first = yield* keptLaunch(root);
      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;

      first.live.items.set({
        stamps: [stampOf(HELD_ITEM, TASK_ID)],
        items: [{ ...ITEM_ROW, ...HELD_ITEM }],
        messages: [messageRowOf(HELD_ITEM, "0d1e2f3a-4b5c-4d6e-8f7a-8b9c0d1e2f3a", 1)],
        files: [],
      });

      yield* toldTimes(first.accountItems, 1);
      const said = yield* searchedThreads(first, ["said"]);
      yield* first.local.forget;

      yield* first.local.open("user-sam", {
        kept: () => [],
        moves: Stream.empty,
        restored: () => Effect.void,
      });

      assert.equal(existsSync(join(root, "accounts", "user-dana")), false);
      assert.deepEqual(yield* keptItemIds(first.pool), []);
      assert.deepEqual(
        { before: said, after: yield* searchedThreads(first, ["said"]) },
        { before: [HELD_ITEM.id], after: [] },
        "the next account's search finds none of the first's messages' words",
      );
    }).pipe(Effect.provide(keptPlatform)),
);

/** The Inbox's whole items as a build before the lean threads kept them on disk, by their id alone. */
const RETIRED_ITEMS: RowKind<{ readonly id: string }, FieldChange<{ readonly id: string }>> = {
  ...fieldKind((row: { readonly id: string }) => row.id),
  stored: { name: "inboxItem", version: 1 },
};

/** The tables `file`'s database holds now, and the one the persistence keeps `name`'s collection in where it keeps one. */
function tablesOf(file: string, name: string) {
  const database = new DatabaseSync(file, { readOnly: true });

  try {
    const tables = database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row.name));

    const kept = database
      .prepare(
        `SELECT registry.table_name AS name FROM collection_registry AS registry
         JOIN cache_generation AS generation ON generation.physical_id = registry.collection_id
         WHERE generation.logical_id = ?`,
      )
      .all(name)
      .map((row) => String(row.name));

    return { tables, kept };
  } finally {
    database.close();
  }
}

it.effect(
  "a launch drops the collection a build before kept the Inbox's whole items in, and leaves the lean threads kept beside it",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-retired-");
      const folder = join(root, "accounts", "user-dana");
      const file = join(folder, "collections.sqlite");
      mkdirSync(folder, { recursive: true, mode: 0o700 });

      // Note that the first launch is an older build's, which kept the whole items, with a lean thread beside them as one launch of this build would.
      const before = yield* Effect.scoped(
        Effect.gen(function* () {
          const database = nodeKeptCollections(file);
          const scope = yield* Scope.make();
          yield* Effect.addFinalizer(() =>
            Effect.andThen(
              Scope.close(scope, Exit.void),
              Effect.promise(() => database.close()),
            ),
          );

          const pool = yield* entityPool({
            mintKey: () => "key",
            replayRefused: Effect.void,
            store: { collections: () => ({ keep: database.keep, scope }) },
          });

          const old = yield* pool.stand(RETIRED_ITEMS, {
            kept: ephemeral(NOT_KEPT.HOLDER),
            owns: true,
            redraw: () => Effect.void,
            confirmation: () => undefined,
          });

          yield* old.answer([{ id: HELD_ITEM.id }]);

          const threads = yield* pool.stand(INBOX_THREAD, {
            kept: ephemeral(NOT_KEPT.HOLDER),
            owns: true,
            redraw: () => Effect.void,
            confirmation: () => undefined,
          });

          yield* threads.answer([placedRow({ ...ITEM, ...HELD_ITEM }, TASK_ID)]);

          return yield* Effect.repeat(
            Effect.sync(() => tablesOf(file, RETIRED_ITEMS.stored?.name ?? "")),
            { until: ({ kept }) => kept.length > 0, times: 200 },
          );
        }),
      );

      const next = yield* keptLaunch(root);

      // Note that the drop runs beside the open, on the persistence's own scheduler, which turns on the event loop rather than the fibers', so the case reads the tables once a turn, a few times, before it judges.
      const after = yield* Effect.repeat(
        Effect.promise(
          () =>
            new Promise<ReturnType<typeof tablesOf>>((resolve) =>
              setImmediate(() => resolve(tablesOf(file, RETIRED_ITEMS.stored?.name ?? ""))),
            ),
        ),
        {
          until: ({ tables }) => before.kept.every((table) => !tables.includes(table)),
          times: 200,
        },
      );

      assert.deepEqual(
        {
          keptBefore: before.kept.length,
          stillThere: before.kept.filter((table) => after.tables.includes(table)),
          threads: yield* keptItemIds(next.pool),
        },
        { keptBefore: 1, stillThere: [], threads: [HELD_ITEM.id] },
      );
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "an item whose stamp names no task is told under the agent that posted it, and leaves it once its stamp names a task",
  () =>
    Effect.gen(function* () {
      const { open, sealItems, live, accountItems } = yield* subject();
      sealItems(LIVE_ANSWERED);
      yield* open;
      yield* settled;
      const taskless = { ...stampOf(OTHER_ITEM, OTHER_TASK_ID), taskId: null };
      deliverItems(live, [stampOf(HELD_ITEM, TASK_ID), taskless], [HELD_ITEM, OTHER_ITEM]);
      yield* toldTimes(accountItems, 1);

      deliverItems(live, [stampOf(HELD_ITEM, TASK_ID), stampOf(OTHER_ITEM, OTHER_TASK_ID)], []);
      yield* nextPoll;
      yield* toldTimes(accountItems, 2);

      assert.deepEqual(accountItems(), [
        {
          rows: {
            [INBOX_SCOPE_KIND.TASK]: { [TASK_ID]: [HELD_ITEM] },
            agents: { [OTHER_ITEM.agentId]: [OTHER_ITEM] },
          },
        },
        {
          rows: {
            [INBOX_SCOPE_KIND.TASK]: { [TASK_ID]: [HELD_ITEM], [OTHER_TASK_ID]: [OTHER_ITEM] },
            agents: {},
          },
        },
      ]);
    }),
);

it.effect(
  "the account's items asked past a sync id that stands still longer than a hold are asked whole once, and take what moved behind it",
  () =>
    Effect.gen(function* () {
      const { open, asked, sealItems, stallItems, live, accountItems } = yield* subject();
      sealItems(LIVE_ANSWERED);
      yield* open;
      yield* settled;
      deliverItems(live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(accountItems, 1);

      // A long transaction holds the sync id, so each read past it is answered nothing moved.
      stallItems();
      const moved = { ...HELD_ITEM, revision: 3, updatedAt: HELD_ITEM.updatedAt + 1_000 };
      deliverItems(live, [stampOf(moved, TASK_ID)], [moved]);
      yield* nextPoll;
      const behind = accountItems().at(-1);
      yield* TestClock.adjust(Duration.seconds(31));
      yield* nextPoll;

      assert.deepEqual(behind, byPlan({ [TASK_ID]: [HELD_ITEM] }));
      assert.deepEqual(accountItems().at(-1), byPlan({ [TASK_ID]: [moved] }));
      assert.deepEqual(
        asked.filter((each) => each.startsWith("account-items-whole:")),
        ["account-items-whole:user-dana"],
      );
    }).pipe(Effect.provideServiceEffect(ForegroundClock, testForegroundClock)),
);

it.effect(
  "an item the account's items took earlier never rolls back the newer one a plan's inbox took since, as another item moves",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const { acts, sealScope, sealItems, live } = harness;
      sealScope(LIVE_ANSWERED);
      sealItems(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* harness.open;
      yield* settled;
      live.scope.set({ items: [ITEM_ROW], messages: [], files: [] });
      const both = [stampOf(HELD_ITEM, TASK_ID), stampOf(OTHER_ITEM, OTHER_TASK_ID)];
      deliverItems(live, both, [HELD_ITEM, OTHER_ITEM]);
      yield* toldTimes(harness.told, 1);
      yield* toldTimes(harness.accountItems, 1);
      const retitled = { title: "Push to main instead?", updatedAt: ITEM.updatedAt + 1_000 };

      // The plan's inbox takes the item as it moved, before the account's items hear of it.
      live.scope.set({ items: [{ ...ITEM_ROW, ...retitled }] });
      yield* nextPoll;
      const other = { ...OTHER_ITEM, revision: OTHER_ITEM.revision + 1 };
      deliverItems(live, [both[0], stampOf(other, OTHER_TASK_ID)], [HELD_ITEM, other]);
      yield* nextPoll;

      assert.deepEqual(
        bothHold(harness, (item) => item.title === retitled.title),
        [true, true],
      );
    }),
);

it.effect("an item no stamp names any more is dropped, its plan told no more", () =>
  Effect.gen(function* () {
    const { open, sealItems, live, accountItems } = yield* subject();
    sealItems(LIVE_ANSWERED);
    yield* open;
    yield* settled;
    deliverItems(
      live,
      [stampOf(HELD_ITEM, TASK_ID), stampOf(OTHER_ITEM, OTHER_TASK_ID)],
      [HELD_ITEM, OTHER_ITEM],
    );
    yield* toldTimes(accountItems, 1);

    deliverItems(live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
    yield* nextPoll;
    yield* toldTimes(accountItems, 2);

    assert.deepEqual(accountItems()[1], byPlan({ [TASK_ID]: [HELD_ITEM] }));
  }),
);

it.effect(
  "a sign-out closes the account's read and tells the window it holds none, and the next account's gate opening reads its items whole",
  () =>
    Effect.gen(function* () {
      let signedIn: string | undefined = "user-dana";

      const { open, asked, sealItems, live, accountItems, reset } = yield* subject({
        accountId: () => signedIn,
      });

      sealItems(LIVE_ANSWERED);
      yield* open;
      yield* settled;
      deliverItems(live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(accountItems, 1);

      signedIn = undefined;
      yield* reset;
      signedIn = "user-sam";
      deliverItems(live, [stampOf(OTHER_ITEM, OTHER_TASK_ID)], [OTHER_ITEM]);
      yield* open;
      yield* toldTimes(accountItems, 3);

      assert.deepEqual(accountItems().slice(1), [{}, byPlan({ [OTHER_TASK_ID]: [OTHER_ITEM] })]);
      assert.deepEqual(
        asked.filter((each) => each.startsWith("account-items-live:")),
        ["account-items-live:user-dana", "account-items-live:user-sam"],
      );
    }),
);

it.effect(
  "an account's items refused before they ever answered are told failed, and Try again reads them at once",
  () =>
    Effect.gen(function* () {
      const { open, acts, asked, sealItems, live, accountItems } = yield* subject();
      sealItems(undefined);
      yield* open;
      yield* toldTimes(accountItems, 1);

      sealItems(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_ITEMS_RETRY(undefined);
      yield* settled;
      deliverItems(live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(accountItems, 2);

      assert.deepEqual(accountItems(), [{ failed: true }, byPlan({ [TASK_ID]: [HELD_ITEM] })]);
      assert.equal(asked.filter((each) => each.startsWith("account-items-live:")).length, 2);
    }),
);

/** Whether the last telling of a plan's inbox, and of the account's items, holds the item as `holds` reads it. */
function bothHold(
  harness: {
    readonly told: () => readonly WireValue[];
    readonly accountItems: () => readonly unknown[];
  },
  holds: (item: InboxItem) => boolean,
): readonly [boolean, boolean] {
  const firstOf = (items: WireValue | undefined) => {
    const first = Array.isArray(items) ? items[0] : undefined;

    // SAFETY: a telling's items are inbox items, as the window is told them.
    return first === undefined ? false : holds(first as InboxItem);
  };

  const plan = heldOf(harness.told, PLAN_SCOPE);
  // SAFETY: the account's items are told as wire values.
  const account = harness.accountItems().at(-1) as WireValue | undefined;

  const tasks =
    isRecord(account) && isRecord(account.rows) ? account.rows[INBOX_SCOPE_KIND.TASK] : undefined;

  return [
    firstOf(isRecord(plan) ? plan.rows : undefined),
    firstOf(isRecord(tasks) ? tasks[TASK_ID] : undefined),
  ];
}

it.effect(
  "a mark on an item a plan's inbox and the account's items both hold draws in both at once, answers once the service takes it, and holds there until each carries its transaction, and a close the agent overtook lands on the service's word in both",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const { acts, sealScope, sealItems, live, commitIn, changeFirst } = harness;
      sealScope(LIVE_ANSWERED);
      sealItems(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* harness.open;
      yield* settled;
      // Each read is woken by a write once, so each hands a wait for the next.
      live.scope.set({ items: [ITEM_ROW], messages: [], files: [] }, ["9100"]);
      live.items.set(
        {
          stamps: [stampOf(HELD_ITEM, TASK_ID)],
          items: [{ ...ITEM_ROW, ...HELD_ITEM }],
          messages: [],
          files: [],
        },
        ["9100"],
      );
      yield* toldTimes(harness.told, 1);
      yield* toldTimes(harness.accountItems, 1);
      const unread = (item: InboxItem) => item.unread === true;

      commitIn("9200");

      const marked = yield* acts.AGENTS_INBOX_READ_STATE({
        itemId: ITEM.id,
        unread: true,
      });

      yield* settled;
      assert.deepEqual(marked, { id: ITEM.id, unread: true, txid: "9200" });
      assert.deepEqual(bothHold(harness, unread), [true, true]);

      // The account's items carry the mark first, and the plan's inbox answers once more from before it.
      live.items.set({ stamps: [stampOf(HELD_ITEM, TASK_ID, { unread: true })], items: [] }, [
        "9200",
      ]);
      live.scope.set({ items: [ITEM_ROW] });
      yield* nextPoll;
      assert.deepEqual(bothHold(harness, unread), [true, true]);

      live.scope.set({ items: [{ ...ITEM_ROW, unread: true }] }, ["9200"]);
      yield* nextPoll;
      assert.deepEqual(bothHold(harness, unread), [true, true]);

      const overtaken = { ...LIVE_ITEM, revision: 3, title: "Push to main instead?" };
      changeFirst(overtaken);
      commitIn(undefined);

      const closing = yield* Effect.forkChild(
        acts.AGENTS_INBOX_CLOSE({
          itemId: ITEM.id,
          revision: ITEM.revision,
          clientKey: "close-1",
        }),
      );

      yield* settled;
      assert.deepEqual(yield* Fiber.join(closing), { item: overtaken, taken: false });
      assert.deepEqual(
        bothHold(harness, (item) => item.status === INBOX_STATUS.OPEN && item.revision === 3),
        [true, true],
      );
    }),
);

it.effect(
  "a read mark the service gives no answer stays drawn and answers as kept, and is sent again under its key once the service answers",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool({ mintKey: () => "mark-key", replayRefused: Effect.void });
      const { acts, sealScope, live, told, answerMarks, markKeys } = yield* subject({ pool });
      sealScope(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      live.scope.set({ items: [{ ...ITEM_ROW, unread: true }], messages: [], files: [] }, ["9100"]);
      yield* toldTimes(told, 1);

      answerMarks(false);

      const marked = yield* acts.AGENTS_INBOX_READ_STATE({
        itemId: ITEM.id,
        unread: false,
      });

      yield* settled;
      const drawn = planInboxOf(told().at(-1)).get(ITEM.id)?.unread;

      answerMarks(true);
      yield* pool.resend;
      yield* settled;

      assert.deepEqual(marked, { id: ITEM.id, unread: false });
      assert.equal(drawn, false);
      assert.deepEqual(markKeys, ["mark-key", "mark-key"]);
      assert.deepEqual(pool.queued(), []);
    }),
);

/** The plan's inbox as one telling of the held inboxes holds it, by id; none where it holds none. */
function planInboxOf(told: WireValue | undefined): ReadonlyMap<string, InboxItem> {
  const tasks = isRecord(told) ? told[PLAN_SCOPE.kind] : undefined;
  const read = isRecord(tasks) ? tasks[PLAN_SCOPE.id] : undefined;
  const rows = isRecord(read) ? read.rows : undefined;

  // SAFETY: a telling's rows are inbox items, as the window is told them.
  return new Map(((Array.isArray(rows) ? rows : []) as InboxItem[]).map((item) => [item.id, item]));
}

it.effect(
  "ten marks asked in a row each draw at once and answer once the service takes them, an item arriving meanwhile draws at once, and no mark is taken back on the way to the read carrying them",
  () =>
    Effect.gen(function* () {
      const { acts, sealScope, live, commitIn, told } = yield* subject();
      sealScope(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;

      const unread = Array.from({ length: 10 }, (_, n) => ({
        ...ITEM_ROW,
        id: `${ITEM.id.slice(0, -2)}${String(n).padStart(2, "0")}`,
        key: `step-${n}`,
        unread: true,
        updatedAt: ITEM.updatedAt - n * 1_000,
      }));

      const arrived = { ...ITEM_ROW, id: OTHER_ITEM.id, key: OTHER_ITEM.key };
      // The read is woken by a write once, so it hands a wait for the marks.
      live.scope.set({ items: unread, messages: [], files: [] }, ["9100"]);
      yield* toldTimes(told, 1);
      const toldBefore = told().length;

      commitIn("9200");

      const marking = yield* Effect.forkChild(
        Effect.forEach(
          unread,
          (item) => acts.AGENTS_INBOX_READ_STATE({ itemId: item.id, unread: false }),
          { concurrency: "unbounded" },
        ),
      );

      yield* settled;
      assert.notEqual(
        marking.pollUnsafe(),
        undefined,
        "every mark answers before the read carries it",
      );

      // An item arrives while every mark stands, the read still holding them unread.
      live.scope.set({ items: [...unread, arrived] });
      yield* nextPoll;
      const meanwhile = planInboxOf(told().at(-1));

      live.scope.set({ items: [...unread, arrived].map((item) => ({ ...item, unread: false })) }, [
        "9200",
      ]);
      yield* nextPoll;

      assert.equal(meanwhile.has(arrived.id), true, "the arrival draws while the marks stand");
      assert.equal(planInboxOf(told().at(-1)).has(arrived.id), true);

      const stillUnread = told()
        .slice(toldBefore)
        .map((each) => unread.filter((item) => planInboxOf(each).get(item.id)?.unread).length);

      assert.deepEqual(
        stillUnread,
        [...stillUnread].sort((one, other) => other - one),
        "no mark is taken back",
      );
      assert.equal(stillUnread.at(-1), 0);
    }),
);

it.effect(
  "a plain reply the service answers with no transaction lands as the service answered its item in every inbox holding it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const { acts, sealScope, sealItems, live } = harness;
      sealScope(LIVE_ANSWERED);
      sealItems(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* harness.open;
      yield* settled;
      live.scope.set({ items: [ITEM_ROW], messages: [], files: [] });
      deliverItems(live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(harness.told, 1);
      yield* toldTimes(harness.accountItems, 1);
      const replied = (item: InboxItem) => JSON.stringify(item).includes(MESSAGE_ID);
      assert.deepEqual(bothHold(harness, replied), [false, false]);

      yield* acts.AGENTS_INBOX_MESSAGE({
        itemId: ITEM.id,
        text: "Push it after the tests pass.",
        clientKey: "reply-1",
      });
      yield* settled;
      assert.deepEqual(bothHold(harness, replied), [true, true]);
    }),
);

it.effect(
  "a plain reply the service answers with a transaction stands on its thread as the service answered it in every inbox holding it until each carries it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const { acts, sealScope, sealItems, live, commitIn } = harness;
      sealScope(LIVE_ANSWERED);
      sealItems(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* harness.open;
      yield* settled;
      // Each read is woken by a write once, so each hands a wait for the reply.
      live.scope.set({ items: [ITEM_ROW], messages: [], files: [] }, ["9100"]);
      live.items.set(
        {
          stamps: [stampOf(HELD_ITEM, TASK_ID)],
          items: [{ ...ITEM_ROW, ...HELD_ITEM }],
          messages: [],
          files: [],
        },
        ["9100"],
      );
      yield* toldTimes(harness.told, 1);
      yield* toldTimes(harness.accountItems, 1);
      const replied = (item: InboxItem) => JSON.stringify(item).includes(MESSAGE_ID);

      commitIn("9400");
      yield* acts.AGENTS_INBOX_MESSAGE({
        itemId: ITEM.id,
        text: "Push it after the tests pass.",
        clientKey: "reply-1",
      });
      yield* settled;

      assert.deepEqual(bothHold(harness, replied), [true, true]);
    }),
);

it.effect(
  "an answer the agent posts over before the service answers it is drawn once, where the service wrote it, never again under its key below the agent's post",
  () =>
    Effect.gen(function* () {
      const { acts, sealScope, live, commitIn, told, holdMessages } = yield* subject();
      sealScope(LIVE_ANSWERED);
      yield* acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* settled;
      const askId = "6f1c2a4e-1b9d-4c7e-9a52-3d8e0f4b7c11";
      const postId = "8d3e5f7a-2c4b-4d6e-8f1a-3b5c7d9e1f2a";

      const row = (id: string, at: number) => ({
        id,
        itemId: ITEM.id,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        userId: null,
        name: null,
        text: "Push to the release branch?",
        ask: null,
        answers: null,
        createdAt: at,
      });

      const ask = {
        ...row(askId, ITEM.postedAt),
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Push" }, { label: "Wait" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
      };

      const answers = { ask: askId, reply: INBOX_REPLY.CHOSE, choices: ["Push"] };
      live.scope.set(
        { items: [{ ...ITEM_ROW, openAskMessageId: askId }], messages: [ask], files: [] },
        ["9100"],
      );
      yield* toldTimes(told, 1);

      commitIn("9400");
      const answering = yield* Deferred.make<void>();
      holdMessages(Deferred.await(answering));

      const sending = yield* Effect.forkChild(
        acts.AGENTS_INBOX_MESSAGE({
          itemId: ITEM.id,
          text: "",
          clientKey: "answer-1",
          answers,
        }),
      );

      yield* settled;

      // The service took the answer and the agent posted after it, opening the item again, before the answer came back.
      const later = ITEM.updatedAt + 2_000;
      live.scope.set({
        items: [{ ...ITEM_ROW, revision: ITEM.revision + 1, updatedAt: later }],
        messages: [
          ask,
          {
            ...row(MESSAGE_ID, ITEM.updatedAt + 1_000),
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: "user-dana",
            name: "Dana",
            text: "",
            answers,
            clientKey: "answer-1",
          },
          { ...row(postId, later), text: "The fix is up for review." },
        ],
      });
      yield* nextPoll;
      const drawn = planInboxOf(told().at(-1)).get(ITEM.id);
      yield* Deferred.succeed(answering, undefined);
      yield* Fiber.join(sending);

      assert.deepEqual(
        drawn?.thread?.map((message) => message.id),
        [askId, MESSAGE_ID, postId],
      );
      assert.equal(drawn?.status, INBOX_STATUS.OPEN, "the agent's post waits on the reader");
    }),
);

it.effect(
  "a close drops its update from what waits across the account, its task counting one fewer as for a question, the moment it is asked, answers once the service takes it, and stands over the account's read until it carries it",
  () =>
    Effect.gen(function* () {
      const { acts, call, sealAccount, live, commitIn, accountInboxes } = yield* subject();
      sealAccount(LIVE_ANSWERED);
      yield* call(GATEWAY_METHOD.AGENTS_ACCOUNT_INBOX_FOLLOW);
      yield* settled;
      const plan = { taskId: TASK_ID, items: 1, toDo: 1, updatedAt: ITEM.updatedAt };
      const parts = { taskless: [], automations: [], failedRuns: [] };
      const update = { ...WAITING, asking: false };
      live.account.set({ ...parts, items: [update], tasks: [plan] }, ["9100"]);
      yield* toldTimes(accountInboxes, 1);

      /** What waits, and each task's count, as the account inbox was last told. */
      const waiting = () => {
        const told = accountInboxes().at(-1);
        assert.ok(isRecord(told) && Array.isArray(told.items) && Array.isArray(told.tasks));

        return {
          items: told.items.length,
          toDo: told.tasks.map((each) => (isRecord(each) ? each.toDo : undefined)),
        };
      };

      assert.deepEqual(waiting(), { items: 1, toDo: [1] });

      commitIn("9300");
      yield* acts.AGENTS_INBOX_CLOSE({
        itemId: ITEM.id,
        revision: ITEM.revision,
        clientKey: "close-1",
      });
      yield* settled;
      assert.deepEqual(waiting(), { items: 0, toDo: [0] });

      // The read answers once more from before the close, which still stands over it.
      live.account.set({ ...parts, items: [update], tasks: [{ ...plan, updatedAt: NOW }] });
      yield* nextPoll;
      assert.deepEqual(waiting(), { items: 0, toDo: [0] });

      live.account.set({ ...parts, items: [], tasks: [{ ...plan, toDo: 0 }] }, ["9300"]);
      yield* nextPoll;
      assert.deepEqual(waiting(), { items: 0, toDo: [0] });
    }),
);

it.effect(
  "an inbox write queued on disk by an older build under its Gateway method's name is laid back and sent on relaunch, a reminder under Snooze's",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool({ mintKey: () => "write-key", replayRefused: Effect.void });
      const { asked, queueable } = yield* subject({ pool });

      // Note that the names are spelled here, not read from the composer, because they are what a disk written before this build holds.
      const waiting = [
        {
          name: "agents.inboxAnswer",
          key: "k-1",
          input: {
            itemId: ITEM.id,
            revision: 2,
            reply: INBOX_REPLY.ACKNOWLEDGED,
            clientKey: "a-1",
          },
        },
        {
          name: "agents.inboxClose",
          key: "k-2",
          input: { itemId: ITEM.id, revision: 2, clientKey: "c-1" },
        },
        { name: "agents.inboxReadState", key: "k-3", input: { itemId: ITEM.id, unread: true } },
        { name: "agents.inboxSnooze", key: "k-4", input: { itemId: ITEM.id, until: 5_000 } },
        {
          name: "agents.inboxReadAll",
          key: "k-5",
          input: { workspaceId: WORKSPACE_ID, itemIds: [ITEM.id] },
        },
      ];

      yield* pool.requeue(waiting, queueable);
      yield* pool.resend;

      assert.deepEqual(
        asked.filter(
          (each) =>
            each.startsWith("answer:") || each.startsWith("close:") || each.startsWith("inbox-"),
        ),
        [
          `answer:${ITEM.id}:2:${INBOX_REPLY.ACKNOWLEDGED}:a-1`,
          `close:${ITEM.id}:2:c-1`,
          `inbox-unread:${ITEM.id}`,
          `inbox-remind:${ITEM.id}:5000`,
          `inbox-read-all:${WORKSPACE_ID}`,
        ],
      );
      assert.deepEqual(pool.queued(), []);
    }),
);

it.effect(
  "a rename, an archive, a change of model, and a switch of MCP servers each stand on the agent's row of the task list from the press, and a delete draws the agent gone before the service answers",
  () =>
    Effect.gen(function* () {
      const drawn: (readonly AgentSummary[])[] = [];
      const pool = yield* entityPool();

      const list = yield* taskListCollections({
        pool,
        draw: ({ taskAgents }) => void drawn.push(taskAgents),
        txWait: () => undefined,
        readAgain: () => Effect.succeed(undefined),
      });

      yield* list.answer({ tasks: [], agents: [{ ...agentListRow(TASK_ID, NOW), id: AGENT_ID }] });
      const answered = yield* Deferred.make<void>();
      const { acts, holdChanges } = yield* subject({ pool });
      holdChanges(Deferred.await(answered));
      const standing = () => drawn.at(-1)?.[0];

      const asked = yield* Effect.forkChild(
        Effect.all(
          [
            acts.AGENTS_RENAME({ agentId: AGENT_ID, title: "Sign-out button" }),
            acts.AGENTS_ARCHIVE({ agentId: AGENT_ID, archived: true }),
            acts.AGENTS_CHOOSE({
              agentId: AGENT_ID,
              model: "openai/gpt-6.1-sol",
              effort: "low",
            }),
            acts.AGENTS_SERVERS({ agentId: AGENT_ID, disabledServers: ["linear"] }),
          ],
          { concurrency: "unbounded" },
        ),
      );

      yield* settled;
      const pressed = standing();
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(asked);

      const held = yield* Deferred.make<void>();
      holdChanges(Deferred.await(held));
      const deleting = yield* Effect.forkChild(acts.AGENTS_DELETE({ agentId: AGENT_ID }));
      yield* settled;
      const deleted = standing();
      yield* Deferred.succeed(held, undefined);
      yield* Fiber.join(deleting);

      assert.deepEqual(
        [pressed?.title, pressed?.archivedAt, pressed?.model, pressed?.effort],
        ["Sign-out button", NOW, "openai/gpt-6.1-sol", "low"],
      );
      assert.deepEqual(pressed?.disabledServers, ["linear"]);
      assert.equal(deleted, undefined, "the delete is drawn while it is out");
    }),
);

it.effect(
  "a Start answers its agent once the task list carries the Start's transaction, so its tab finds the agent the list draws",
  () =>
    Effect.gen(function* () {
      const carried = yield* Deferred.make<void>();
      const waited: (string | undefined)[] = [];

      const { acts, startCommits } = yield* subject({
        listed: (txid) =>
          Effect.andThen(
            Effect.sync(() => waited.push(txid)),
            Deferred.await(carried),
          ),
      });

      startCommits("9104");

      const starting = yield* Effect.forkChild(
        acts.AGENTS_START({ taskId: TASK_ID, idempotencyKey: "press-1" }),
      );

      yield* settled;
      assert.equal(starting.pollUnsafe(), undefined, "no answer while the list is behind");

      yield* Deferred.succeed(carried, undefined);
      assert.deepEqual(waited, ["9104"]);
      assert.deepEqual(yield* Fiber.join(starting), {
        agent: { ...AGENT, status: AGENT_STATUS.STARTING },
        txid: "9104",
      });
    }),
);

it.effect(
  "a Start the service did not answer waits, its call held until it is sent again, and then answers its agent",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool({ mintKey: () => "start-key", replayRefused: Effect.void });
      const { acts, asked, leaveStartsUnanswered } = yield* subject({ pool });
      leaveStartsUnanswered(true);

      const starting = yield* Effect.forkChild(
        acts.AGENTS_START({ taskId: TASK_ID, idempotencyKey: "press-1" }),
      );

      yield* settled;
      const meanwhile = starting.pollUnsafe();
      const waiting = pool.queued().length;
      leaveStartsUnanswered(false);
      yield* pool.resend;

      assert.equal(meanwhile, undefined, "no answer while it waits");
      assert.equal(waiting, 1);
      assert.deepEqual(yield* Fiber.join(starting), {
        agent: { ...AGENT, status: AGENT_STATUS.STARTING },
      });
      assert.deepEqual(
        asked.filter((each) => each.startsWith("start:")),
        [`start:${TASK_ID}:press-1:default`, `start:${TASK_ID}:press-1:default`],
      );
      assert.deepEqual(pool.queued(), []);
    }),
);

/** A task of the account's settled long ago, whose items only a page of older items answers. */
const OLDER_TASK_ID = "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f70";

/** An item of that task closed forty days back and still unread, past the account's items' window. */
const OLDER_ITEM: InboxItem = {
  ...LIVE_ITEM,
  id: "7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e",
  key: "rename-flag",
  title: "Rename the flag?",
  needsReply: false,
  status: INBOX_STATUS.CLOSED,
  unread: true,
  updatedAt: ITEM.updatedAt - 40 * 86_400_000,
};

/** An item on no task, older still, which a second page answers under its agent. */
const OLDEST_ITEM: InboxItem = {
  ...OLDER_ITEM,
  id: "8c9d0e1f-2a3b-4c4d-9e5f-6a7b8c9d0e1f",
  key: "standup",
  title: "Skip standup?",
  updatedAt: OLDER_ITEM.updatedAt - 86_400_000,
};

/** The first page of older items: the item on the settled task, the task and its agent beside it, and a second page after it. */
const FIRST_OLDER_PAGE = {
  stamps: [stampOf(OLDER_ITEM, OLDER_TASK_ID)],
  items: [{ ...ITEM_ROW, ...OLDER_ITEM }],
  tasks: [planListRow(OLDER_TASK_ID, "Rename the flag")],
  agents: [agentListRow(OLDER_TASK_ID, 1_000)],
  next: "page-2",
} as const;

/** The ids of the older items the host last told, by the plan each is on and on no task by its agent. */
function olderIdsOf(told: readonly WireValue[]) {
  const last = told.at(-1);
  const rows = isRecord(last) && isRecord(last.rows) ? last.rows : undefined;

  const idsBy = (lists: WireValue | undefined) =>
    Object.fromEntries(
      Object.entries(isRecord(lists) ? lists : {}).map(([holder, items]) => [
        holder,
        (Array.isArray(items) ? items : []).map((item) => (isRecord(item) ? item.id : undefined)),
      ]),
    );

  return rows === undefined
    ? undefined
    : { tasks: idsBy(rows[INBOX_SCOPE_KIND.TASK]), agents: idsBy(rows.agents) };
}

/** Whether the older item the host last told is drawn unread. */
function olderUnread(told: readonly WireValue[], itemId: string): boolean | undefined {
  const last = told.at(-1);
  const rows = isRecord(last) && isRecord(last.rows) ? last.rows : undefined;
  const tasks = rows === undefined ? undefined : rows[INBOX_SCOPE_KIND.TASK];

  for (const items of Object.values(isRecord(tasks) ? tasks : {})) {
    for (const item of Array.isArray(items) ? items : []) {
      if (isRecord(item) && item.id === itemId) return item.unread === true;
    }
  }

  return undefined;
}

it.effect(
  "a page of older items is read into the session beside the account's items, the tasks and agents it stands on drawn into the task list, and answers only the page after it, the last none",
  () =>
    Effect.gen(function* () {
      const { open, acts, answerOlder, olderItems, coldDrawn, asked } = yield* subject();
      yield* open;
      answerOlder(undefined, FIRST_OLDER_PAGE);

      answerOlder("page-2", {
        stamps: [stampOf(OLDEST_ITEM, null)],
        items: [{ ...ITEM_ROW, ...OLDEST_ITEM }],
        agents: [{ ...agentListRow(OLDER_TASK_ID, 900), taskId: null }],
      });

      assert.deepEqual(yield* acts.AGENTS_INBOX_OLDER_PAGE({}), { next: "page-2" });
      assert.deepEqual(yield* acts.AGENTS_INBOX_OLDER_PAGE({ before: "page-2" }), {});

      assert.deepEqual(
        asked.filter((each) => each.startsWith("inbox-older:")),
        ["inbox-older:", "inbox-older:page-2"],
      );

      assert.deepEqual(
        coldDrawn.map((rows) => rows.tasks.map((task) => task.id)),
        [[OLDER_TASK_ID], []],
      );

      assert.deepEqual(olderIdsOf(olderItems()), {
        tasks: { [OLDER_TASK_ID]: [OLDER_ITEM.id] },
        agents: { [AGENT_ID]: [OLDEST_ITEM.id] },
      });
    }),
);

it.effect(
  "a page asked while the task list cannot draw its tasks, or that the service does not answer, answers unanswered and tells no older item",
  () =>
    Effect.gen(function* () {
      let readable = false;

      const { open, acts, answerOlder, olderItems, asked } = yield* subject({
        readableOutside: () => readable,
      });

      yield* open;
      answerOlder(undefined, FIRST_OLDER_PAGE);
      const unanswered = { failure: AGENT_CALL_FAILURE.UNANSWERED };

      assert.deepEqual(yield* acts.AGENTS_INBOX_OLDER_PAGE({}), unanswered);
      assert.deepEqual(
        asked.filter((each) => each.startsWith("inbox-older:")),
        [],
      );

      readable = true;
      assert.deepEqual(yield* acts.AGENTS_INBOX_OLDER_PAGE({ before: "unknown" }), unanswered);
      assert.deepEqual(olderItems(), []);
    }),
);

it.effect(
  "an older item the account's items come to carry, as one a write moved back into their window, is theirs alone, and a sign-out lets every older item go",
  () =>
    Effect.gen(function* () {
      const { open, reset, acts, answerOlder, olderItems, sealItems, live, accountItems } =
        yield* subject();

      sealItems(LIVE_ANSWERED);
      yield* open;
      yield* settled;
      answerOlder(undefined, FIRST_OLDER_PAGE);
      yield* acts.AGENTS_INBOX_OLDER_PAGE({});

      const reopened = { ...OLDER_ITEM, status: INBOX_STATUS.OPEN, updatedAt: ITEM.updatedAt };
      deliverItems(live, [stampOf(reopened, OLDER_TASK_ID)], [reopened]);
      yield* toldTimes(accountItems, 1);
      assert.deepEqual(olderIdsOf(olderItems()), { tasks: {}, agents: {} });

      yield* acts.AGENTS_INBOX_OLDER_PAGE({});
      yield* reset;
      assert.deepEqual(olderItems().at(-1), {});
    }),
);

it.effect(
  "where the account's database keeps the Inbox kind, a mark on an older item draws over it at once and stands once the service takes it, and the kept Inbox never holds the older item",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-older-kept-");
      const launch = yield* keptLaunch(root);
      launch.sealItems(LIVE_ANSWERED);
      yield* launch.open;
      yield* settled;
      deliverItems(launch.live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
      yield* toldTimes(launch.accountItems, 1);
      launch.answerOlder(undefined, FIRST_OLDER_PAGE);
      yield* launch.acts.AGENTS_INBOX_OLDER_PAGE({});
      assert.equal(olderUnread(launch.olderItems(), OLDER_ITEM.id), true);

      launch.answerMarks(false);
      yield* launch.acts.AGENTS_INBOX_READ_STATE({ itemId: OLDER_ITEM.id, unread: false });
      yield* settled;
      const drawn = olderUnread(launch.olderItems(), OLDER_ITEM.id);

      launch.answerMarks(true);
      yield* launch.pool.resend;
      yield* settled;

      assert.equal(drawn, false, "drawn read the moment it is asked");
      assert.equal(olderUnread(launch.olderItems(), OLDER_ITEM.id), false);
      assert.deepEqual(launch.pool.queued(), []);
      assert.deepEqual(yield* keptItemIds(launch.pool), [HELD_ITEM.id]);
    }).pipe(Effect.provide(keptPlatform)),
);

/** What the host last told each place's search found: the words, and the ids found by the plan each is on, by the place. */
function foundIdsOf(told: readonly WireValue[]) {
  const last = told.at(-1);

  return Object.fromEntries(
    Object.entries(isRecord(last) ? last : {}).map(([place, read]) => {
      const rows = isRecord(read) && isRecord(read.rows) ? read.rows : {};
      const items = isRecord(rows.items) ? rows.items[INBOX_SCOPE_KIND.TASK] : undefined;

      return [
        place,
        {
          query: rows.query,
          ids: olderIdsOf([{ rows: { [INBOX_SCOPE_KIND.TASK]: items ?? {} } }])?.tasks,
        },
      ];
    }),
  );
}

it.effect(
  "a place's newer words wait for its search out, and only the latest are asked once it answers, while another place asks beside it; the words they replaced answer replaced, and are drawn nowhere",
  () =>
    Effect.gen(function* () {
      const { open, reset, acts, answerSearch, foundItems, coldDrawn, asked } = yield* subject();
      yield* open;
      const held = yield* Deferred.make<void>();
      answerSearch("ce", FIRST_OLDER_PAGE, Deferred.await(held));

      answerSearch("cents", {
        stamps: [stampOf(OLDEST_ITEM, OLDER_TASK_ID)],
        items: [{ ...ITEM_ROW, ...OLDEST_ITEM }],
      });

      answerSearch("flag", FIRST_OLDER_PAGE);

      const inInbox = (query: string) =>
        acts.AGENTS_INBOX_SEARCH({ place: INBOX_SEARCH_PLACE.INBOX, query });

      const out = yield* Effect.forkChild(inInbox("ce"));
      yield* settled;
      const between = yield* Effect.forkChild(inInbox("cen"));
      yield* settled;
      const latest = yield* Effect.forkChild(inInbox("cents"));
      yield* settled;

      assert.deepEqual(yield* Fiber.join(between), { replaced: true });

      assert.deepEqual(
        yield* acts.AGENTS_INBOX_SEARCH({ place: INBOX_SEARCH_PLACE.EVERYTHING, query: "flag" }),
        {},
      );

      const searched = () => asked.filter((each) => each.startsWith("inbox-search:"));
      assert.deepEqual(searched(), ["inbox-search:ce", "inbox-search:flag"]);

      yield* Deferred.succeed(held, undefined);
      assert.deepEqual(yield* Fiber.join(out), { replaced: true });
      assert.deepEqual(yield* Fiber.join(latest), {});
      assert.deepEqual(searched(), ["inbox-search:ce", "inbox-search:flag", "inbox-search:cents"]);

      assert.deepEqual(foundIdsOf(foundItems()), {
        [INBOX_SEARCH_PLACE.INBOX]: { query: "cents", ids: { [OLDER_TASK_ID]: [OLDEST_ITEM.id] } },
        [INBOX_SEARCH_PLACE.EVERYTHING]: {
          query: "flag",
          ids: { [OLDER_TASK_ID]: [OLDER_ITEM.id] },
        },
      });

      // Note that the replaced words' answer drew neither its items nor its tasks.
      assert.ok(
        foundItems().every((told) => foundIdsOf([told])[INBOX_SEARCH_PLACE.INBOX]?.query !== "ce"),
      );
      assert.equal(coldDrawn.length, 2);

      // The Inbox's words cleared let its found items go, and a sign-out every place's.
      assert.deepEqual(yield* acts.AGENTS_INBOX_SEARCH({ place: INBOX_SEARCH_PLACE.INBOX }), {});
      assert.deepEqual(Object.keys(foundIdsOf(foundItems())), [INBOX_SEARCH_PLACE.EVERYTHING]);
      yield* reset;
      assert.deepEqual(foundItems().at(-1), {});
    }),
);

it.effect(
  "a relaunch lays the models the last launch kept as a picker holds them, marked kept, before the service answers, and each answer the service gives replaces them and is kept, one while the picker still holds them among them",
  () =>
    Effect.gen(function* () {
      const claude: CatalogModel = {
        id: "anthropic/claude-opus-5.5",
        name: "Claude Opus 5.5",
        provider: MODEL_PROVIDER.ANTHROPIC,
        efforts: ["high"],
      };

      const gpt: CatalogModel = {
        id: "openai/gpt-6.1-sol",
        name: "GPT-6.1 Sol",
        provider: MODEL_PROVIDER.OPENAI,
        efforts: ["high"],
      };

      // The settings store's side, which outlives each launch, as a map by the account.
      const store = new Map<string, ModelsAnswer>();

      const keptModels: KeptModels = {
        loaded: (userId) => Effect.sync(() => store.get(userId)),
        keep: (userId, answer) => Effect.sync(() => void store.set(userId, answer)),
        forget: (userId) => Effect.sync(() => void store.delete(userId)),
      };

      const first = yield* subject({ keptModels });
      first.answerKeys([KEPT], [claude]);
      yield* first.open;
      yield* first.acts.AGENTS_MODELS_FOLLOW.hold(undefined);
      yield* settled;
      yield* TestClock.adjust("10 seconds");
      assert.deepEqual(store.get("user-dana"), { models: [claude] });

      // The next launch's service answers once let, offering another model.
      const relaunched = yield* subject({ keptModels });
      const answers = yield* Deferred.make<void>();
      relaunched.holdModels(Deferred.await(answers));
      relaunched.answerKeys([KEPT], [gpt]);
      yield* relaunched.open;
      yield* relaunched.acts.AGENTS_MODELS_FOLLOW.hold(undefined);
      yield* settled;
      assert.deepEqual(relaunched.models().at(-1), {
        "user-dana": { rows: { models: [claude] }, kept: true },
      });

      yield* Deferred.succeed(answers, undefined);
      yield* settled;
      assert.deepEqual(relaunched.models().at(-1), { "user-dana": { rows: { models: [gpt] } } });
      yield* TestClock.adjust("10 seconds");
      assert.deepEqual(store.get("user-dana"), { models: [gpt] });

      // Note that a refresh while the picker still holds them, as a window coming forward asks, is kept too, so a model the service took away stays away after a reload.
      relaunched.answerKeys([KEPT], [claude]);
      yield* relaunched.focus.raise;
      yield* settled;
      yield* TestClock.adjust("10 seconds");
      assert.deepEqual(store.get("user-dana"), { models: [claude] });

      // Note that a second tab keeping to the same store, as the web's tabs share the settings file, never lays an answer it read earlier over one this tab read after it, neither as its answers are kept nor as it lets them go.
      yield* relaunched.focus.raise;
      yield* settled;
      yield* TestClock.adjust("3 seconds");
      const tab = yield* subject({ keptModels });
      tab.answerKeys([KEPT], [claude]);
      yield* tab.open;
      const tabHolds = yield* Scope.make();
      yield* tab.acts.AGENTS_MODELS_FOLLOW.hold(undefined).pipe(Scope.provide(tabHolds));
      yield* settled;
      yield* TestClock.adjust("2 seconds");
      relaunched.answerKeys([KEPT], [gpt]);
      yield* relaunched.focus.raise;
      yield* settled;
      yield* TestClock.adjust("30 seconds");
      assert.deepEqual(store.get("user-dana"), { models: [gpt] });
      yield* Scope.close(tabHolds, Exit.void);
      yield* settled;
      assert.deepEqual(store.get("user-dana"), { models: [gpt] });
    }),
);

it.effect(
  "an agent's transcript kept before a relaunch, of an agent rewound once before either launch, stays drawn as it stood under a newest page that meets it",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const stepsOf = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        opened(harness)?.rows?.messages.map((message) => Number(message.id.slice(2, -2)));

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      // The agent was rewound once, long before this launch: every page says so.
      before.pageNewest({ ...stepsPage(50, 1), rewound: 1 });
      before.pageNow({ ...pageNow("50:0", { holds: false }), rewound: 1 });
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest(OFFLINE);
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      const drawn = stepsOf(after);
      assert.deepEqual(drawn, seqs(50, 1).toReversed());

      // Two messages on, no rewind since.
      const page = { ...stepsPage(52, 3, "2"), rewound: 1 };
      after.pageNewest(page);
      after.pageNow({ ...pageNow(page.cursor, { holds: false }), rewound: 1 });
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      assertHeldStill(drawn?.toReversed(), stepsOf(after)?.toReversed());
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an agent's transcript kept before a relaunch under a newest page more than a page past it can still be read back past the oldest message kept",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      // Fifty messages older than the window stand below "50".
      before.pageNewest(stepsPage(100, 51, "50"));
      before.pageNow(pageNow("100:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest(stepsPage(219, 170, "169"));
      after.pageNow(pageNow("219:0", { holds: false }));
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      assert.deepEqual(opened(after)?.rows?.gaps, [{ before: "169", below: "m-100:0" }]);
      // Note that messages 1 to 50 stand below the oldest kept, so the window must name somewhere to read them.
      assert.notEqual(opened(after)?.rows?.before, undefined, "the window can read older than 51");
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a line withdrawn while a Manager's transcript is open, which counts its rewind up and drops no message, leaves every drawn message where it stood",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, pageNow: script, pageNewest, live } = yield* subject();

      const stepsOf = () =>
        held()
          .at(-1)
          ?.messages.map((message) => Number(message.id.slice(2, -2)));

      sealTranscript(LIVE_ANSWERED);
      pageNewest(stepsPage(60, 1));
      script(pageNow("60:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 60);
      yield* settled;
      const drawn = stepsOf();
      assert.deepEqual(drawn, seqs(60, 1).toReversed());

      // A lost line is handed again and moved to the end (`markLineWithdrawn`): the rewind counts up, no message is dropped.
      const page = { ...stepsPage(61, 12, "11"), rewound: 1 };
      pageNewest(page);
      script({ ...pageNow("61:0", { holds: true }), rewound: 1 });
      transcriptRows(live, 61, 2);
      yield* nextPoll;
      assertHeldStill(drawn?.toReversed(), stepsOf()?.toReversed());
    }),
);

it.effect(
  "a lost line handed again while an agent's transcript is open, which the service moves to the end under its own id, moves there and back as the service moves it, every other drawn message standing where it stood",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, pageNow: script, pageNewest, live } = yield* subject();

      const stepsOf = () =>
        held()
          .at(-1)
          ?.messages.map((message) => Number(message.id.slice(2, -2)));

      sealTranscript(LIVE_ANSWERED);
      pageNewest(stepsPage(60, 1));
      script(pageNow("60:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 60);
      yield* settled;
      const drawn = stepsOf();
      assert.deepEqual(drawn, seqs(60, 1).toReversed());

      // `claimResend` moves line 30 to the end of the conversation under its own id, and `markLineWithdrawn` counts the rewind up.
      const inPlace = stepsPage(60, 11, "10");
      const line = inPlace.messages.find((message) => message.id === "m-30:0");
      assert.ok(line !== undefined);
      const moved = [Number(line.id.slice(2, -2))];

      pageNewest({
        ...inPlace,
        cursor: "61:1",
        messages: [...inPlace.messages.filter((message) => message !== line), line],
        rewound: 1,
      });
      script({ ...pageNow("61:1", { holds: true }), rewound: 1 });
      transcriptRows(live, 61, 2);
      yield* nextPoll;
      const resent = stepsOf();
      assertHeldStill(drawn?.toReversed(), resent?.toReversed(), moved);
      assert.equal(resent?.at(-1), 30, "the line stands where the service moved it");

      // A failed hand-over puts it back where it stood (`recordedLine`), and the rewind counts up again.
      pageNewest({ ...inPlace, cursor: "61:2", rewound: 2 });
      script({ ...pageNow("61:2", { holds: true }), rewound: 2 });
      transcriptRows(live, 62, 3);
      yield* nextPoll;
      assertHeldStill(resent?.toReversed(), stepsOf()?.toReversed(), moved);
      assert.deepEqual(stepsOf(), drawn, "the line stands back where it was drawn");
    }),
);

it.effect(
  "a page of the rows moved past the cursor that carries the message under a gap, amended, leaves the gap open, since it reads nothing between",
  () =>
    Effect.gen(function* () {
      const { acts, held, sealTranscript, pageNow: script, pageNewest, live } = yield* subject();

      const stepsOf = () =>
        held()
          .at(-1)
          ?.messages.map((message) => Number(message.id.slice(2, -2)));

      sealTranscript(LIVE_ANSWERED);
      pageNewest(stepsPage(60, 11, "10"));
      script(pageNow("60:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 60);
      yield* settled;

      // A rewind reads the newest page again, which stands past every message held, so those between are a gap.
      pageNewest({ ...stepsPage(200, 151, "150"), rewound: 1 });
      script({ ...pageNow("200:0", { holds: true }), rewound: 1 });
      transcriptRows(live, 200, 2);
      yield* nextPoll;
      assert.deepEqual(held().at(-1)?.gaps, [{ before: "150", below: "m-60:0" }]);

      // The message under the gap is amended, and the rows moved past the cursor carry it alone.
      const amended = {
        id: "m-60:0",
        role: "assistant" as const,
        parts: [{ type: "text" as const, text: "Step 60, amended." }],
      };

      script({ ...pageNow("200:1", { holds: true }), messages: [amended], rewound: 1 });
      transcriptRows(live, 201, 3);
      yield* nextPoll;
      assert.deepEqual(
        held()
          .at(-1)
          ?.messages.find((message) => message.id === amended.id),
        amended,
      );
      assert.deepEqual(held().at(-1)?.gaps, [{ before: "150", below: "m-60:0" }]);
      assert.deepEqual(stepsOf(), [...seqs(60, 11).toReversed(), ...seqs(200, 151).toReversed()]);
    }),
);

it.effect(
  "where the windows draw no gap, a newest page standing past what a Manager's chat or an agent's transcript holds replaces it, as before gaps, so no message goes unread between those drawn",
  () =>
    Effect.gen(function* () {
      const {
        acts,
        live,
        managerChats,
        held,
        sealTranscript,
        pageNow: script,
        pageNewest,
      } = yield* subject({ drawsGaps: false });

      const chat = () => managerChats().at(-1)?.[AGENT_ID]?.rows;

      live.managerChat.set({ messages: chatRows(200, 150) });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      live.managerChat.set({ messages: chatRows(400, 350) });
      yield* nextPoll;
      assert.deepEqual(
        chat()?.messages.map((message) => message.seq),
        seqs(400, 351),
      );
      assert.equal(chat()?.before, 351);
      assert.equal(chat()?.gaps, undefined);

      const stepsOf = () =>
        held()
          .at(-1)
          ?.messages.map((message) => Number(message.id.slice(2, -2)));

      sealTranscript(LIVE_ANSWERED);
      pageNewest(stepsPage(60, 11, "10"));
      script(pageNow("60:0", { holds: true }));
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      transcriptRows(live, 60);
      yield* settled;

      pageNewest({ ...stepsPage(200, 151, "150"), rewound: 1 });
      script({ ...pageNow("200:0", { holds: true }), rewound: 1 });
      transcriptRows(live, 200, 2);
      yield* nextPoll;
      assert.deepEqual(stepsOf(), seqs(200, 151).toReversed());
      assert.equal(held().at(-1)?.before, "150");
      assert.equal(held().at(-1)?.gaps, undefined);
    }),
);

it.effect(
  "a gap's page lets go of the messages held under the gap that it no longer carries, as a rewind elsewhere dropped them, every other message standing",
  () =>
    Effect.gen(function* () {
      const { acts, live, managerChats } = yield* subject();

      const held = () =>
        managerChats()
          .at(-1)
          ?.[AGENT_ID]?.rows?.messages.map((message) => message.seq);

      live.managerChat.set({ messages: chatRows(60, 10) });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;

      // Another device rewinds the chat to message 40, dropping 41 to 60, and fifty messages are written after it.
      live.managerChat.set({ messages: chatRows(111, 61) });
      yield* nextPoll;
      assert.deepEqual(managerChats().at(-1)?.[AGENT_ID]?.rows?.gaps, [{ above: 62, below: 60 }]);

      live.managerChatOlder.set({ messages: [...chatRows(61, 61), ...chatRows(40, 1)] });
      yield* acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 62 });
      assert.deepEqual(held(), [...seqs(111, 61), ...seqs(40, 11)]);
      assert.equal(managerChats().at(-1)?.[AGENT_ID]?.rows?.gaps, undefined);
    }),
);

it.effect(
  "a Manager's chat carries the asks its read answers beside its messages, each on the message it stands on, and keeps one on a message held as a newer page lands without it",
  () =>
    Effect.gen(function* () {
      const { acts, live, managerChats } = yield* subject();

      const asked = () =>
        managerChats()
          .at(-1)
          ?.[AGENT_ID]?.rows?.asks?.map((item) => item.key);

      const ask = { ...ITEM_ROW, agentId: AGENT_ID, key: "m3" };

      live.managerChat.set({
        messages: chatRows(3, 1),
        askItems: [ask],
        askMessages: [],
        askFiles: [],
      });
      yield* acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      assert.deepEqual(asked(), ["m3"], "the ask arrives with its message");

      live.managerChat.set({
        messages: chatRows(4, 2),
        askItems: [],
        askMessages: [],
        askFiles: [],
      });
      yield* nextPoll;
      assert.deepEqual(asked(), ["m3"], "it stays on its message, still held");
    }),
);
