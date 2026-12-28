import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { AgentBoot } from "@repo/features/agent-boot";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND, PULL_REQUEST_PART } from "@repo/features/agent-view";
import type { ConversationPaging } from "@repo/features/agent-wire";
import {
  AGENT_BOUNDS,
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentStatus,
  CONTEXT_WINDOW,
  CONVERSATION_ENTRY,
  CONVERSATION_PAGE,
  type ConversationEntry,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { FEED_NEED, FEED_NEED_WORDS, managerThreadReason } from "@repo/features/inbox-feed-model";
import { INBOX_ITEMS_READ } from "@repo/features/inbox-live";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  type InboxAskStatus,
  type InboxItem,
} from "@repo/features/inbox-wire";
import {
  LIVE_POLL_URL,
  LIVE_READ,
  type SealedLiveQueryWire,
  type TranscriptNowAnswer,
} from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_REACTION } from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_PAGE } from "@repo/features/manager-threads-live";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  type MessageSearchHit,
} from "@repo/features/message-search-live";
import { MANAGER_THREAD_ROWS_READ } from "@repo/features/messages-live";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import type {
  RepositoryOverviewConversationAnswerView,
  RepositoryPullRequestParams,
} from "@repo/features/pull-request-view";
import { REPOSITORY_PULL_REQUEST_CALL_FAILURE } from "@repo/features/pull-request-view";
import {
  FILE_VIEWED_STATE,
  type FileViewedState,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { taskSummaryOf } from "@repo/features/task-list-live";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  type EntityPool,
  entityPool,
  ephemeral,
  NOT_KEPT,
  QUEUED_ON_RESET,
  ROWS_IN_COLLECTION,
} from "@repo/sync";
import { isRecord, isWireArray, type WireRecord, type WireValue } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import {
  Array as Arr,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Latch,
  Layer,
  Predicate,
  Queue,
  Schema,
  Scope,
  Stream,
} from "effect";
import { TestClock } from "effect/testing";
import { afterEach, expect, vi } from "vitest";
import {
  type AppAgentFollowers,
  type AppManagerThreads,
  type AppTranscript,
  LIVE_SEAL_ERROR,
  OWN_TRANSCRIPT,
} from "./app-state.js";
import type { AgentsComposer } from "./compose-agents.js";
import { REACHES_ALL } from "./held-kept.js";
import { INBOX_KEEPING, INBOX_THREAD, type InboxKeeping } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import { threadsLaid } from "./inbox-threads-laid.js";
import { KEPT_LIST } from "./kept-lists.js";
import type { KeptWords } from "./kept-words.js";
import { localCopy } from "./local-copy.js";
import { KEPT_KINDS, LocalDatabaseDriver, openLocalDatabase } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { type DrawnManagerThread, managerThreadsPool } from "./manager-threads-pool.js";
import { messagesPool } from "./messages-pool.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { heldPoolRows } from "./pool-rows-read.js";
import { AGENT as AGENT_KIND } from "./task-list-collections.js";
import {
  AGENT,
  AGENT_ID,
  FOLLOWED,
  heldInMemory,
  ITEM,
  type ItemsLive,
  LIVE_ANSWERED,
  NOW,
  nextPoll,
  OFFLINE,
  settled,
  subject,
  TASK_ID,
  type TranscriptLive,
  WORKSPACE_ID,
} from "./testing/agents-subject.js";
import { localPlatform, localStore } from "./testing/local-store.js";
import { memoryKept } from "./testing/memory-kept.js";
import { messageRow } from "./testing/message-row.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";
import { transcriptRead, windowRow } from "./testing/transcript-read.js";
import { TURN, turnsPool } from "./turns-pool.js";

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

function newestPage(cursor: string, text: string, before?: string): AgentNewestAnswer {
  return {
    messages: [{ id: `m-${cursor}`, role: "assistant", parts: [{ type: "text", text }] }],
    cursor,
    status: AGENT_STATUS.RUNNING,
    title: "Invites",
    ...(before === undefined ? undefined : { before }),
  };
}

const QUEUED_ID = "4e2d6c8a-1f3b-4a5c-9d7e-8b0a2c4e6f13";

function queueOf(text: string, revision: number) {
  return { messages: [{ id: QUEUED_ID, text, queuedBy: "user-dana" }], revision };
}

function queuedTexts(held: () => readonly (AppTranscript | undefined)[]) {
  return held()
    .at(-1)
    ?.word?.queue?.messages.map((message) => message.text);
}

const EDITED = {
  agentId: AGENT_ID,
  change: { change: QUEUE_CHANGE.EDIT, messageId: QUEUED_ID, text: "Run the tests and fix them" },
};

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

afterEach(() => {
  vi.restoreAllMocks();
});

const SENT_KEY = "a3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

const SENT = { agentId: AGENT_ID, text: "Deploy to staging", clientKey: SENT_KEY };

const FOLLOWERS = { workspaceId: WORKSPACE_ID, agentId: AGENT_ID };

const OWNER = { userId: "user-owner", owner: true, machines: true };

const READER = { userId: "user-dana", owner: false, machines: false };

function followersIn(told: WireValue | undefined): AppAgentFollowers[string][string] | undefined {
  // SAFETY: the held followers are the host's own, told as built.
  return (told as AppAgentFollowers | undefined)?.[WORKSPACE_ID]?.[AGENT_ID];
}

function heldItemTold(accountItems: () => readonly unknown[]): InboxItem | undefined {
  // SAFETY: the account's items are told as wire values.
  const account = accountItems().at(-1) as WireValue | undefined;

  const tasks =
    isRecord(account) && isRecord(account.rows) ? account.rows[INBOX_SCOPE_KIND.TASK] : undefined;

  const items = isRecord(tasks) ? tasks[TASK_ID] : undefined;

  // SAFETY: a telling's items are inbox items, as the window is told them.
  return isWireArray(items) ? (items[0] as InboxItem | undefined) : undefined;
}

function heldThreadTold(accountItems: () => readonly unknown[]): readonly string[] | undefined {
  return heldItemTold(accountItems)?.thread?.map((message) => message.id);
}

it.effect(
  "a reply, answered as the new message alone, is laid over the thread held, which stands whole and in order",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;

      const ids = [
        "1a2b3c4d-0001-4e5f-8a9b-0c1d2e3f4a5b",
        "1a2b3c4d-0002-4e5f-8a9b-0c1d2e3f4a5b",
        "1a2b3c4d-0003-4e5f-8a9b-0c1d2e3f4a5b",
        "1a2b3c4d-0004-4e5f-8a9b-0c1d2e3f4a5b",
      ];

      const thread = (item: InboxItem, count: number) => ({
        stamps: [stampOf(item, TASK_ID, { messages: count })],
        items: [{ ...ITEM_ROW, ...item }],
        messages: ids.slice(0, count).map((id, at) => messageRowOf(item, id, at + 1)),
        files: [],
      });

      harness.live.items.set(thread(HELD_ITEM, 3));
      yield* toldTimes(harness.accountItems, 1);
      assert.deepEqual(heldThreadTold(harness.accountItems), ids.slice(0, 3));

      harness.live.items.set(thread({ ...HELD_ITEM, updatedAt: HELD_ITEM.updatedAt + 1 }, 4));
      yield* nextPoll;

      assert.ok(harness.itemsPaged.at(-1), "the reply was asked with its threads paged");
      assert.deepEqual(heldThreadTold(harness.accountItems), ids);
    }),
);

it.effect(
  "a plain reply to a notice draws it acknowledged, read, and moved while the service has not answered, as the service writes it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      const notice: InboxItem = { ...ITEM, needsReply: false, unread: true };
      deliverItems(harness.live, [stampOf(notice, TASK_ID)], [notice]);
      yield* toldTimes(harness.accountItems, 1);

      const answered = yield* Deferred.make<void>();
      harness.holdMessages(Deferred.await(answered));

      yield* Effect.forkChild(
        harness.acts.AGENTS_INBOX_MESSAGE({
          itemId: notice.id,
          text: "Thanks.",
          revision: notice.revision,
          clientKey: SENT_KEY,
        }),
      );
      yield* settled;

      const told = heldItemTold(harness.accountItems);
      assert.deepEqual(
        { status: told?.status, unread: told?.unread, updatedAt: told?.updatedAt },
        { status: INBOX_STATUS.ANSWERED, unread: false, updatedAt: NOW },
      );
    }),
);

it.effect(
  "the account's items read draws its settled boundary once and sends it back on every read after",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.answerSettledSince(NOW);
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* toldTimes(harness.accountItems, 1);

      assert.deepEqual(harness.settledFromAsked.slice(0, 2), [undefined, String(NOW)]);
    }),
);

it.effect(
  "an older page asked while the account's items read is out waits for its settled boundary, and one asked while it fails or as the account signs out answers unanswered",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const answered = yield* Deferred.make<void>();
      harness.answerOlder(undefined, olderPage([RENAME_ITEM]));
      harness.sealItems(LIVE_ANSWERED);
      harness.gateItems(Deferred.await(answered));
      yield* harness.open;
      yield* settled;
      const paged = yield* Effect.forkChild(harness.acts.AGENTS_INBOX_OLDER_PAGE({}));
      yield* settled;
      const olderAsked = () => harness.asked.filter((each) => each.startsWith("inbox-older:"));
      assert.deepEqual(olderAsked(), []);

      yield* Deferred.succeed(answered, undefined);
      assert.deepEqual(yield* Fiber.join(paged), {});
      assert.deepEqual(olderAsked(), ["inbox-older:"]);

      const failing = yield* subject();
      failing.answerOlder(undefined, olderPage([RENAME_ITEM]));
      yield* failing.open;
      yield* settled;
      assert.ok("failure" in (yield* failing.acts.AGENTS_INBOX_OLDER_PAGE({})));

      const leaving = yield* subject();
      leaving.answerOlder(undefined, olderPage([RENAME_ITEM]));
      leaving.sealItems(LIVE_ANSWERED);
      leaving.gateItems(Effect.never);
      yield* leaving.open;
      yield* settled;
      const waiting = yield* Effect.forkChild(leaving.acts.AGENTS_INBOX_OLDER_PAGE({}));
      yield* settled;
      yield* leaving.reset;
      assert.ok("failure" in (yield* Fiber.join(waiting)));
      assert.ok("failure" in (yield* leaving.acts.AGENTS_INBOX_OLDER_PAGE({})));
    }),
);

it.effect(
  "a message search asked while another is out answers the one it replaced as replaced, and itself with its hits",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const released = yield* Deferred.make<void>();
      const hit = messageHit("Plorvex check passed.");
      harness.answerMessageSearch("plor", [hit], Deferred.await(released));
      harness.answerMessageSearch("plorvex", [hit]);
      yield* harness.open;
      yield* settled;

      const first = yield* Effect.forkChild(harness.acts.AGENTS_MESSAGE_SEARCH({ query: "plor" }));
      yield* settled;
      const second = yield* Effect.forkChild(harness.acts.AGENTS_MESSAGE_SEARCH({ query: "plo" }));
      yield* settled;

      const third = yield* Effect.forkChild(
        harness.acts.AGENTS_MESSAGE_SEARCH({ query: "plorvex" }),
      );

      assert.deepEqual(yield* Fiber.join(second), { replaced: true });

      yield* Deferred.succeed(released, undefined);
      assert.deepEqual(yield* Fiber.join(first), { replaced: true });
      assert.deepEqual(yield* Fiber.join(third), { hits: [hit] });
      assert.deepEqual(
        harness.asked.filter((each) => each.startsWith("message-search:")),
        ["message-search:plor", "message-search:plorvex"],
      );
    }),
);

it.effect(
  "an Inbox search typed again after another replaced it answers its first ask as replaced, and searches again",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const released = yield* Deferred.make<void>();
      harness.answerSearch("plor", olderPage([RENAME_ITEM]), Deferred.await(released));
      yield* harness.open;
      yield* settled;

      const search = (query: string) =>
        Effect.forkChild(
          harness.acts.AGENTS_INBOX_SEARCH({ place: INBOX_SEARCH_PLACE.INBOX, query }),
        );

      const first = yield* search("plor");
      yield* settled;
      const second = yield* search("plorvex");
      yield* settled;
      const third = yield* search("plor");
      yield* settled;
      yield* Deferred.succeed(released, undefined);

      assert.deepEqual(yield* Fiber.join(first), { replaced: true });
      assert.deepEqual(yield* Fiber.join(second), { replaced: true });
      assert.deepEqual(yield* Fiber.join(third), {});
      assert.deepEqual(
        harness.asked.filter((each) => each.startsWith("inbox-search:")),
        ["inbox-search:plor", "inbox-search:plor"],
      );
    }),
);

it.effect(
  "an Inbox reply the service never answered waits in the outbox with its item drawn answered, and a read state marked after it is sent behind it as the outbox drains",
  () =>
    Effect.gen(function* () {
      let minted = 0;

      const pool = yield* entityPool({
        mintKey: () => {
          minted += 1;

          return `write-${minted}`;
        },
        replayRefused: Effect.void,
      });

      const harness = yield* subject({ pool, messagesOn: () => true });
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      const notice: InboxItem = { ...ITEM, needsReply: false, unread: true };
      deliverItems(harness.live, [stampOf(notice, TASK_ID)], [notice]);
      yield* toldTimes(harness.accountItems, 1);

      harness.leaveWritesUnanswered(true);

      const reply = yield* Effect.forkChild(
        harness.acts.AGENTS_INBOX_MESSAGE({
          itemId: notice.id,
          text: "Thanks.",
          revision: notice.revision,
          clientKey: SENT_KEY,
        }),
      );

      yield* settled;
      assert.equal(pool.queued().length, 1);
      assert.equal(heldItemTold(harness.accountItems)?.status, INBOX_STATUS.ANSWERED);

      const marked = yield* Effect.forkChild(
        harness.acts.AGENTS_INBOX_READ_STATE({ itemId: notice.id, unread: true }),
      );

      yield* settled;
      assert.equal(pool.queued().length, 2);

      const itemWrites = (from: number) =>
        harness.asked
          .slice(from)
          .filter((each) => each.startsWith("inbox-message:") || each.startsWith("inbox-unread:"));

      assert.deepEqual(
        itemWrites(0).filter((each) => each.startsWith("inbox-unread:")),
        [],
        "nothing goes out ahead of the reply",
      );
      const drained = harness.asked.length;

      harness.leaveWritesUnanswered(false);
      yield* pool.resend;
      yield* Fiber.join(reply);
      yield* Fiber.join(marked);

      assert.deepEqual(itemWrites(drained), [
        `inbox-message:${notice.id}:Thanks.::${SENT_KEY}`,
        `inbox-unread:${notice.id}`,
      ]);
      assert.deepEqual(pool.queued(), []);
    }),
);

it.effect(
  "handing an Inbox item to Chief of Staff sends its revision and key, and draws it settled with Chief of Staff",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* toldTimes(harness.accountItems, 1);

      const answer = yield* harness.acts.AGENTS_INBOX_HAND_OFF({
        itemId: ITEM.id,
        revision: ITEM.revision,
        clientKey: "h-1",
      });

      yield* settled;
      expect("failure" in answer ? undefined : answer.taken).toBe(true);
      expect(harness.asked.filter((each) => each.startsWith("hand-off:"))).toEqual([
        `hand-off:${ITEM.id}:${ITEM.revision}:h-1`,
      ]);
      expect(heldItemTold(harness.accountItems)).toMatchObject({
        status: INBOX_STATUS.CLOSED,
        closedReason: INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF,
      });
    }),
);

function followersTold(told: readonly WireValue[]): AppAgentFollowers[string][string] | undefined {
  return followersIn(told.at(-1));
}

it.effect(
  "a follow draws the reader among a Manager's held followers at once, and a refusal takes it back",
  () =>
    Effect.gen(function* () {
      const { acts, answerFollow, followers, live } = yield* subject();
      live.followers.set({ owner: [{ userId: OWNER.userId, startedAt: 1 }], followers: [] });
      yield* acts.AGENTS_FOLLOWERS_FOLLOW.hold(FOLLOWERS);
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER] });

      const refused = yield* Deferred.make<void>();
      answerFollow({ failure: AGENT_CALL_FAILURE.NOT_FOUND }, Deferred.await(refused));
      const follow = yield* Effect.forkChild(acts.AGENTS_FOLLOW({ agentId: AGENT_ID }));
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER, READER] });

      yield* Deferred.succeed(refused, undefined);
      assert.deepEqual(yield* Fiber.join(follow), { failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER] });
    }),
);

it.effect(
  "a follow asked while a Manager's kept followers stand, before the service first answers, draws over them at once",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();
      yield* held.kept(
        { read: "agent-followers", version: 1, key: AGENT_ID },
        JSON.stringify([OWNER]),
        { entries: 1, characters: 1_000 },
      );
      const { acts, answerFollow, followers, live } = yield* subject({ held });
      live.followers.refuse({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.AGENTS_FOLLOWERS_FOLLOW.hold(FOLLOWERS);
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER], kept: true });

      answerFollow({ failure: AGENT_CALL_FAILURE.NOT_FOUND }, Effect.never);
      yield* Effect.forkChild(acts.AGENTS_FOLLOW({ agentId: AGENT_ID }));
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER, READER], kept: true });
    }),
);

it.effect(
  "a follow the service took before the Manager's followers first answered stands while their read is down and over a first answer read before it, until a read carries it",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();

      yield* held.kept(
        { read: "agent-followers", version: 1, key: AGENT_ID },
        JSON.stringify([OWNER]),
        { entries: 1, characters: 1_000 },
      );

      const { acts, answerFollow, followers, live } = yield* subject({ held });
      live.followers.refuse({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      yield* acts.AGENTS_FOLLOWERS_FOLLOW.hold(FOLLOWERS);
      yield* settled;
      answerFollow({ agentId: AGENT_ID, followers: [OWNER, READER], txid: "7" });
      yield* acts.AGENTS_FOLLOW({ agentId: AGENT_ID });
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER, READER], kept: true });

      yield* TestClock.adjust("15 seconds");
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER, READER], kept: true });

      live.followers.refuse(undefined);
      live.followers.set({ owner: [{ userId: OWNER.userId, startedAt: 1 }], followers: [] });
      yield* TestClock.adjust("5 seconds");
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER, READER] });

      live.followers.set(
        { followers: [{ userId: READER.userId, machines: false, followedAt: 2 }] },
        ["7"],
      );
      yield* nextPoll;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER, READER] });
    }),
);

it.effect("a machines switch of a reader who does not follow the Manager draws them nowhere", () =>
  Effect.gen(function* () {
    const { acts, followers, live } = yield* subject();
    live.followers.set({ owner: [{ userId: OWNER.userId, startedAt: 1 }], followers: [] });
    yield* acts.AGENTS_FOLLOWERS_FOLLOW.hold(FOLLOWERS);
    yield* settled;
    const before = followers().length;

    yield* acts.AGENTS_SET_FOLLOWER_MACHINES({ agentId: AGENT_ID, machines: true });
    yield* settled;
    assert.deepEqual(
      followers()
        .slice(before)
        .map(followersIn)
        .filter((each) => JSON.stringify(each).includes(READER.userId)),
      [],
    );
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

it.effect(
  "a message refused before the agent's transcript answered a page is drawn with why, never lost",
  () =>
    Effect.gen(function* () {
      const { acts, held, answerMessage, holdNewest } = yield* subject();
      holdNewest(Effect.never);
      yield* acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      answerMessage({ failure: AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT });
      yield* acts.AGENTS_MESSAGE(SENT);
      yield* settled;

      assert.deepEqual(
        (held().at(-1)?.sending ?? []).map(({ clientKey, refused }) => [
          clientKey,
          refused?.failure,
        ]),
        [[SENT_KEY, AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT]],
      );
    }),
);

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

function refusedDrawn(harness: Effect.Success<ReturnType<typeof queueFollowed>>) {
  return (harness.held().at(-1)?.sending ?? []).map(({ text, clientKey, refused }) => ({
    text,
    clientKey,
    failure: refused?.failure,
    cause: refused?.cause,
  }));
}

const SENT_REFUSED = {
  text: SENT.text,
  clientKey: SENT.clientKey,
  failure: AGENT_CALL_FAILURE.UNANSWERED,
  cause: OFFLINE.cause,
};

it.effect(
  "a message the service never answered is drawn where it went again after a relaunch, from the account's local database, its key the one it went under, why it went undelivered, and the comment line it carried",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const before = yield* queueFollowed();
      const first = yield* signedInLocal(stateRoot, before);
      const comment = { title: "Checkout", words: '> button "Place order"\n\nMake it primary' };
      before.answerMessage(OFFLINE);
      const going = yield* Effect.forkChild(before.acts.AGENTS_MESSAGE({ ...SENT, comment }));
      yield* TestClock.adjust("11 minutes");
      yield* Fiber.join(going);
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
  "an in-flight coding-agent send with attachments persists in the outbox across a relaunch and resends under its key",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-outbox-");
      const file = { name: "shot.png", mediaType: "image/png", data: "AAAA" } as const;

      const localScope = yield* Scope.make();

      const firstLocal = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(
        Scope.provide(localScope),
      );

      const firstScope = yield* Scope.make();

      const firstPool = yield* entityPool({
        mintKey: () => "outbox-key-1",
        store: firstLocal.store,
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      }).pipe(Scope.provide(firstScope));

      const before = yield* subject({ pool: firstPool }).pipe(Scope.provide(firstScope));
      yield* firstLocal.open("user-dana", before.refused);
      yield* before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;

      const inFlight = yield* Deferred.make<void>();
      before.answerMessage({ agent: AGENT }, Deferred.await(inFlight));

      yield* Effect.forkIn(
        before.acts.AGENTS_MESSAGE({ ...SENT, attachments: [file] }),
        firstScope,
      );
      yield* settled;

      yield* Scope.close(localScope, Exit.void);
      yield* Scope.close(firstScope, Exit.void);

      const secondScope = yield* Scope.make();

      const secondLocal = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(
        Scope.provide(secondScope),
      );

      const secondPool = yield* entityPool({
        mintKey: () => "outbox-key-2",
        store: secondLocal.store,
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      }).pipe(Scope.provide(secondScope));

      const after = yield* subject({ pool: secondPool }).pipe(Scope.provide(secondScope));
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest({
        ...newestPage("1:0", "Reading the invites."),
        queue: queueOf("Run the tests", 1),
      });
      const waiting = (yield* secondLocal.open("user-dana", after.refused)) ?? [];
      assert.equal(waiting.length, 1);

      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      yield* secondPool.requeue(waiting, after.queueable);
      yield* settled;
      assert.equal(secondPool.queued().length, 1);

      assert.deepEqual(
        (after.held().at(-1)?.sending ?? []).map(({ clientKey, files, refused }) => [
          clientKey,
          files?.map(({ name }) => name),
          refused,
        ]),
        [[SENT_KEY, ["shot.png"], undefined]],
      );

      after.answerMessage(OFFLINE);
      yield* secondPool.resend;
      yield* settled;
      assert.equal(secondPool.queued().length, 1);

      after.answerMessage({ agent: AGENT });
      yield* secondPool.resend;
      yield* settled;
      assert.equal(secondPool.queued().length, 0);
      assert.deepEqual(
        after.asked.filter((ask) => ask.startsWith("message:")),
        [
          `message:${AGENT_ID}:${SENT_KEY}:${SENT.text}:files shot.png`,
          `message:${AGENT_ID}:${SENT_KEY}:${SENT.text}:files shot.png`,
        ],
      );
      assert.deepEqual(after.refused.kept(), []);

      yield* Scope.close(secondScope, Exit.void);
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an edit-and-resend interrupted after rewind replays without calling rewind a second time",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-rewind-outbox-");
      const localScope = yield* Scope.make();

      const firstLocal = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(
        Scope.provide(localScope),
      );

      const firstScope = yield* Scope.make();

      const firstPool = yield* entityPool({
        mintKey: () => "rewind-outbox-key-1",
        store: firstLocal.store,
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      }).pipe(Scope.provide(firstScope));

      const before = yield* subject({ pool: firstPool }).pipe(Scope.provide(firstScope));
      yield* firstLocal.open("user-dana", before.refused);
      yield* before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;

      const inFlight = yield* Deferred.make<void>();
      before.answerMessage({ agent: AGENT }, Deferred.await(inFlight));

      yield* Effect.forkIn(
        before.acts.AGENTS_MESSAGE({ ...SENT, rewinds: { messageId: "msg-1" } }),
        firstScope,
      );
      yield* settled;

      assert.deepEqual(
        before.asked.filter((ask) => ask.startsWith("rewind:")),
        [`rewind:${AGENT_ID}:msg-1`],
      );

      yield* Scope.close(localScope, Exit.void);
      yield* Scope.close(firstScope, Exit.void);

      const secondScope = yield* Scope.make();

      const secondLocal = yield* localCopy(yield* sqliteBackend(stateRoot)).pipe(
        Scope.provide(secondScope),
      );

      const secondPool = yield* entityPool({
        mintKey: () => "rewind-outbox-key-2",
        store: secondLocal.store,
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      }).pipe(Scope.provide(secondScope));

      const after = yield* subject({ pool: secondPool }).pipe(Scope.provide(secondScope));
      const waiting = (yield* secondLocal.open("user-dana", after.refused)) ?? [];
      assert.equal(waiting.length, 1);

      yield* secondPool.requeue(waiting, after.queueable);
      after.answerMessage({ agent: AGENT });
      yield* secondPool.resend;
      yield* settled;

      assert.deepEqual(
        after.asked.filter((ask) => ask.startsWith("rewind:")),
        [],
      );
      assert.deepEqual(
        after.asked.filter((ask) => ask.startsWith("message:")),
        [`message:${AGENT_ID}:${SENT_KEY}:${SENT.text}`],
      );
      assert.equal(secondPool.queued().length, 0);
      assert.deepEqual(after.refused.kept(), []);

      yield* Scope.close(secondScope, Exit.void);
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a message one account sent, on its way or refused, is never drawn for another account signed in to the same host",
  () =>
    Effect.gen(function* () {
      let signedIn = "user-dana";
      const { acts, held, answerMessage, answerQueue } = yield* queueFollowed(() => signedIn);

      const answered = yield* Deferred.make<void>();
      answerMessage({ agent: AGENT }, Deferred.await(answered));

      const going = yield* Effect.forkChild(
        acts.AGENTS_MESSAGE({ ...SENT, clientKey: "b4e2d3c5-6f7a-4b8c-9d0e-1f2a3b4c5d6e" }),
      );

      yield* settled;
      assert.equal(held().at(-1)?.sending?.length, 1);
      signedIn = "user-ravi";
      answerQueue({ queue: queueOf("Run the tests and fix them", 2) });
      const resumed = yield* Effect.forkChild(acts.AGENTS_QUEUE(EDITED));
      yield* settled;
      assert.equal(held().at(-1)?.sending, undefined);
      signedIn = "user-dana";
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(going);
      yield* Fiber.join(resumed);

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

const LIVE_ITEM: InboxItem = { ...ITEM, unread: false };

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

const toldTimes = (told: () => readonly unknown[], times: number) =>
  Effect.repeat(Effect.yieldNow, { until: () => told().length >= times, times: 10_000 });

function heldOf(
  told: () => readonly WireValue[],
  scope: { readonly kind: string; readonly id: string },
): WireValue | undefined {
  const last = told().at(-1);
  const ofKind = isRecord(last) ? last[scope.kind] : undefined;

  return isRecord(ofKind) ? ofKind[scope.id] : undefined;
}

function stepsPage(newest: number, oldest: number, before?: string): AgentNewestAnswer {
  return {
    ...newestPage(`${newest}:0`, "", before),
    messages: Array.from({ length: newest - oldest + 1 }, (_, at) => ({
      id: `m-${oldest + at}:0`,
      role: "assistant" as const,
      parts: [{ type: "text" as const, text: `Step ${oldest + at}.` }],
    })),
  };
}

function steps(from: number, to: number): readonly number[] {
  return Array.from({ length: to - from + 1 }, (_, at) => from + at);
}

const LISTED = {
  agentListed: () => AGENT,
  tasksListed: (taskIds: readonly string[]) =>
    taskIds.map((taskId) => taskSummaryOf(planListRow(taskId, "Invites"), undefined)),
};

const MANAGER_LISTED = {
  agentListed: () => ({ ...AGENT, taskId: null, workspaceId: WORKSPACE_ID }),
};

it.effect.each([
  {
    name: "an agent's own",
    transcript: FOLLOWED,
    path: OWN_TRANSCRIPT,
    listed: LISTED,
    caughtUp: `messages-now:${AGENT_ID}`,
  },
  {
    name: "a worker's",
    transcript: { ...FOLLOWED, callId: "call-7" },
    path: "call-7",
    listed: LISTED,
    caughtUp: `worker-now:${AGENT_ID}:call-7`,
  },
  {
    name: "a Manager's worker's",
    transcript: { ...FOLLOWED, callId: "call-7" },
    path: "call-7",
    listed: MANAGER_LISTED,
    caughtUp: `worker-now:${AGENT_ID}:call-7`,
  },
])(
  "$name transcript kept before a relaunch draws at once with its word on the agent and the older page a reader scrolled to, then catches up from its kept cursor rather than the newest page, joining on with every kept message where it stood",
  ({ transcript, path, listed, caughtUp }) =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[path];

      const stepsOf = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        opened(harness)?.rows?.messages.map((message) => Number(message.id.slice(2, -2)));

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...listed, held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest({ ...stepsPage(100, 51, "50"), queue: queueOf("Run the tests", 1) });
      before.pageNow(pageNow("100:0", { holds: false }));
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* before.acts.AGENTS_TRANSCRIPT.hold(transcript);
          yield* settled;
          yield* before.acts.AGENTS_TRANSCRIPT_OLDER({ ...transcript, before: "50" });
          yield* settled;
        }),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ ...listed, held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNow(pageNow("101:0", { holds: false, text: "Step 101." }));
      const answered = yield* Deferred.make<void>();
      after.holdPages(Deferred.await(answered));
      yield* after.acts.AGENTS_TRANSCRIPT.hold(transcript);
      yield* settled;
      assert.equal(opened(after)?.kept, true);
      assert.deepEqual(stepsOf(after), [0, ...steps(51, 100)]);
      assert.equal(opened(after)?.rows?.word?.status, AGENT_STATUS.RUNNING);
      assert.deepEqual(
        opened(after)?.rows?.word?.queue?.messages.map((message) => message.text),
        ["Run the tests"],
      );

      yield* Deferred.succeed(answered, undefined);
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      assert.deepEqual(stepsOf(after), [0, ...steps(51, 101)]);
      assert.deepEqual(
        after.asked.filter((ask) => ask.includes("-now:") || ask.includes("-newest:")),
        [`${caughtUp}:100:0`],
      );
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an agent's transcript kept before a relaunch that the service has run a whole page past reads its newest page rather than paging through everything since",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...LISTED, held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(stepsPage(100, 51, "50"));
      before.pageNow(pageNow("100:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ ...LISTED, held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      const behind = stepsPage(100 + AGENT_BOUNDS.MESSAGES_PAGE, 101);
      after.pageNow({ ...behind, holds: false }, pageNow("900:0", { holds: false }));
      after.pageNewest(stepsPage(1000, 951, "950"));
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;

      assert.deepEqual(
        after.asked.filter((ask) => ask.startsWith("messages-")),
        [
          `messages-now:${AGENT_ID}:100:0`,
          `messages-newest:${AGENT_ID}:cut`,
          `messages-now:${AGENT_ID}:1000:0`,
        ],
      );
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an agent's transcript kept before a relaunch stays marked kept through a read that fails and a Try again, so its word is never taken for the service's",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...LISTED, held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(stepsPage(50, 1));
      before.pageNow(pageNow("50:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ ...LISTED, held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.pageNow({ failure: AGENT_CALL_FAILURE.UNANSWERED });
      after.pageNewest(OFFLINE);
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* TestClock.adjust("1 minute");
      yield* settled;
      assert.notEqual(opened(after)?.rows?.failure, undefined);
      assert.equal(opened(after)?.kept, true);

      after.sealTranscript(LIVE_ANSWERED);
      yield* after.acts.AGENTS_TRANSCRIPT.retry(FOLLOWED);
      yield* settled;
      assert.equal(opened(after)?.kept, true, "the kept word is still the kept one");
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
  "a transcript's newest read says how many tries the live read's seal took and why the last one failed",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealTranscript(OFFLINE);
      harness.pageNewest(newestPage("1:0", "Reading the invites."));
      harness.pageNow(pageNow("1:0", { holds: false }));
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      harness.sealTranscript(LIVE_ANSWERED);
      yield* TestClock.adjust("1 minute");
      yield* settled;
      transcriptRows(harness.live, 1);
      yield* settled;

      expect(
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT]?.rows?.read?.newest,
      ).toMatchObject({ liveSealAttempts: 2, liveSealError: LIVE_SEAL_ERROR.NETWORK });
    }),
);

const HELD_ITEM: InboxItem = LIVE_ITEM;

const OTHER_TASK_ID = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";

const OTHER_ITEM: InboxItem = {
  ...HELD_ITEM,
  id: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
  key: "deploy",
  title: "Deploy to staging?",
  updatedAt: ITEM.updatedAt - 60_000,
};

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

const keptPlatform = Layer.mergeAll(
  NodeFileSystem.layer,
  NodePath.layer,
  Layer.effect(
    LocalDatabaseDriver,
    Effect.gen(function* () {
      const driver = yield* LocalDatabaseDriver;
      const { collections } = driver;
      assert.ok(collections);

      return {
        ...driver,
        collections: { ...collections, kept: KEPT_KINDS.EVERY },
      };
    }),
  ).pipe(Layer.provide(nodeSqliteDriverLayer)),
);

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

function keptUnread(pool: EntityPool) {
  return Effect.flatMap(pool.collection(INBOX_THREAD), (collection) =>
    Effect.promise(async () => {
      const query = createLiveQueryCollection({
        query: (q) => q.from({ item: collection }),
        startSync: true,
        gcTime: 0,
      });

      await query.preload();
      const unread = Object.fromEntries(query.toArray.map((item) => [item.id, item.unread]));
      await query.cleanup();

      return unread;
    }),
  );
}

interface KeptLaunchOptions {
  readonly account?: string;
  readonly signedIn?: () => string | undefined;
  readonly keeping?: () => InboxKeeping;
  readonly known?: Effect.Effect<void>;
  readonly messagesOn?: () => boolean;
  readonly tasksListed?: typeof LISTED.tasksListed;
  readonly words?: (kept: KeptWords) => KeptWords;
}

function keptLaunch(root: string, options: KeptLaunchOptions = {}) {
  const account = options.account ?? "user-dana";

  return Effect.gen(function* () {
    const local = yield* localCopy(yield* sqliteBackend(root));

    const pool = yield* entityPool({
      mintKey: () => "key",
      replayedForMs: Number.POSITIVE_INFINITY,
      replayRefused: Effect.void,
      store: local.store,
    });

    const launch = yield* subject({
      pool,
      inboxKeeping: options.keeping ?? (() => INBOX_KEEPING.LEAN),
      inboxKeepingKnown: options.known ?? Effect.void,
      ...(options.messagesOn === undefined ? undefined : { messagesOn: options.messagesOn }),
      keptWords: options.words?.(local.words) ?? local.words,
      accountId: options.signedIn ?? (() => account),
      ...(options.tasksListed === undefined ? undefined : { tasksListed: options.tasksListed }),
    });

    yield* local.open(account, {
      kept: () => [],
      moves: Stream.empty,
      restored: () => Effect.void,
    });
    yield* local.store.settled ?? Effect.void;

    return { ...launch, local, pool };
  });
}

function searchedThreads(
  launch: { readonly acts: Pick<AgentsComposer["acts"], "AGENTS_INBOX_KEPT_WORDS"> },
  tokens: readonly string[],
) {
  return Effect.map(launch.acts.AGENTS_INBOX_KEPT_WORDS({ tokens }), (answer) =>
    "failure" in answer ? [] : answer.threads.map(({ threadId }) => threadId).sort(),
  );
}

function messageHit(snippet: string): MessageSearchHit {
  return {
    rank: 0,
    kind: MESSAGE_SEARCH_KIND.MANAGER_CHAT,
    field: MESSAGE_SEARCH_FIELD.MESSAGE,
    id: "f1c0a2b3-4d5e-4f60-8a71-9b2c3d4e5f60",
    placeId: AGENT_ID,
    placeName: "Release Manager",
    workspaceId: WORKSPACE_ID,
    agentId: AGENT_ID,
    chatId: "chat-plorvex",
    threadRoot: null,
    itemId: null,
    taskId: null,
    taskNumber: null,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release Manager",
    at: NOW,
    snippet,
    marks: [[0, 7]],
  };
}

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
  "a kept message's words are found again after a relaunch, before any read lands, as the thread they were kept for",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-kept-words-");
      const quit = yield* Scope.make();
      const first = yield* Scope.provide(quit)(keptLaunch(root));
      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;

      first.live.items.set({
        stamps: [stampOf(HELD_ITEM, TASK_ID)],
        items: [{ ...ITEM_ROW, ...HELD_ITEM }],
        messages: [messageRowOf(HELD_ITEM, "1e2f3a4b-5c6d-4e7f-8a9b-0c1d2e3f4a5b", 1)],
        files: [],
      });

      yield* toldTimes(first.accountItems, 1);
      yield* Scope.close(quit, Exit.void);

      const next = yield* keptLaunch(root);

      assert.deepEqual(yield* searchedThreads(next, ["said"]), [HELD_ITEM.id]);
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "an ask its agent withdrew never reads withdrawn in its messages while its thread's row still reads open, however long its words take to keep",
  () =>
    Effect.gen(function* () {
      const held = yield* Deferred.make<void>();
      let holding = false;

      const until = <A>(write: () => Promise<A>) =>
        holding ? Effect.runPromise(Deferred.await(held)).then(write) : write();

      const harness = yield* keptLaunch(
        yield* temporaryDirectoryScoped("compose-agents-withdrawn-"),
        {
          words: (kept) => ({
            ...kept,
            replaced: (rows) => until(() => kept.replaced(rows)),
            rewritten: (ids, rows) => until(() => kept.rewritten(ids, rows)),
          }),
        },
      );

      const asked = "2f3a4b5c-6d7e-4f8a-9b0c-1d2e3f4a5b6c";

      const ask = {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Fix it" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.OPEN,
      };

      const lay = (item: InboxItem, status: InboxAskStatus) =>
        harness.live.items.set({
          stamps: [stampOf(item, TASK_ID)],
          items: [{ ...ITEM_ROW, ...item, openAskMessageId: asked }],
          messages: [{ ...messageRowOf(item, asked, 1), ask: { ...ask, status } }],
          files: [],
        });

      const standing = Effect.gen(function* () {
        const threads = yield* harness.pool.collection(INBOX_THREAD);
        const messages = yield* harness.pool.collection(INBOX_MESSAGE);

        return {
          row: threads.get(HELD_ITEM.id)?.status,
          ask: messages.get(asked)?.ask?.status,
        };
      });

      const open = { ...HELD_ITEM, status: INBOX_STATUS.OPEN };
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      lay(open, INBOX_ASK_STATUS.OPEN);
      yield* toldTimes(harness.accountItems, 1);
      assert.deepEqual(yield* standing, { row: "open", ask: "open" });

      holding = true;
      lay(
        { ...open, status: INBOX_STATUS.CLOSED, updatedAt: open.updatedAt + 1 },
        INBOX_ASK_STATUS.WITHDRAWN,
      );
      yield* nextPoll;
      assert.deepEqual(yield* standing, { row: "open", ask: "open" });

      yield* Deferred.succeed(held, undefined);
      yield* toldTimes(harness.accountItems, 2);
      assert.deepEqual(yield* standing, { row: "closed", ask: "withdrawn" });
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "a sign-out deletes the account's kept Inbox with its folder, and the next account signed in on the same host reads none of the first's items",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-isolated-");
      let signedIn: string | undefined = "user-dana";
      const first = yield* keptLaunch(root, { signedIn: () => signedIn });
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
      signedIn = undefined;
      const signingOut = yield* searchedThreads(first, ["said"]);
      yield* first.pool.resetReplica(QUEUED_ON_RESET.DISCARDED);
      signedIn = "user-sam";

      yield* first.local.open("user-sam", {
        kept: () => [],
        moves: Stream.empty,
        restored: () => Effect.void,
      });

      assert.equal(existsSync(join(root, "accounts", "user-dana")), false);
      assert.deepEqual(yield* keptItemIds(first.pool), []);
      const after = yield* searchedThreads(first, ["said"]);
      yield* first.pool.resetReplica(QUEUED_ON_RESET.DISCARDED);
      signedIn = "user-dana";

      yield* first.local.open("user-dana", {
        kept: () => [],
        moves: Stream.empty,
        restored: () => Effect.void,
      });

      assert.deepEqual(
        { before: said, signingOut, after, back: yield* searchedThreads(first, ["said"]) },
        { before: [HELD_ITEM.id], signingOut: [], after: [], back: [] },
        "neither the next account nor the first signed in again finds the first's messages' words",
      );
    }).pipe(Effect.provide(keptPlatform)),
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

function syncedScope(
  items: readonly unknown[],
  sync: { readonly past?: string; readonly next: string },
  gone: readonly string[] = [],
) {
  const part = (rows: readonly unknown[], partGone: readonly string[]): SealedLiveQueryWire => ({
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    rows,
    sync,
    ...(partGone.length === 0 ? undefined : { gone: partGone }),
  });

  return {
    url: LIVE_POLL_URL,
    queries: { items: part(items, gone), messages: part([], []), files: part([], []) },
  };
}

it.effect(
  "a plan's inbox read by sync id lays what moved over the items it holds, each where it stood and the one gone let go, and a relaunch draws them at once and asks only past their id",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const [kept, moved, gone] = [
        "0b6c2f4e-8a1d-4c3b-9e7f-1a2b3c4d5e01",
        "0b6c2f4e-8a1d-4c3b-9e7f-1a2b3c4d5e02",
        "0b6c2f4e-8a1d-4c3b-9e7f-1a2b3c4d5e03",
      ] as const;

      const rowOf = (id: string, updatedAt: number, title: string) => ({
        ...ITEM_ROW,
        id,
        key: id,
        title,
        updatedAt: ITEM.updatedAt + updatedAt,
      });

      const answers = new Map([
        [
          "",
          syncedScope([rowOf(kept, 3, "Kept"), rowOf(moved, 2, "Moved"), rowOf(gone, 1, "Gone")], {
            next: "10",
          }),
        ],
        [
          "10",
          syncedScope([rowOf(moved, 2, "Moved, retitled")], { past: "10", next: "11" }, [gone]),
        ],
      ]);

      const drawn = (harness: Effect.Success<ReturnType<typeof subject>>) => {
        const read = heldOf(harness.told, PLAN_SCOPE);
        const rows = isRecord(read) && isWireArray(read.rows) ? read.rows : [];

        return {
          kept: isRecord(read) ? read.kept : undefined,
          // SAFETY: a plan's inbox is told as inbox items.
          items: (rows as readonly InboxItem[]).map((item) => [item.id, item.title]),
        };
      };

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...LISTED, held: first.local.held });
      yield* first.local.open("user-dana", before.refused);
      before.answerScopeBySync((sync) => {
        const answer = answers.get(sync);

        return answer === undefined ? Effect.never : Effect.succeed(answer);
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* before.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
          yield* before.open;
          yield* nextPoll;

          assert.deepEqual(drawn(before), {
            kept: undefined,
            items: [
              [kept, "Kept"],
              [moved, "Moved, retitled"],
            ],
          });
        }),
      );
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ ...LISTED, held: second.local.held });
      yield* second.local.open("user-dana", after.refused);
      after.answerScopeBySync(() => Effect.never);
      yield* after.acts.AGENTS_INBOX_FOLLOW.hold(PLAN_SCOPE);
      yield* after.open;
      yield* settled;

      assert.deepEqual(drawn(after), {
        kept: true,
        items: [
          [kept, "Kept"],
          [moved, "Moved, retitled"],
        ],
      });
      assert.deepEqual(
        after.asked.filter((each) => each.startsWith("task-inbox-sync:")),
        ["task-inbox-sync:11"],
      );
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

function inboxLaunch(stateRoot: string) {
  return Effect.gen(function* () {
    const store = yield* localStore(stateRoot);

    const pool = yield* entityPool({
      mintKey: () => "key",
      replayedForMs: Number.POSITIVE_INFINITY,
      replayRefused: Effect.void,
      store: store.local.store,
    });

    const launch = yield* subject({ ...LISTED, pool, held: store.local.held });
    yield* store.local.open("user-dana", launch.refused);

    return { ...launch, quit: store.quit };
  });
}

it.effect(
  "the Inbox kept before an update that let go of its cursor draws its items under their task at once, before the service answers",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-inbox-");

      yield* Effect.scoped(
        Effect.gen(function* () {
          const before = yield* inboxLaunch(stateRoot);
          before.sealItems(LIVE_ANSWERED);
          yield* before.open;
          yield* settled;
          deliverItems(before.live, [stampOf(HELD_ITEM, TASK_ID)], [HELD_ITEM]);
          yield* toldTimes(before.accountItems, 1);
          yield* before.quit;
        }),
      );

      yield* Effect.scoped(
        Effect.map(openLocalDatabase(stateRoot, "user-dana"), (database) =>
          database.exec(
            "UPDATE meta SET value = 'older shapes' WHERE key = 'schemaHash:inboxItem';",
          ),
        ),
      );

      const after = yield* inboxLaunch(stateRoot);
      yield* after.open;
      yield* settled;

      const [first] = after.accountItems();
      assert.deepEqual(
        { kept: isRecord(first) ? first.kept : undefined, item: heldItemTold(() => [first])?.id },
        { kept: true, item: HELD_ITEM.id },
      );
      yield* after.quit;
    }).pipe(Effect.provide(localPlatform)),
);

function bothHold(
  harness: {
    readonly told: () => readonly WireValue[];
    readonly accountItems: () => readonly unknown[];
  },
  holds: (item: InboxItem) => boolean,
): readonly [boolean, boolean] {
  const firstOf = (items: WireValue | undefined) => {
    const first = isWireArray(items) ? items[0] : undefined;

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
  "an inbox write queued on disk by an older build under its Gateway method's name is laid back and sent on relaunch, a reminder under Snooze's",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool({
        mintKey: () => "write-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const { asked, queueable } = yield* subject({ pool });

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
          laidAt: 0,
        },
        {
          name: "agents.inboxClose",
          key: "k-2",
          input: { itemId: ITEM.id, revision: 2, clientKey: "c-1" },
          laidAt: 0,
        },
        {
          name: "agents.inboxReadState",
          key: "k-3",
          input: { itemId: ITEM.id, unread: true },
          laidAt: 0,
        },
        {
          name: "agents.inboxSnooze",
          key: "k-4",
          input: { itemId: ITEM.id, until: 5_000 },
          laidAt: 0,
        },
        {
          name: "agents.inboxReadAll",
          key: "k-5",
          input: { workspaceId: WORKSPACE_ID, itemIds: [ITEM.id] },
          laidAt: 0,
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
  "a thread started from an item's box is sent once however often it is pressed under its key, and one still out across a relaunch is drawn beside that item at once and sent once",
  () =>
    Effect.gen(function* () {
      const start = {
        agentId: AGENT_ID,
        text: "Split this out",
        clientKey: "start-1",
        from: { itemId: ITEM.id, workspaceId: WORKSPACE_ID },
      };

      const before = yield* entityPool({
        mintKey: () => "write-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const first = yield* subject({ pool: before });
      first.leaveWritesUnanswered(true);

      yield* Effect.forkChild(first.acts.AGENTS_INBOX_START(start));
      yield* Effect.forkChild(first.acts.AGENTS_INBOX_START(start));
      yield* settled;

      assert.deepEqual(
        first.asked.filter((each) => each.startsWith("inbox-start:")),
        [`inbox-start:${AGENT_ID}:undefined:Split this out:start-1`],
      );

      const kept = before.queued();

      const after = yield* entityPool({
        mintKey: () => "write-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const relaunched = yield* subject({ pool: after });
      yield* Effect.forkChild(Effect.scoped(Effect.andThen(relaunched.lifetime, Effect.never)));
      yield* settled;
      yield* after.requeue(kept, relaunched.queueable);
      yield* settled;

      const drawn = relaunched.inboxStarts().at(-1);

      assert.deepEqual(
        isRecord(drawn) && isWireArray(drawn.starts)
          ? drawn.starts.map((each) => (isRecord(each) ? [each.key, each.itemId] : []))
          : [],
        [["start-1", ITEM.id]],
      );

      yield* after.resend;
      yield* settled;

      assert.deepEqual(
        relaunched.asked.filter((each) => each.startsWith("inbox-start:")),
        [`inbox-start:${AGENT_ID}:undefined:Split this out:start-1`],
      );
      assert.deepEqual(relaunched.inboxStarts().at(-1), { starts: [], refused: [] });
    }),
);

it.effect(
  "a thread start a launch before left waiting that the service refuses as it is sent again is told refused with why, beside the item it was pressed from, so its words are not lost",
  () =>
    Effect.gen(function* () {
      const start = {
        agentId: AGENT_ID,
        text: "Split this out",
        clientKey: "start-1",
        from: { itemId: ITEM.id, workspaceId: WORKSPACE_ID },
      };

      const before = yield* entityPool({
        mintKey: () => "write-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const first = yield* subject({ pool: before });
      first.leaveWritesUnanswered(true);
      yield* Effect.forkChild(first.acts.AGENTS_INBOX_START(start));
      yield* settled;

      const after = yield* entityPool({
        mintKey: () => "write-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const relaunched = yield* subject({ pool: after });

      vi.spyOn(relaunched.client, "startInboxThread").mockReturnValue(
        Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_PERMITTED }),
      );

      yield* Effect.forkChild(Effect.scoped(Effect.andThen(relaunched.lifetime, Effect.never)));
      yield* settled;
      yield* after.requeue(before.queued(), relaunched.queueable);
      yield* after.resend;
      yield* settled;

      const told = relaunched.inboxStarts().at(-1);

      assert.deepEqual(
        isRecord(told) && isWireArray(told.refused)
          ? told.refused.map((each) =>
              isRecord(each) ? [each.key, each.itemId, each.text, each.failure] : [],
            )
          : [],
        [["start-1", ITEM.id, "Split this out", AGENT_CALL_FAILURE.NOT_PERMITTED]],
      );
      assert.deepEqual(isRecord(told) ? told.starts : undefined, []);
    }),
);

const STARTED: InboxItem = {
  ...ITEM,
  id: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  key: "split-this-out",
  title: "Split this out",
  needsReply: false,
  status: INBOX_STATUS.ANSWERED,
  updatedAt: ITEM.updatedAt + 1,
};

it.effect.each([INBOX_KEEPING.LEAN, INBOX_KEEPING.WHOLE])(
  "a thread start the service took stays in the outbox until the %s account read lists its new thread",
  (keeping) =>
    Effect.gen(function* () {
      const harness = yield* keptLaunch(
        yield* temporaryDirectoryScoped("compose-agents-start-held-"),
        { keeping: () => keeping, messagesOn: () => true },
      );

      const { pool } = harness;

      vi.spyOn(harness.client, "startInboxThread").mockReturnValue(
        Effect.succeed({ item: STARTED }),
      );

      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* toldTimes(harness.accountItems, 1);

      const messages = yield* messagesPool({ pool, on: () => true, seal: () => Effect.never });
      const outbox: (readonly string[])[] = [];

      const reads = yield* heldPoolRows({
        accountId: () => "user-dana",
        pool,
        messages,
        gate: () => true,
        tell: (held) => {
          const rows = held[POOL_KIND.MESSAGE]?.[POOL_INDEX.OUTBOX]?.["user-dana"]?.rows;

          if (Arr.isArray(rows)) {
            outbox.push(
              rows.map((row) => String(Predicate.isObject(row) && "id" in row && row.id)),
            );
          }
        },
      });

      yield* reads.hold({ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.OUTBOX, value: "user-dana" });

      const started = yield* harness.acts.AGENTS_INBOX_START({
        agentId: AGENT_ID,
        text: "Split this out",
        clientKey: STARTED.id,
        from: { itemId: ITEM.id, workspaceId: WORKSPACE_ID },
      });

      yield* settled;
      const answered = outbox.at(-1);

      deliverItems(
        harness.live,
        [stampOf(ITEM, TASK_ID), stampOf(STARTED, TASK_ID)],
        [ITEM, STARTED],
      );
      yield* nextPoll;

      assert.deepEqual(
        { started: "item" in started && started.item.id, answered, listed: outbox.at(-1) },
        { started: STARTED.id, answered: [STARTED.id], listed: [] },
      );
    }).pipe(Effect.provide(keptPlatform)),
);

function conversationEntry(id: string, body = id): ConversationEntry {
  return {
    id,
    kind: CONVERSATION_ENTRY.COMMENT,
    by: { login: "octo-dev", bot: false },
    html: null,
    body,
    at: NOW,
    url: `https://github.com/acme/relay/pull/42#${id}`,
  };
}

interface ConversationPageMarks {
  readonly cursor: string;
  readonly after?: string;
}

const RELAY_PULL_REQUEST = { workspaceId: WORKSPACE_ID, repository: "acme/relay", number: 42 };

it.effect(
  "a pull request's conversation asked again past its cursor is sent only the new comment, laid after those drawn without moving any, and a page sent whole stands in place of every entry it was not read past",
  () =>
    Effect.gen(function* () {
      const asked: (ConversationPaging | undefined)[] = [];

      const answer = (
        conversation: readonly ConversationEntry[],
        earlier: number,
        more: ConversationPageMarks,
      ) => ({ pullRequest: { reviewers: [], conversation, earlier, ...more } });

      const answers = new Map([
        [
          undefined,
          answer(
            ["IC_1", "IC_2", "IC_3"].map((id) => conversationEntry(id)),
            4,
            { cursor: "c-1" },
          ),
        ],
        ["c-1", answer([conversationEntry("IC_4")], 3, { cursor: "c-2", after: "IC_3" })],
        [
          "c-2",
          answer(
            [
              conversationEntry("IC_2", "edited"),
              conversationEntry("IC_3"),
              conversationEntry("IC_4"),
            ],
            4,
            { cursor: "c-3" },
          ),
        ],
      ]);

      const overviewConversation = (
        _key: RepositoryPullRequestParams,
        paging?: ConversationPaging,
      ) =>
        Effect.sync(() => {
          asked.push(paging);

          return answers.get(paging?.cursor) ?? answer([], 0, { cursor: "c-0" });
        });

      const harness = yield* subject({ pullRequests: { overviewConversation } });

      const part = { part: PULL_REQUEST_PART.CONVERSATION, ...RELAY_PULL_REQUEST };

      const heldNow = () => {
        const held = harness
          .pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION)
          .at(-1)?.[WORKSPACE_ID]?.["acme/relay"]?.["42"]?.rows;

        return held === undefined || "failure" in held ? undefined : held.pullRequest;
      };

      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
      yield* settled;
      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part);
      yield* settled;
      const followed = heldNow();
      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part);
      yield* settled;
      const whole = heldNow();

      assert.deepEqual(
        asked,
        [undefined, "c-1", "c-2"].map((cursor) => ({ page: CONVERSATION_PAGE.NEWEST, cursor })),
      );
      assert.deepEqual(
        followed?.conversation.map((entry) => entry.id),
        ["IC_1", "IC_2", "IC_3", "IC_4"],
      );
      assert.equal(followed?.earlier, 3);
      assert.deepEqual(
        whole?.conversation.map((entry) => [entry.id, entry.body]),
        [
          ["IC_2", "edited"],
          ["IC_3", "IC_3"],
          ["IC_4", "IC_4"],
        ],
      );
      assert.equal(whole?.earlier, 4);
    }),
);

it.effect(
  "an older page of a pull request's conversation is laid before the entries drawn without moving any, and one landing while a newer comment is asked for loses neither",
  () =>
    Effect.gen(function* () {
      const newestOut = yield* Deferred.make<void>();
      const ids = (rows: readonly ConversationEntry[] | undefined) => rows?.map((row) => row.id);

      const overviewConversation = (
        _key: RepositoryPullRequestParams,
        paging?: ConversationPaging,
      ) =>
        Effect.gen(function* () {
          if (paging?.page === CONVERSATION_PAGE.OLDER) {
            return {
              pullRequest: {
                reviewers: [],
                conversation: [conversationEntry("IC_1"), conversationEntry("IC_2")],
                earlier: 0,
              },
            };
          }

          if (paging?.cursor === undefined) {
            return {
              pullRequest: {
                reviewers: [],
                conversation: [conversationEntry("IC_3"), conversationEntry("IC_4")],
                earlier: 2,
                cursor: "c-1",
              },
            };
          }

          yield* Deferred.await(newestOut);

          return {
            pullRequest: {
              reviewers: [],
              conversation: [conversationEntry("IC_5")],
              earlier: 2,
              cursor: "c-2",
              after: "IC_4",
            },
          };
        });

      const harness = yield* subject({
        pullRequests: { overviewConversation },
      });

      const part = { part: PULL_REQUEST_PART.CONVERSATION, ...RELAY_PULL_REQUEST };

      const heldNow = () => {
        const held = harness
          .pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION)
          .at(-1)?.[WORKSPACE_ID]?.["acme/relay"]?.["42"]?.rows;

        return held === undefined || "failure" in held ? undefined : held.pullRequest;
      };

      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
      yield* settled;
      const newest = yield* Effect.forkChild(harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part));
      yield* settled;

      const older = yield* harness.acts.PULL_REQUESTS_CONVERSATION_OLDER({
        ...RELAY_PULL_REQUEST,
        before: "IC_3",
      });

      assert.deepEqual(older, { landed: true });
      assert.deepEqual(ids(heldNow()?.conversation), ["IC_1", "IC_2", "IC_3", "IC_4"]);
      assert.equal(heldNow()?.earlier, 0);

      yield* Deferred.succeed(newestOut, undefined);
      yield* Fiber.join(newest);
      yield* settled;
      assert.deepEqual(ids(heldNow()?.conversation), ["IC_1", "IC_2", "IC_3", "IC_4", "IC_5"]);
      assert.equal(heldNow()?.earlier, 0);
    }),
);

const NEWEST_PAGE = {
  pullRequest: {
    reviewers: [],
    conversation: [conversationEntry("IC_3"), conversationEntry("IC_4")],
    earlier: 2,
    cursor: "c-1",
  },
};

function relayConversation(harness: Effect.Success<ReturnType<typeof subject>>) {
  const held = harness.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION).at(-1)?.[
    WORKSPACE_ID
  ]?.["acme/relay"]?.["42"]?.rows;

  return held === undefined || "failure" in held ? undefined : held.pullRequest;
}

it.effect(
  "an older page of a pull request's conversation that lands after the reader's access to it was refused lays nothing",
  () =>
    Effect.gen(function* () {
      const olderOut = yield* Deferred.make<void>();
      let newestAsks = 0;

      const harness = yield* subject({
        pullRequests: {
          overviewConversation: (_key, paging) =>
            Effect.gen(function* () {
              if (paging?.page === CONVERSATION_PAGE.OLDER) {
                yield* Deferred.await(olderOut);

                return {
                  pullRequest: {
                    reviewers: [],
                    conversation: [conversationEntry("IC_1"), conversationEntry("IC_2")],
                    earlier: 0,
                  },
                };
              }

              newestAsks += 1;

              return newestAsks === 1 ? NEWEST_PAGE : yield* Effect.never;
            }),
          overviewChecks: () =>
            Effect.succeed({ failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND }),
        },
      });

      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold({
        part: PULL_REQUEST_PART.CONVERSATION,
        ...RELAY_PULL_REQUEST,
      });
      yield* settled;

      const older = yield* Effect.forkChild(
        harness.acts.PULL_REQUESTS_CONVERSATION_OLDER({ ...RELAY_PULL_REQUEST, before: "IC_3" }),
      );

      yield* settled;
      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold({
        part: PULL_REQUEST_PART.CHECKS,
        ...RELAY_PULL_REQUEST,
      });
      yield* settled;
      yield* Deferred.succeed(olderOut, undefined);

      assert.deepEqual(yield* Fiber.join(older), {
        failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND,
      });
      assert.equal(
        relayConversation(harness)?.conversation.some((entry) => entry.id === "IC_1"),
        false,
      );
    }),
);

it.effect(
  "an older page of a pull request's conversation read empty below a deleted entry reads the conversation whole again rather than hiding the earlier comments",
  () =>
    Effect.gen(function* () {
      const asked: (ConversationPaging | undefined)[] = [];

      const harness = yield* subject({
        pullRequests: {
          overviewConversation: (_key, paging) =>
            Effect.sync(() => {
              asked.push(paging);

              return paging?.page === CONVERSATION_PAGE.OLDER
                ? { pullRequest: { reviewers: [], conversation: [], earlier: 0 } }
                : NEWEST_PAGE;
            }),
        },
      });

      yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold({
        part: PULL_REQUEST_PART.CONVERSATION,
        ...RELAY_PULL_REQUEST,
      });
      yield* settled;

      const older = yield* harness.acts.PULL_REQUESTS_CONVERSATION_OLDER({
        ...RELAY_PULL_REQUEST,
        before: "IC_3",
      });

      yield* settled;
      assert.deepEqual(older, { landed: false });
      assert.deepEqual(asked.at(-1), { page: CONVERSATION_PAGE.NEWEST, cursor: undefined });
      assert.equal(relayConversation(harness)?.earlier, 2);
    }),
);

it.effect(
  "a conversation kept trimmed to fewer entries than its cursor vouches for is asked whole on the next launch, so its earlier count stands",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const asked: (string | undefined)[] = [];

      const comments = (from: number, to: number) =>
        Array.from({ length: to - from }, (_, index) => conversationEntry(`IC_${from + index}`));

      const launch = (
        answers: (cursor: string | undefined) => RepositoryOverviewConversationAnswerView,
      ) =>
        Effect.gen(function* () {
          const harness = yield* subject({
            held: store,
            pullRequests: {
              overviewConversation: (_key, paging) =>
                Effect.sync(() => {
                  asked.push(paging?.cursor);

                  return answers(paging?.cursor);
                }),
            },
          });

          const part = { part: PULL_REQUEST_PART.CONVERSATION, ...RELAY_PULL_REQUEST };

          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
              yield* settled;
              yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part);
              yield* settled;
            }),
          );
          yield* settled;
        });

      yield* launch((cursor) => ({
        pullRequest:
          cursor === undefined
            ? { reviewers: [], conversation: comments(0, 100), earlier: 0, cursor: "c-1" }
            : {
                reviewers: [],
                conversation: comments(100, 101),
                earlier: 0,
                cursor: "c-2",
                after: "IC_99",
              },
      }));
      asked.length = 0;

      yield* launch((cursor) => ({
        pullRequest:
          cursor === undefined
            ? { reviewers: [], conversation: comments(1, 101), earlier: 1, cursor: "c-3" }
            : { reviewers: [], conversation: [], earlier: 0, cursor: "c-2", after: "IC_100" },
      }));

      assert.equal(asked[0], undefined);
    }),
);

it.effect(
  "a pull request's viewed marks kept on one launch draw on the next before the service answers",
  () =>
    Effect.gen(function* () {
      const marks = {
        outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
        files: [{ path: "src/relay.ts", state: FILE_VIEWED_STATE.VIEWED }],
      };

      const part = { part: PULL_REQUEST_PART.VIEWED, ...RELAY_PULL_REQUEST };

      const store = memoryKept();

      const first = yield* subject({
        held: store,
        pullRequests: { viewed: () => Effect.succeed(marks) },
      });

      yield* Effect.scoped(
        Effect.andThen(first.acts.PULL_REQUESTS_PART_FOLLOW.hold(part), settled),
      );
      yield* settled;

      const next = yield* subject({
        held: store,
        pullRequests: { viewed: () => Effect.never },
      });

      const relaunched = yield* Effect.scoped(
        Effect.gen(function* () {
          yield* next.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
          yield* settled;

          const told = next.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED).at(-1);

          return told?.[WORKSPACE_ID]?.["acme/relay"]?.["42"]?.rows;
        }),
      );

      assert.deepEqual(relaunched, marks);
    }),
);

it.effect(
  "a viewed mark GitHub took answers once the marks were read again, so the mark drawn and kept across a launch is the one changed",
  () =>
    Effect.gen(function* () {
      let state: FileViewedState = FILE_VIEWED_STATE.VIEWED;
      const part = { part: PULL_REQUEST_PART.VIEWED, ...RELAY_PULL_REQUEST };

      const harness = yield* subject({
        held: memoryKept(),
        pullRequests: {
          viewed: () =>
            Effect.sync(() => ({
              outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
              files: [{ path: "src/relay.ts", state }],
            })),
          action: () =>
            Effect.sync(() => {
              state = FILE_VIEWED_STATE.UNVIEWED;

              return { outcome: PULL_REQUEST_WRITE_OUTCOME.DONE };
            }),
        },
      });

      const drawn = yield* Effect.scoped(
        Effect.gen(function* () {
          yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
          yield* settled;
          yield* harness.acts.PULL_REQUESTS_ACTION({
            ...RELAY_PULL_REQUEST,
            request: { action: PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED, path: "src/relay.ts" },
          });

          return harness.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED).at(-1)?.[
            WORKSPACE_ID
          ]?.["acme/relay"]?.["42"]?.rows;
        }),
      );

      assert.deepEqual(drawn, {
        outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
        files: [{ path: "src/relay.ts", state: FILE_VIEWED_STATE.UNVIEWED }],
      });
    }),
);

it.effect("the read a viewed mark GitHub took asks keeps the marks drawn where it fails", () =>
  Effect.gen(function* () {
    let reads = 0;

    const marks = {
      outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
      files: [{ path: "src/relay.ts", state: FILE_VIEWED_STATE.VIEWED }],
    };

    const harness = yield* subject({
      pullRequests: {
        viewed: () =>
          Effect.sync(() => {
            reads += 1;

            return reads === 1 ? marks : { failure: AGENT_CALL_FAILURE.UNANSWERED };
          }),
        action: () => Effect.succeed({ outcome: PULL_REQUEST_WRITE_OUTCOME.DONE }),
      },
    });

    const drawn = yield* Effect.scoped(
      Effect.gen(function* () {
        yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.hold({
          part: PULL_REQUEST_PART.VIEWED,
          ...RELAY_PULL_REQUEST,
        });
        yield* settled;
        yield* harness.acts.PULL_REQUESTS_ACTION({
          ...RELAY_PULL_REQUEST,
          request: { action: PULL_REQUEST_ACTION.MARK_FILE_VIEWED, path: "src/other.ts" },
        });
        yield* settled;

        return harness.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED).at(-1)?.[
          WORKSPACE_ID
        ]?.["acme/relay"]?.["42"]?.rows;
      }),
    );

    assert.deepEqual(drawn, marks);
  }),
);

it.effect(
  "an agent's published pull request kept on one launch gives way to the service refusing the agent on the next",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();

      const launch = (agentClient?: NonNullable<Parameters<typeof subject>[0]>["agentClient"]) =>
        Effect.gen(function* () {
          const harness = yield* subject({
            ...LISTED,
            held: store,
            ...(agentClient === undefined ? undefined : { agentClient }),
          });

          return yield* Effect.scoped(
            Effect.gen(function* () {
              yield* harness.acts.AGENTS_PULL_REQUEST_FOLLOW.hold({ agentId: AGENT_ID });
              yield* settled;

              return harness.pullRequestParts(LIVE_READ.PULL_REQUEST_PUBLISHED).at(-1)?.[AGENT_ID]
                ?.rows;
            }),
          );
        });

      yield* launch();
      yield* settled;

      const drawn = yield* launch({
        pullRequest: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
      });

      assert.deepEqual(drawn, { failure: AGENT_CALL_FAILURE.NOT_FOUND });
    }),
);

const OLDER_TASK_ID = "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f70";

function olderItem(id: string, key: string, days: number): InboxItem {
  return {
    ...LIVE_ITEM,
    id,
    key,
    title: `${key}?`,
    needsReply: false,
    status: INBOX_STATUS.CLOSED,
    updatedAt: ITEM.updatedAt - days * 86_400_000,
  };
}

const RENAME_ITEM = olderItem("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e", "rename-flag", 40);
const STANDUP_ITEM = olderItem("8c9d0e1f-2a3b-4c4d-9e5f-6a7b8c9d0e1f", "standup", 41);
const DEMO_ITEM = olderItem("9d0e1f2a-3b4c-4d5e-8f6a-7b8c9d0e1f2a", "demo", 42);
const RETRO_ITEM = olderItem("0e1f2a3b-4c5d-4e6f-9a7b-8c9d0e1f2a3b", "retro", 43);
const TRIAGE_ITEM = olderItem("1f2a3b4c-5d6e-4f7a-8b9c-0d1e2f3a4b5c", "triage", 41.5);

function olderPage(items: readonly InboxItem[], next?: string) {
  return {
    stamps: items.map((item) => stampOf(item, OLDER_TASK_ID)),
    items: items.map((item) => ({ ...ITEM_ROW, ...item })),
    tasks: [planListRow(OLDER_TASK_ID, "Rename the flag")],
    agents: [agentListRow(OLDER_TASK_ID, 1_000)],
    ...(next === undefined ? undefined : { next }),
  };
}

function olderTold(told: WireValue | undefined) {
  const rows = isRecord(told) && isRecord(told.rows) ? told.rows : undefined;
  const tasks = rows === undefined ? undefined : rows[INBOX_SCOPE_KIND.TASK];
  const items = isRecord(tasks) ? tasks[OLDER_TASK_ID] : undefined;

  return {
    ids: (isWireArray(items) ? items : []).map((item) => (isRecord(item) ? item.id : undefined)),
    kept: isRecord(told) && told.kept === true,
  };
}

function olderTitles(told: WireValue | undefined) {
  const rows = isRecord(told) && isRecord(told.rows) ? told.rows : undefined;
  const tasks = rows === undefined ? undefined : rows[INBOX_SCOPE_KIND.TASK];
  const items = isRecord(tasks) ? tasks[OLDER_TASK_ID] : undefined;

  return (isWireArray(items) ? items : []).map((item) => (isRecord(item) ? item.title : undefined));
}

it.effect(
  "an older page read for a workspace the feed has since left draws nothing over the pages read after it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;

      const answered = yield* Deferred.make<void>();

      harness.answerOlder(
        undefined,
        olderPage([{ ...RENAME_ITEM, title: "Rename the flag, as it stood" }]),
        Deferred.await(answered),
      );

      const left = yield* Effect.forkChild(
        harness.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-design" }),
      );

      yield* settled;
      harness.answerOlder(undefined, olderPage([RENAME_ITEM]));

      const shown = yield* Effect.forkChild(
        harness.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-personal" }),
      );

      yield* settled;
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(left);
      yield* Fiber.join(shown);

      assert.deepEqual(olderTitles(harness.olderItems().at(-1)), [RENAME_ITEM.title]);
    }),
);

it.effect(
  "each workspace keeps the older items its pages drew while the feed shows another, and coming back re-reads them, letting go of one gone from the service meanwhile",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      const personal = { workspaceId: "workspace-personal" };

      harness.answerOlder(undefined, olderPage([RENAME_ITEM, STANDUP_ITEM], "page-2"));
      harness.answerOlder("page-2", olderPage([DEMO_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE(personal);
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({ ...personal, before: "page-2" });

      harness.answerOlder(undefined, olderPage([RETRO_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-design" });

      harness.answerOlder(undefined, olderPage([RENAME_ITEM, DEMO_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE(personal);

      assert.deepEqual(olderTold(harness.olderItems().at(-1)).ids, [
        RENAME_ITEM.id,
        DEMO_ITEM.id,
        RETRO_ITEM.id,
      ]);
    }),
);

it.effect(
  "an older page asked with a cursor the window has moved past is still settled by the next read of its workspace's pages",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      const personal = { workspaceId: "workspace-personal" };

      harness.answerOlder(undefined, olderPage([RENAME_ITEM], "page-2"));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE(personal);
      harness.answerOlder("page-moved", olderPage([STANDUP_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({ ...personal, before: "page-moved" });

      harness.answerOlder(undefined, olderPage([RENAME_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE(personal);

      assert.deepEqual(olderTold(harness.olderItems().at(-1)).ids, [RENAME_ITEM.id]);
    }),
);

it.effect(
  "an older item a workspace's earlier pages drew, past where coming back re-reads them, is still let go of by the page that reaches it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      yield* harness.open;
      yield* settled;
      const personal = { workspaceId: "workspace-personal" };

      harness.answerOlder(undefined, olderPage([DEMO_ITEM], "page-2"));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE(personal);

      harness.answerOlder(undefined, olderPage([RENAME_ITEM], "page-2"));
      harness.answerOlder("page-2", olderPage([STANDUP_ITEM], "page-3"));
      harness.answerOlder("page-3", olderPage([TRIAGE_ITEM], "page-4"));
      harness.answerOlder("page-4", olderPage([RETRO_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE(personal);
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({ ...personal, before: "page-4" });

      assert.deepEqual(olderTold(harness.olderItems().at(-1)).ids, [
        RENAME_ITEM.id,
        STANDUP_ITEM.id,
        TRIAGE_ITEM.id,
        RETRO_ITEM.id,
      ]);
    }),
);

function olderLaunch(stateRoot: string) {
  return Effect.gen(function* () {
    const store = yield* localStore(stateRoot);
    const launch = yield* subject({ held: store.local.held });
    launch.sealItems(LIVE_ANSWERED);
    yield* store.local.open("user-dana", launch.refused);
    yield* launch.open;
    yield* settled;

    return { ...launch, quit: store.quit };
  });
}

function olderReadTwoPages(stateRoot: string) {
  return Effect.gen(function* () {
    const before = yield* olderLaunch(stateRoot);
    before.answerOlder(undefined, olderPage([RENAME_ITEM], "page-2"));
    before.answerOlder("page-2", olderPage([STANDUP_ITEM, DEMO_ITEM], "page-3"));
    yield* before.acts.AGENTS_INBOX_OLDER_PAGE({});
    yield* before.acts.AGENTS_INBOX_OLDER_PAGE({ before: "page-2" });
    yield* before.quit;
  });
}

it.effect(
  "All's older items read before a relaunch draw at once with the task they stand on, the pages read again let go of one deleted since without moving the rest, All pages on past them, and another workspace pages from its own first page",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-older-");
      yield* olderReadTwoPages(stateRoot);

      const after = yield* olderLaunch(stateRoot);
      after.answerOlder(undefined, olderPage([RENAME_ITEM], "page-2"));
      after.answerOlder("page-2", olderPage([DEMO_ITEM], "page-3"));
      after.answerOlder("page-3", olderPage([RETRO_ITEM]));

      assert.deepEqual(yield* after.acts.AGENTS_INBOX_OLDER_PAGE({}), { next: "page-3" });
      const [kept, ...told] = after.olderItems();
      const drawn = olderTold(kept);
      assert.deepEqual(drawn, {
        ids: [RENAME_ITEM.id, STANDUP_ITEM.id, DEMO_ITEM.id],
        kept: true,
      });
      assert.deepEqual(
        after.coldDrawn[0]?.tasks.map((task) => task.id),
        [OLDER_TASK_ID],
        "the task they stand on is drawn before the service answers",
      );
      assert.deepEqual(olderTold(told.at(-1)), {
        ids: [RENAME_ITEM.id, DEMO_ITEM.id],
        kept: false,
      });

      assert.deepEqual(yield* after.acts.AGENTS_INBOX_OLDER_PAGE({ before: "page-3" }), {});
      assert.deepEqual(olderTold(after.olderItems().at(-1)).ids, [
        RENAME_ITEM.id,
        DEMO_ITEM.id,
        RETRO_ITEM.id,
      ]);
      assert.deepEqual(
        after.asked.filter((each) => each.startsWith("inbox-older:")),
        ["inbox-older:", "inbox-older:page-2", "inbox-older:page-3"],
      );

      yield* after.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-elsewhere" });
      assert.deepEqual(
        after.asked.filter((each) => each.startsWith("inbox-older:")).slice(3),
        ["inbox-older:"],
        "another workspace pages from its own first page, never past All's",
      );
      yield* after.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect.each([INBOX_KEEPING.LEAN, INBOX_KEEPING.WHOLE])(
  "a settled item that leaves the live set, dropped by a launch's first read after the last launch or a build that kept thirty days, or answered gone by a later read, even while an older page is out, is drawn among the older items until an older page of the feed's workspace asked after it confirms or lets it go (%s keeping)",
  (keeping) =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-demoted-");
      const quit = yield* Scope.make();
      const before = yield* Scope.provide(quit)(keptLaunch(root, { keeping: () => keeping }));
      before.sealItems(LIVE_ANSWERED);
      deliverItems(
        before.live,
        [
          stampOf(ITEM, TASK_ID),
          stampOf(DEMO_ITEM, OLDER_TASK_ID),
          stampOf(RETRO_ITEM, OLDER_TASK_ID),
          stampOf(STANDUP_ITEM, OLDER_TASK_ID),
        ],
        [ITEM, DEMO_ITEM, RETRO_ITEM, STANDUP_ITEM],
      );
      yield* before.open;
      yield* settled;
      yield* Scope.close(quit, Exit.void);

      const after = yield* keptLaunch(root, { keeping: () => keeping });
      after.sealItems(LIVE_ANSWERED);
      deliverItems(
        after.live,
        [
          stampOf(ITEM, TASK_ID),
          stampOf(RETRO_ITEM, OLDER_TASK_ID),
          stampOf(STANDUP_ITEM, OLDER_TASK_ID),
        ],
        [ITEM, RETRO_ITEM, STANDUP_ITEM],
      );
      yield* after.open;
      yield* settled;

      assert.deepEqual(olderTold(after.olderItems().at(-1)), { ids: [DEMO_ITEM.id], kept: true });

      deliverItems(
        after.live,
        [stampOf(ITEM, TASK_ID), stampOf(STANDUP_ITEM, OLDER_TASK_ID)],
        [ITEM, STANDUP_ITEM],
      );
      yield* nextPoll;

      assert.deepEqual(olderTold(after.olderItems().at(-1)), {
        ids: [DEMO_ITEM.id, RETRO_ITEM.id],
        kept: true,
      });

      const answered = yield* Deferred.make<void>();
      after.answerOlder(undefined, olderPage([RENAME_ITEM]), Deferred.await(answered));

      const paging = yield* Effect.forkChild(
        after.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: WORKSPACE_ID }),
      );

      yield* settled;
      deliverItems(after.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;
      yield* Deferred.succeed(answered, undefined);
      yield* Fiber.join(paging);

      assert.deepEqual(olderTold(after.olderItems().at(-1)), {
        ids: [RENAME_ITEM.id, STANDUP_ITEM.id],
        kept: true,
      });
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "an item that leaves the live set with its task out of the member's reach is never drawn among the older items, whether the task list or the items read learns of it first",
  () =>
    Effect.gen(function* () {
      const lost = new Set<string>();
      const moves = yield* Queue.unbounded<void>();

      const harness = yield* subject({
        reaches: { ...REACHES_ALL, task: (taskId) => !lost.has(taskId) },
        taskListMoves: Effect.succeed(Stream.fromQueue(moves)),
      });

      harness.sealItems(LIVE_ANSWERED);
      deliverItems(
        harness.live,
        [
          stampOf(ITEM, TASK_ID),
          stampOf(DEMO_ITEM, OLDER_TASK_ID),
          stampOf(RETRO_ITEM, OLDER_TASK_ID),
        ],
        [ITEM, DEMO_ITEM, RETRO_ITEM],
      );
      yield* harness.open;
      yield* settled;

      deliverItems(
        harness.live,
        [stampOf(ITEM, TASK_ID), stampOf(RETRO_ITEM, OLDER_TASK_ID)],
        [ITEM, RETRO_ITEM],
      );
      yield* nextPoll;
      assert.deepEqual(olderTold(harness.olderItems().at(-1)).ids, [DEMO_ITEM.id]);

      lost.add(OLDER_TASK_ID);
      yield* Queue.offer(moves, undefined);
      yield* settled;
      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;

      assert.deepEqual(olderTold(harness.olderItems().at(-1)).ids, []);
    }),
);

it.effect(
  "an older item is settled only by its own workspace's older pages, stays while its workspace is in reach though its task left the list, and is let go once that workspace leaves reach, whichever workspace the feed pages",
  () =>
    Effect.gen(function* () {
      const lost = new Set<string>();
      const moves = yield* Queue.unbounded<void>();

      const harness = yield* subject({
        reaches: {
          workspace: (workspaceId) => !lost.has(workspaceId),
          task: () => false,
          agent: () => false,
        },
        itemHome: (row) => (row.id === DEMO_ITEM.id ? "workspace-design" : "workspace-personal"),
        taskListMoves: Effect.succeed(Stream.fromQueue(moves)),
      });

      harness.sealItems(LIVE_ANSWERED);
      deliverItems(
        harness.live,
        [stampOf(ITEM, TASK_ID), stampOf(DEMO_ITEM, OLDER_TASK_ID)],
        [ITEM, DEMO_ITEM],
      );
      yield* harness.open;
      yield* settled;

      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;
      assert.deepEqual(olderTold(harness.olderItems().at(-1)).ids, [DEMO_ITEM.id]);

      harness.answerOlder(undefined, olderPage([RENAME_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-personal" });

      assert.deepEqual(
        olderTold(harness.olderItems().at(-1)).ids,
        [RENAME_ITEM.id, DEMO_ITEM.id],
        "a page of another workspace never settles the demoted item",
      );

      harness.answerOlder(undefined, olderPage([]), Effect.never);

      const paging = yield* Effect.forkChild(
        harness.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-design" }),
      );

      yield* settled;
      lost.add("workspace-personal");
      yield* Queue.offer(moves, undefined);
      yield* settled;

      assert.deepEqual(
        olderTold(harness.olderItems().at(-1)).ids,
        [DEMO_ITEM.id],
        "a workspace that leaves reach takes the older items an earlier page drew",
      );

      yield* Fiber.interrupt(paging);
    }),
);

it.effect(
  "an older item that comes back into the live set no longer waits on an older page, so an older page that cannot reach it leaves the older items confirmed",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealItems(LIVE_ANSWERED);
      deliverItems(
        harness.live,
        [stampOf(ITEM, TASK_ID), stampOf(DEMO_ITEM, OLDER_TASK_ID)],
        [ITEM, DEMO_ITEM],
      );
      yield* harness.open;
      yield* settled;

      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;
      assert.deepEqual(olderTold(harness.olderItems().at(-1)), { ids: [DEMO_ITEM.id], kept: true });

      deliverItems(
        harness.live,
        [stampOf(ITEM, TASK_ID), stampOf(DEMO_ITEM, OLDER_TASK_ID)],
        [ITEM, DEMO_ITEM],
      );
      yield* nextPoll;
      assert.deepEqual(olderTold(harness.olderItems().at(-1)), { ids: [], kept: false });

      harness.answerOlder(undefined, olderPage([RENAME_ITEM], "page-2"));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({});

      assert.deepEqual(olderTold(harness.olderItems().at(-1)), {
        ids: [RENAME_ITEM.id],
        kept: false,
      });
    }),
);

it.effect(
  "an item that leaves the live set while only every workspace's older items were paged is settled by their next read, though its own workspace's first page never landed",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ itemHome: () => "workspace-design" });
      harness.sealItems(LIVE_ANSWERED);
      deliverItems(
        harness.live,
        [stampOf(ITEM, TASK_ID), stampOf(DEMO_ITEM, OLDER_TASK_ID)],
        [ITEM, DEMO_ITEM],
      );
      yield* harness.open;
      yield* settled;

      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-design" });
      harness.answerOlder(undefined, olderPage([RENAME_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({});

      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;
      yield* settled;

      assert.deepEqual(olderTold(harness.olderItems().at(-1)), {
        ids: [RENAME_ITEM.id],
        kept: false,
      });
    }),
);

it.effect(
  "an item waiting on an older page goes back to every workspace's older items when its own workspace's first page fails, so their next page settles it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ itemHome: () => "workspace-design" });
      harness.sealItems(LIVE_ANSWERED);
      deliverItems(
        harness.live,
        [stampOf(ITEM, TASK_ID), stampOf(DEMO_ITEM, OLDER_TASK_ID)],
        [ITEM, DEMO_ITEM],
      );
      yield* harness.open;
      yield* settled;

      deliverItems(harness.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({ workspaceId: "workspace-design" });

      harness.answerOlder(undefined, olderPage([RENAME_ITEM]));
      yield* harness.acts.AGENTS_INBOX_OLDER_PAGE({});

      assert.deepEqual(olderTold(harness.olderItems().at(-1)), {
        ids: [RENAME_ITEM.id],
        kept: false,
      });
    }),
);

function olderUnread(told: WireValue | undefined) {
  const rows = isRecord(told) && isRecord(told.rows) ? told.rows : undefined;
  const tasks = rows === undefined ? undefined : rows[INBOX_SCOPE_KIND.TASK];
  const items = isRecord(tasks) ? tasks[OLDER_TASK_ID] : undefined;

  return (isWireArray(items) ? items : []).map((item) =>
    isRecord(item) ? item.unread : undefined,
  );
}

it.effect.each([INBOX_KEEPING.LEAN, INBOX_KEEPING.WHOLE])(
  "an item read while it leaves the live set is drawn among the older items as read once the read is confirmed (%s keeping)",
  (keeping) =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-demoted-read-");
      const launch = yield* keptLaunch(root, { keeping: () => keeping });
      const unread: InboxItem = { ...DEMO_ITEM, unread: true };
      launch.sealItems(LIVE_ANSWERED);
      deliverItems(
        launch.live,
        [stampOf(ITEM, TASK_ID), stampOf(unread, OLDER_TASK_ID)],
        [ITEM, unread],
      );
      yield* launch.open;
      yield* settled;

      launch.leaveWritesUnanswered(true);

      const marked = yield* Effect.forkChild(
        launch.acts.AGENTS_INBOX_READ_STATE({ itemId: unread.id, unread: false }),
      );

      yield* settled;
      deliverItems(launch.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;
      assert.deepEqual(olderUnread(launch.olderItems().at(-1)), [false]);

      launch.leaveWritesUnanswered(false);
      yield* launch.pool.resend;
      yield* Fiber.join(marked);
      deliverItems(launch.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;

      assert.deepEqual(olderUnread(launch.olderItems().at(-1)), [false]);
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect.each([INBOX_KEEPING.LEAN, INBOX_KEEPING.WHOLE])(
  "an unread item a later read answers gone, as one read on another device is, is drawn among the older items as read (%s keeping)",
  (keeping) =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-read-elsewhere-");
      const launch = yield* keptLaunch(root, { keeping: () => keeping });
      const unread: InboxItem = { ...DEMO_ITEM, unread: true };
      launch.sealItems(LIVE_ANSWERED);
      deliverItems(
        launch.live,
        [stampOf(ITEM, TASK_ID), stampOf(unread, OLDER_TASK_ID)],
        [ITEM, unread],
      );
      yield* launch.open;
      yield* settled;

      deliverItems(launch.live, [stampOf(ITEM, TASK_ID)], [ITEM]);
      yield* nextPoll;

      assert.deepEqual(olderUnread(launch.olderItems().at(-1)), [false]);
    }).pipe(Effect.provide(keptPlatform)),
);

function threadRow(root: string, latestSeq: number) {
  return {
    agentId: AGENT_ID,
    rootId: root,
    rootSeq: latestSeq,
    latestSeq,
    replyCount: 0,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: NOW + latestSeq,
    unread: true,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
  };
}

function rootRow(root: string, seq: number) {
  return {
    agentId: AGENT_ID,
    id: root,
    seq,
    clientKey: `key-${root}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: "Cut the release?",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: NOW + seq,
    editedAt: null,
  };
}

function threadsRows(threads: readonly (readonly [root: number, latestSeq: number])[]) {
  return {
    threads: threads.map(([root, latestSeq]) => threadRow(`root-${root}`, latestSeq)),
    messages: threads.map(([root]) => rootRow(`root-${root}`, root)),
  };
}

function threadsDown(from: number, to: number): readonly (readonly [number, number])[] {
  return Array.from({ length: from - to + 1 }, (_, at) => [from - at, from - at] as const);
}

const NEWEST_SEQ = 151;
const NEWEST_BEFORE = NEWEST_SEQ - MANAGER_THREADS_PAGE + 1;
const OLDER_BEFORE = NEWEST_SEQ - 2 * MANAGER_THREADS_PAGE + 1;
const OLDER_ROOT = OLDER_BEFORE + 8;

function newestThreads(top = NEWEST_SEQ) {
  return threadsDown(top, top - MANAGER_THREADS_PAGE);
}

function olderThreads() {
  return threadsDown(NEWEST_BEFORE - 1, OLDER_BEFORE - 1);
}

function toldThreads(harness: { readonly managerThreads: () => readonly AppManagerThreads[] }) {
  const page = harness.managerThreads().at(-1)?.["user-dana"]?.rows;

  return { roots: page?.threads.map((thread) => thread.rootId), before: page?.before };
}

it.effect(
  "a newest page of Manager threads is joined onto the older page read on scroll, and only the thread the service moved moves",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.live.managerThreads.set(threadsRows(newestThreads()));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;

      harness.live.managerThreadsOlder.set(threadsRows(olderThreads()));
      const older = yield* harness.acts.AGENTS_MANAGER_THREADS_OLDER({ before: NEWEST_BEFORE });

      harness.live.managerThreads.set(
        threadsRows([[OLDER_ROOT, NEWEST_SEQ + 9], ...threadsDown(NEWEST_SEQ, NEWEST_BEFORE)]),
      );
      yield* nextPoll;

      const stood = threadsDown(NEWEST_SEQ, OLDER_BEFORE)
        .map(([root]) => `root-${root}`)
        .filter((root) => root !== `root-${OLDER_ROOT}`);

      assert.deepEqual(older, { landed: true });
      assert.deepEqual(toldThreads(harness), {
        roots: [`root-${OLDER_ROOT}`, ...stood],
        before: OLDER_BEFORE,
      });
    }),
);

function threadsLaunch(stateRoot: string) {
  return Effect.gen(function* () {
    const store = yield* localStore(stateRoot);
    const launch = yield* subject({ held: store.local.held });
    yield* store.local.open("user-dana", launch.refused);
    yield* launch.open;

    return { ...launch, quit: store.quit };
  });
}

function threadRoots(from: number, to: number): readonly string[] {
  return threadsDown(from, to).map(([root]) => `root-${root}`);
}

const RELAUNCH_SEQ = 260;
const RELAUNCH_BEFORE = RELAUNCH_SEQ - MANAGER_THREADS_PAGE + 1;
const GAP_NEW_SEQ = RELAUNCH_SEQ - MANAGER_THREADS_PAGE - 10;
const GAP_READ_ROOT = `root-${NEWEST_SEQ - 1}`;
const GAP_REPLIED_ROOT = `root-${NEWEST_SEQ - 3}`;
const GAP_DELETED_ROOT = `root-${NEWEST_SEQ - 5}`;

function relaunchedPastKept() {
  return Effect.gen(function* () {
    const stateRoot = yield* temporaryDirectoryScoped("compose-agents-threads-");
    const before = yield* threadsLaunch(stateRoot);
    before.live.managerThreads.set(threadsRows(newestThreads()));
    before.live.managerThreadsOlder.set(threadsRows(olderThreads()));

    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* before.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
        yield* settled;
        yield* before.acts.AGENTS_MANAGER_THREADS_OLDER({ before: NEWEST_BEFORE });
      }),
    );

    yield* before.quit;
    const after = yield* threadsLaunch(stateRoot);
    after.live.managerThreads.set(threadsRows(newestThreads(RELAUNCH_SEQ)));
    yield* after.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
    yield* settled;
    const kept = after.managerThreads().find((held) => held["user-dana"]?.kept === true);

    return {
      after,
      keptRoots: kept?.["user-dana"]?.rows?.threads.map((thread) => thread.rootId),
      joined: toldThreads(after),
    };
  });
}

function gapRows(
  edit: (thread: ReturnType<typeof threadRow>) => ReturnType<typeof threadRow> | undefined,
) {
  const rows = threadsRows([
    ...threadsDown(RELAUNCH_BEFORE - 1, GAP_NEW_SEQ),
    ...threadsDown(NEWEST_SEQ, NEWEST_SEQ - MANAGER_THREADS_PAGE + 9),
  ]);

  const threads = rows.threads.flatMap((thread) => edit(thread) ?? []);
  const roots = new Set(threads.map((thread) => thread.rootId));

  return { threads, messages: rows.messages.filter((message) => roots.has(message.id)) };
}

function toldThread(
  harness: { readonly managerThreads: () => readonly AppManagerThreads[] },
  root: string,
) {
  return harness
    .managerThreads()
    .at(-1)
    ?.["user-dana"]?.rows?.threads.find((thread) => thread.rootId === root);
}

it.effect(
  "Manager threads read past the newest page before a relaunch draw at once, and a newest page that moved past them all keeps each one drawn, reading the threads between before those under them",
  () =>
    Effect.gen(function* () {
      const { after, keptRoots, joined } = yield* relaunchedPastKept();

      after.live.managerThreadsOlder.set(
        gapRows((thread) => {
          if (thread.rootId === GAP_DELETED_ROOT) return undefined;

          return thread.rootId === GAP_READ_ROOT ? { ...thread, unread: false } : thread;
        }),
      );

      const gap = yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: RELAUNCH_BEFORE });
      yield* nextPoll;

      assert.deepEqual(
        {
          keptRoots,
          joined,
          gap,
          read: toldThread(after, GAP_READ_ROOT)?.unread,
          filled: toldThreads(after),
        },
        {
          keptRoots: threadRoots(NEWEST_SEQ, OLDER_BEFORE),
          joined: {
            roots: [
              ...threadRoots(RELAUNCH_SEQ, RELAUNCH_BEFORE),
              ...threadRoots(NEWEST_SEQ, OLDER_BEFORE),
            ],
            before: RELAUNCH_BEFORE,
          },
          gap: { landed: true },
          read: false,
          filled: {
            roots: [
              ...threadRoots(RELAUNCH_SEQ, GAP_NEW_SEQ),
              ...threadRoots(NEWEST_SEQ, OLDER_BEFORE).filter((root) => root !== GAP_DELETED_ROOT),
            ],
            before: OLDER_BEFORE,
          },
        },
      );
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a kept thread the gap's page skips because it took a reply as the page was read stays drawn when more than a page of threads moved past it since",
  () =>
    Effect.gen(function* () {
      const { after } = yield* relaunchedPastKept();
      after.live.managerThreadsOlder.set(
        gapRows((thread) => (thread.rootId === GAP_REPLIED_ROOT ? undefined : thread)),
      );
      const liveRead = after.client.liveRead;

      vi.spyOn(after.client, "liveRead").mockImplementation((read, params, poll) =>
        params.before === undefined
          ? liveRead(read, params, poll)
          : Effect.tap(liveRead(read, params, poll), () =>
              Effect.sync(() => after.live.managerThreads.set(threadsRows(newestThreads(400)))),
            ),
      );

      yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: RELAUNCH_BEFORE });
      yield* nextPoll;

      assert.ok(toldThread(after, GAP_REPLIED_ROOT));
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a kept thread the gap's page skips as deleted goes once a later page closes the gap a newest page opened over it",
  () =>
    Effect.gen(function* () {
      const { after } = yield* relaunchedPastKept();
      after.live.managerThreadsOlder.set(
        gapRows((thread) => (thread.rootId === GAP_DELETED_ROOT ? undefined : thread)),
      );
      const liveRead = after.client.liveRead;

      vi.spyOn(after.client, "liveRead").mockImplementation((read, params, poll) =>
        params.before === undefined
          ? liveRead(read, params, poll)
          : Effect.tap(liveRead(read, params, poll), () =>
              Effect.sync(() =>
                after.live.managerThreads.set(
                  threadsRows(newestThreads(RELAUNCH_SEQ + MANAGER_THREADS_PAGE + 1)),
                ),
              ),
            ),
      );

      yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: RELAUNCH_BEFORE });
      yield* nextPoll;
      const pending = toldThread(after, GAP_DELETED_ROOT) !== undefined;
      vi.restoreAllMocks();
      after.live.managerThreadsOlder.set(threadsRows(newestThreads(RELAUNCH_SEQ + 1)));
      yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: RELAUNCH_SEQ + 2 });
      yield* nextPoll;

      assert.deepEqual(
        { pending, gone: toldThread(after, GAP_DELETED_ROOT) === undefined },
        { pending: true, gone: true },
      );
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a kept thread the account marks read while the gap over it is read stays read once the gap's page lands",
  () =>
    Effect.gen(function* () {
      const { after } = yield* relaunchedPastKept();
      after.live.managerThreadsOlder.set(gapRows((thread) => thread));
      const opened = yield* Deferred.make<void>();
      const liveRead = after.client.liveRead;

      vi.spyOn(after.client, "liveRead").mockImplementation((read, params, poll) =>
        params.before === undefined
          ? liveRead(read, params, poll)
          : Effect.andThen(Deferred.await(opened), liveRead(read, params, poll)),
      );

      const reading = yield* Effect.forkChild(
        after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: RELAUNCH_BEFORE }),
      );

      yield* settled;

      yield* after.acts.AGENTS_MARK_READ({
        agentId: AGENT_ID,
        readMark: READ_MARK.READ,
        thread: GAP_READ_ROOT,
      });

      yield* Deferred.succeed(opened, undefined);
      yield* Fiber.join(reading);
      after.live.managerThreads.set(threadsRows(newestThreads(RELAUNCH_SEQ + 1)));
      yield* nextPoll;

      assert.equal(toldThread(after, GAP_READ_ROOT)?.unread, false);
    }).pipe(Effect.provide(localPlatform)),
);

const MENTIONING_REPLY = {
  ...rootRow(`reply-${OLDER_ROOT}`, 1000),
  threadRoot: `root-${OLDER_ROOT}`,
  text: "Ready when [@Dana](https://vespin.dev/stage/person/user-dana) is.",
  createdAt: NOW - 1000,
};

function threadReasonOf(
  harness: { readonly managerThreads: () => readonly AppManagerThreads[] },
  root: string,
) {
  const thread = toldThread(harness, root);
  assert.ok(thread, `${root} is still held`);

  return managerThreadReason(thread, [], "user-dana", NOW)?.words;
}

it.effect(
  "a thread read past the newest page that mentioned the account says so only while the mention stands unread",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.live.managerThreads.set(threadsRows(newestThreads()));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;

      const older = threadsRows(olderThreads());

      harness.live.managerThreadsOlder.set({
        threads: older.threads.map((thread) =>
          thread.rootId === MENTIONING_REPLY.threadRoot
            ? { ...thread, replyCount: 1, mentionsUnread: true }
            : thread,
        ),
        messages: [...older.messages, MENTIONING_REPLY],
      });

      yield* harness.acts.AGENTS_MANAGER_THREADS_OLDER({ before: NEWEST_BEFORE });
      const mentioned = threadReasonOf(harness, MENTIONING_REPLY.threadRoot);
      const mark = { agentId: AGENT_ID, thread: MENTIONING_REPLY.threadRoot };

      yield* harness.acts.AGENTS_MARK_READ({ ...mark, readMark: READ_MARK.READ });
      yield* nextPoll;
      const read = threadReasonOf(harness, MENTIONING_REPLY.threadRoot);

      yield* harness.acts.AGENTS_MARK_READ({
        ...mark,
        readMark: READ_MARK.UNREAD,
        unreadFrom: { messageId: MENTIONING_REPLY.id, sentAt: MENTIONING_REPLY.createdAt },
      });

      yield* nextPoll;
      const unread = threadReasonOf(harness, MENTIONING_REPLY.threadRoot);
      const mention = FEED_NEED_WORDS[FEED_NEED.MENTION];

      assert.deepEqual(
        { mentioned, read, unread },
        { mentioned: mention, read: undefined, unread: mention },
      );
    }),
);

it.effect(
  "a thread the newest page carried past its end for a mention stops saying so once a newer page leaves it out",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      const newest = threadsRows(newestThreads());
      const claimed = `root-${OLDER_ROOT}`;

      const claiming = threadsRows(threadsDown(OLDER_ROOT, OLDER_ROOT)).threads.map((thread) => ({
        ...thread,
        replyCount: 1,
        mentionsUnread: true,
      }));

      harness.live.managerThreads.set({
        threads: [...newest.threads, ...claiming],
        messages: [...newest.messages, rootRow(claimed, OLDER_ROOT), MENTIONING_REPLY],
      });
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      const mentioned = threadReasonOf(harness, claimed);
      const older = threadsRows(olderThreads());

      harness.live.managerThreadsOlder.set({
        threads: older.threads.map((thread) =>
          thread.rootId === claimed ? (claiming[0] ?? thread) : thread,
        ),
        messages: [...older.messages, MENTIONING_REPLY],
      });

      yield* harness.acts.AGENTS_MANAGER_THREADS_OLDER({ before: NEWEST_BEFORE });
      const moved = threadsRows(newestThreads(NEWEST_SEQ + 1));

      harness.live.managerThreads.set({
        threads: [...moved.threads, ...claiming],
        messages: [...moved.messages, rootRow(claimed, OLDER_ROOT), MENTIONING_REPLY],
      });

      yield* nextPoll;
      const scrolled = toldThreads(harness).roots;

      harness.live.managerThreads.set(newest);
      yield* nextPoll;
      const read = threadReasonOf(harness, claimed);

      assert.deepEqual(
        { mentioned, scrolled, read },
        {
          mentioned: FEED_NEED_WORDS[FEED_NEED.MENTION],
          scrolled: threadRoots(NEWEST_SEQ + 1, OLDER_BEFORE),
          read: undefined,
        },
      );
    }),
);

function chatRow(seq: number) {
  const { agentId: _agentId, ...row } = rootRow(`message-${seq}`, seq);

  return row;
}

function chatRows(from: number, to: number) {
  return { messages: steps(to, from).toReversed().map(chatRow) };
}

function chatLaunch(stateRoot: string) {
  return Effect.gen(function* () {
    const store = yield* localStore(stateRoot);

    const launch = yield* subject({
      held: store.local.held,
      agentListed: () => ({ ...AGENT, workspaceId: "workspace-managers" }),
    });

    yield* store.local.open("user-dana", launch.refused);
    yield* launch.open;

    return { ...launch, quit: store.quit };
  });
}

it.effect(
  "the older page of a Manager's chat read before a relaunch draws at once under the newest",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-chat-");
      const before = yield* chatLaunch(stateRoot);
      before.live.managerChat.set(chatRows(151, 121));
      before.live.managerChatOlder.set(chatRows(121, 92));

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* before.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
          yield* settled;
          yield* before.acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 122 });
        }),
      );

      yield* before.quit;
      const after = yield* chatLaunch(stateRoot);
      yield* after.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      const kept = after.managerChats().at(-1)?.[AGENT_ID];

      assert.deepEqual(
        { kept: kept?.kept, seqs: kept?.rows?.messages.map((message) => message.seq) },
        { kept: true, seqs: steps(92, 151).toReversed() },
      );
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a stored thread whose read is unanswered after a relaunch keeps its rows and says so, through a reaction too",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-thread-");
      const named = { agentId: AGENT_ID, root: "message-1" };
      const before = yield* chatLaunch(stateRoot);
      before.live.managerChatThread.set({ ...chatRows(3, 2), root: [chatRow(1)] });
      yield* Effect.scoped(
        Effect.andThen(before.acts.AGENTS_MANAGER_CHAT_THREAD_FOLLOW.hold(named), settled),
      );
      yield* before.quit;

      const after = yield* chatLaunch(stateRoot);
      after.live.managerChatThread.refuse(OFFLINE);
      yield* after.acts.AGENTS_MANAGER_CHAT_THREAD_FOLLOW.hold(named);
      yield* settled;
      vi.spyOn(after.client, "chatReact").mockReturnValue(Effect.succeed({ changed: true }));
      yield* after.acts.AGENTS_CHAT_REACT({
        agentId: AGENT_ID,
        messageId: "message-3",
        kind: MANAGER_CHAT_REACTION.THUMBS_UP,
        reacted: true,
      });
      const thread = after.managerChatThreads().at(-1)?.[AGENT_ID]?.["message-1"];

      assert.deepEqual(
        {
          kept: thread?.kept,
          failed: thread?.failed,
          seqs: thread?.rows?.messages.map((message) => message.seq),
          reacted: thread?.rows?.messages[0]?.reactions?.length,
        },
        { kept: true, failed: true, seqs: [3, 2], reacted: 1 },
      );
    }).pipe(Effect.provide(localPlatform)),
);

function pinnedRows(...seqs: readonly number[]) {
  return {
    threads: seqs.map((seq) => ({ ...threadRow(`root-${seq}`, seq), pinnedAt: NOW })),
    messages: seqs.map((seq) => ({ ...rootRow(`root-${seq}`, seq), pinnedAt: NOW })),
  };
}

it.effect("a sign-in reopens the pins and the thread a Manager's chat already holds", () =>
  Effect.gen(function* () {
    let account: string | undefined;
    const harness = yield* subject({ accountId: () => account, agentListed: () => AGENT });
    harness.live.managerChatThread.set({ ...chatRows(3, 2), root: [chatRow(1)] });
    harness.live.managerChatPins.set(pinnedRows(1));
    yield* harness.acts.AGENTS_MANAGER_CHAT_THREAD_FOLLOW.hold({
      agentId: AGENT_ID,
      root: "message-1",
    });
    yield* harness.acts.AGENTS_MANAGER_CHAT_PINS_FOLLOW.hold({ agentId: AGENT_ID });
    yield* settled;

    account = "user-dana";
    yield* harness.open;
    yield* settled;
    const thread = harness.managerChatThreads().at(-1)?.[AGENT_ID]?.["message-1"]?.rows;
    const pins = harness.managerChatPins().at(-1)?.[AGENT_ID]?.rows;

    assert.deepEqual(
      {
        replies: thread?.messages.map((message) => message.seq),
        pinned: pins?.threads.map((each) => each.rootId),
      },
      { replies: [3, 2], pinned: ["root-1"] },
    );
  }),
);

it.effect(
  "a Manager's pins read before a relaunch draw at once without one unpinned since, and neither they nor a thread are kept of a deleted Manager",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-pins-");

      const keptPins = (launch: Effect.Success<ReturnType<typeof chatLaunch>>) =>
        Effect.scoped(
          Effect.gen(function* () {
            yield* launch.acts.AGENTS_MANAGER_CHAT_PINS_FOLLOW.hold({ agentId: AGENT_ID });
            const held = launch.managerChatPins().at(-1)?.[AGENT_ID];

            return held?.kept === true ? held.rows?.threads.map((each) => each.rootId) : undefined;
          }),
        );

      const keptThread = (launch: Effect.Success<ReturnType<typeof chatLaunch>>) =>
        Effect.scoped(
          Effect.gen(function* () {
            yield* launch.acts.AGENTS_MANAGER_CHAT_THREAD_FOLLOW.hold({
              agentId: AGENT_ID,
              root: "message-1",
            });

            return launch.managerChatThreads().at(-1)?.[AGENT_ID]?.["message-1"]?.kept === true;
          }),
        );

      const first = yield* chatLaunch(stateRoot);
      first.live.managerChatPins.set(pinnedRows(2, 1));
      first.live.managerChatThread.set({ ...chatRows(3, 2), root: [chatRow(1)] });
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* first.acts.AGENTS_MANAGER_CHAT_PINS_FOLLOW.hold({ agentId: AGENT_ID });
          yield* first.acts.AGENTS_MANAGER_CHAT_THREAD_FOLLOW.hold({
            agentId: AGENT_ID,
            root: "message-1",
          });
          yield* settled;
          yield* first.acts.AGENTS_CHAT_PIN({
            agentId: AGENT_ID,
            messageId: "root-2",
            pinned: false,
          });
        }),
      );
      yield* first.quit;

      const unread = yield* chatLaunch(stateRoot);
      const threadRelaunched = yield* keptThread(unread);
      yield* unread.quit;

      const second = yield* chatLaunch(stateRoot);
      const relaunched = yield* keptPins(second);
      yield* second.acts.AGENTS_DELETE({ agentId: AGENT_ID });
      yield* second.quit;

      const third = yield* chatLaunch(stateRoot);
      const deleted = yield* keptPins(third);
      const threadDeleted = yield* keptThread(third);
      yield* third.quit;

      expect({ relaunched, threadRelaunched, deleted, threadDeleted }).toEqual({
        relaunched: ["root-1"],
        threadRelaunched: true,
        deleted: undefined,
        threadDeleted: false,
      });
    }).pipe(Effect.provide(localPlatform)),
);

it.effect("a deleted Manager leaves no chat, pins or thread held", () =>
  Effect.gen(function* () {
    const harness = yield* subject({ agentListed: () => AGENT });
    harness.live.managerChat.set(chatRows(3, 1));
    harness.live.managerChatPins.set(pinnedRows(1));
    harness.live.managerChatThread.set({ ...chatRows(3, 2), root: [chatRow(1)] });
    yield* harness.open;
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
        yield* harness.acts.AGENTS_MANAGER_CHAT_PINS_FOLLOW.hold({ agentId: AGENT_ID });
        yield* harness.acts.AGENTS_MANAGER_CHAT_THREAD_FOLLOW.hold({
          agentId: AGENT_ID,
          root: "message-1",
        });
        yield* settled;
      }),
    );

    const held = () => ({
      chat: harness.managerChats().at(-1)?.[AGENT_ID] !== undefined,
      pins: harness.managerChatPins().at(-1)?.[AGENT_ID] !== undefined,
      thread: harness.managerChatThreads().at(-1)?.[AGENT_ID]?.["message-1"] !== undefined,
    });

    const before = held();
    yield* harness.acts.AGENTS_DELETE({ agentId: AGENT_ID });

    expect({ before, after: held() }).toEqual({
      before: { chat: true, pins: true, thread: true },
      after: { chat: false, pins: false, thread: false },
    });
  }),
);

it.effect(
  "a message on its way whose row lands in a gap of a Manager's chat is let go as the gap is read",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({
        agentListed: () => ({ ...AGENT, workspaceId: "workspace-managers" }),
      });

      harness.live.managerChat.set(chatRows(151, 121));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      harness.answerChat({ agent: AGENT, messageId: "message-180" }, Effect.never);

      yield* Effect.forkChild(
        harness.acts.AGENTS_CHAT_SEND({
          agentId: AGENT_ID,
          clientKey: "key-message-180",
          text: "Cut the release?",
        }),
      );

      harness.live.managerChat.set(chatRows(220, 190));
      yield* nextPoll;
      const sent = harness.managerChats().at(-1)?.[AGENT_ID]?.rows?.sending?.length;
      harness.live.managerChatOlder.set(chatRows(190, 160));
      yield* harness.acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 191 });
      const chat = harness.managerChats().at(-1)?.[AGENT_ID]?.rows;

      assert.deepEqual(
        { sent, sending: chat?.sending, landed: chat?.messages.some((each) => each.seq === 180) },
        { sent: 1, sending: undefined, landed: true },
      );
    }),
);

it.effect("a Manager's chat refused as not found, its agent deleted, says so", () =>
  Effect.gen(function* () {
    const harness = yield* subject({ agentListed: () => AGENT });
    harness.live.managerChat.refuse({ failure: AGENT_CALL_FAILURE.NOT_FOUND });

    yield* harness.open;
    yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
    yield* settled;
    const chat = harness.managerChats().at(-1)?.[AGENT_ID];

    assert.deepEqual(
      { failed: chat?.failed, cause: chat?.cause },
      {
        failed: true,
        cause: { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: AGENT_CALL_FAILURE.NOT_FOUND },
      },
    );
  }),
);

function chatRefusedAfter(read: "pending" | "failed") {
  return Effect.gen(function* () {
    const harness = yield* subject({ agentListed: () => AGENT });

    if (read === "failed") harness.live.managerChat.refuse(OFFLINE);

    yield* harness.open;
    yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
    yield* settled;
    harness.answerChat({ failure: AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT });
    yield* harness.acts.AGENTS_CHAT_SEND({
      agentId: AGENT_ID,
      clientKey: SENT_KEY,
      text: "Plan my week",
    });
    yield* settled;

    return harness.managerChats().at(-1)?.[AGENT_ID];
  });
}

it.effect(
  "a message refused before a Manager's chat answered a page is drawn with why, never lost",
  () =>
    Effect.gen(function* () {
      const chat = yield* chatRefusedAfter("pending");

      assert.deepEqual(
        (chat?.rows?.sending ?? []).map(({ clientKey, refused }) => [
          clientKey,
          refused !== undefined && "failure" in refused ? refused.failure : undefined,
        ]),
        [[SENT_KEY, AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT]],
      );
    }),
);

it.effect(
  "a refused message whose row the service deletes is drawn in a Manager's chat with why once the row goes",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerChat.set(chatRows(3, 1));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      const refusing = yield* Deferred.make<void>();
      const refusal = { failure: AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED };
      harness.answerChat(refusal, Deferred.await(refusing));

      const sending = yield* Effect.forkChild(
        harness.acts.AGENTS_CHAT_SEND({
          agentId: AGENT_ID,
          clientKey: "key-message-4",
          text: "Plan my week",
        }),
      );

      const drawn = () => {
        const chat = harness.managerChats().at(-1)?.[AGENT_ID]?.rows;

        return {
          landed: chat?.messages.some((each) => each.clientKey === "key-message-4"),
          sending: (chat?.sending ?? []).map(({ clientKey, refused }) => [clientKey, refused]),
        };
      };

      harness.live.managerChat.set(chatRows(4, 1));
      yield* nextPoll;
      yield* Deferred.succeed(refusing, undefined);
      yield* Fiber.join(sending);
      yield* settled;
      expect(drawn()).toEqual({ landed: true, sending: [] });

      harness.live.managerChat.set(chatRows(3, 1));
      yield* nextPoll;
      expect(drawn()).toEqual({ landed: false, sending: [["key-message-4", refusal]] });
    }),
);

it.effect(
  "a refused reply whose row the service keeps is let go once the thread reads the row",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerChat.set(chatRows(1, 1));
      harness.live.managerChatThread.set({ ...chatRows(3, 2), root: [chatRow(1)] });
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* harness.acts.AGENTS_MANAGER_CHAT_THREAD_FOLLOW.hold({
        agentId: AGENT_ID,
        root: "message-1",
      });
      yield* settled;
      harness.answerChat({
        failure: AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED,
        messageKept: true,
      });
      yield* harness.acts.AGENTS_CHAT_SEND({
        agentId: AGENT_ID,
        clientKey: "key-message-4",
        text: "Plan my week",
        threadRoot: "message-1",
      });

      const sending = () =>
        (harness.managerChats().at(-1)?.[AGENT_ID]?.rows?.sending ?? []).map(
          ({ clientKey }) => clientKey,
        );

      expect(sending()).toEqual(["key-message-4"]);
      harness.live.managerChatThread.set({ ...chatRows(4, 2), root: [chatRow(1)] });
      yield* nextPoll;
      expect(sending()).toEqual([]);
    }),
);

it.effect(
  "a message refused after a Manager's chat read failed is drawn beside the read's failure",
  () =>
    Effect.gen(function* () {
      const chat = yield* chatRefusedAfter("failed");

      assert.deepEqual(
        {
          sent: chat?.rows?.sending?.map((message) => message.clientKey),
          failed: chat?.rows?.failed,
        },
        { sent: [SENT_KEY], failed: { cause: OFFLINE.cause } },
      );
    }),
);

it.effect(
  "a Manager's chat read before a sign-out says its first read failed after the next sign-in",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerChat.set(chatRows(3, 1));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;

      yield* harness.reset;
      harness.live.managerChat.refuse(OFFLINE);
      yield* harness.open;
      yield* settled;
      harness.answerChat({ failure: AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT });
      yield* harness.acts.AGENTS_CHAT_SEND({
        agentId: AGENT_ID,
        clientKey: SENT_KEY,
        text: "Plan my week",
      });
      yield* settled;

      expect(harness.managerChats().at(-1)?.[AGENT_ID]?.rows?.failed).toEqual({
        cause: OFFLINE.cause,
      });
    }),
);

it.effect(
  "a pooled send is drawn going in the service's chat until message sync is applied, and never after",
  () =>
    Effect.gen(function* () {
      let applied = false;

      const harness = yield* subject({
        agentListed: () => AGENT,
        messagesOn: () => true,
        messagesApplied: () => applied,
      });

      harness.live.managerChat.set(chatRows(3, 1));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      yield* settled;
      harness.answerChat({ agent: AGENT, messageId: SENT_KEY }, Effect.never);

      const send = (clientKey: string) =>
        Effect.forkChild(
          harness.acts.AGENTS_CHAT_SEND({ agentId: AGENT_ID, clientKey, text: "Plan my week" }),
        );

      const going = () =>
        harness
          .managerChats()
          .at(-1)
          ?.[AGENT_ID]?.rows?.sending?.map(({ clientKey }) => clientKey);

      yield* send(SENT_KEY);
      yield* settled;
      assert.deepEqual(going(), [SENT_KEY]);

      applied = true;
      yield* send(DELIVERED_KEY);
      yield* settled;
      assert.deepEqual(going(), [SENT_KEY]);
    }),
);

it.effect(
  "a reaction stands on its Inbox feed thread over a page the feed's read answered while the service took it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      const taking = yield* Deferred.make<{ readonly changed: boolean }>();
      vi.spyOn(harness.client, "chatReact").mockReturnValue(Deferred.await(taking));

      const reacting = yield* Effect.forkChild(
        harness.acts.AGENTS_CHAT_REACT({
          agentId: AGENT_ID,
          messageId: "root-101",
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          reacted: true,
        }),
      );

      yield* settled;
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* nextPoll;
      yield* Deferred.succeed(taking, { changed: true });
      yield* Fiber.join(reacting);

      const root = harness.managerThreads().at(-1)?.["user-dana"]?.rows?.threads[0]?.root;

      assert.deepEqual(
        root?.reactions?.map(({ kind, count, reacted }) => ({ kind, count, reacted })),
        [{ kind: MANAGER_CHAT_REACTION.THUMBS_UP, count: 1, reacted: true }],
      );
    }),
);

it.effect(
  "a pin stands on its Inbox feed thread, named for its pinner, over a page the feed's read answered while the service took it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      const taking = yield* Deferred.make<{ readonly changed: boolean }>();
      vi.spyOn(harness.client, "chatPin").mockReturnValue(Deferred.await(taking));

      const pinning = yield* Effect.forkChild(
        harness.acts.AGENTS_CHAT_PIN({
          agentId: AGENT_ID,
          messageId: "root-101",
          pinned: true,
          pinnedByName: "Dana",
        }),
      );

      yield* settled;
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* nextPoll;
      yield* Deferred.succeed(taking, { changed: true });
      yield* Fiber.join(pinning);

      const root = harness.managerThreads().at(-1)?.["user-dana"]?.rows?.threads[0]?.root;

      assert.equal(root?.pinnedByName, "Dana");
    }),
);

it.effect(
  "an edit stands on its Inbox feed thread over a page the feed's read answered while the service took it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      const taking = yield* Deferred.make<{ readonly changed: boolean }>();
      vi.spyOn(harness.client, "chatEdit").mockReturnValue(Deferred.await(taking));

      const editing = yield* Effect.forkChild(
        harness.acts.AGENTS_CHAT_EDIT({
          agentId: AGENT_ID,
          messageId: "root-101",
          text: "Ship it tomorrow",
          clientKey: "edit-1",
        }),
      );

      yield* settled;

      const rootText = () =>
        harness.managerThreads().at(-1)?.["user-dana"]?.rows?.threads[0]?.root.text;

      const pressed = rootText();
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* nextPoll;
      yield* Deferred.succeed(taking, { changed: true });
      yield* Fiber.join(editing);

      assert.deepEqual([pressed, rootText()], ["Ship it tomorrow", "Ship it tomorrow"]);
    }),
);

it.effect(
  "a thread's mark stands over a page the service answered before taking it, and is taken back where the service refuses it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      const refusal = yield* Deferred.make<{ readonly failure: "not-found" }>();
      vi.spyOn(harness.client, "markRead").mockReturnValue(Deferred.await(refusal));

      const marking = yield* Effect.forkChild(
        harness.acts.AGENTS_MARK_READ({
          agentId: AGENT_ID,
          readMark: READ_MARK.READ,
          thread: "root-101",
        }),
      );

      yield* settled;
      const unread = () => harness.managerThreads().at(-1)?.["user-dana"]?.rows?.threads[0]?.unread;

      const drawn = unread();

      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* nextPoll;

      const polled = unread();
      yield* Deferred.succeed(refusal, { failure: AGENT_CALL_FAILURE.NOT_FOUND });
      const answered = yield* Fiber.join(marking);

      assert.deepEqual(
        { drawn, polled, refused: unread(), answered },
        { drawn: false, polled: false, refused: true, answered: { failure: "not-found" } },
      );
    }),
);

it.effect(
  "with messages kept on the device, a thread's mark and reminder are drawn on its device row at once, stay once taken, and are taken back where the service refuses",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const messages = yield* messagesPool({ pool, on: () => true, seal: () => Effect.never });
      let answered = false;

      const sealedRows = (rows: readonly unknown[]): SealedLiveQueryWire => ({
        capability: LIVE_POLL_URL,
        queryFingerprint: LIVE_POLL_URL,
        expiresAt: 0,
        digest: "1",
        rows,
        sync: { next: "1" },
      });

      const threads = yield* managerThreadsPool({
        pool,
        on: () => true,
        lay: messages.lay,
        messagesStood: messages.stood,
        seal: () => {
          if (answered) return Effect.never;
          answered = true;

          return Effect.succeed({
            url: LIVE_POLL_URL,
            queries: {
              threads: sealedRows(
                Schema.encodeSync(Schema.Array(MANAGER_THREAD_ROWS_READ.parts.threads.row))([
                  {
                    agentId: AGENT_ID,
                    rootId: "chat-one",
                    rootMessageId: "one",
                    rootSeq: 1,
                    latestSeq: 1,
                    replyCount: 0,
                    managerTitle: null,
                    managerFace: null,
                    lastActivityAt: 1,
                    unread: true,
                    mentionsUnread: true,
                    readThrough: null,
                    markedUnread: false,
                    remindAt: null,
                    remindThrough: null,
                  },
                ]),
              ),
              messages: sealedRows(
                Schema.encodeSync(Schema.Array(MANAGER_THREAD_ROWS_READ.parts.messages.row))([
                  messageRow("one", 1, { agentId: AGENT_ID }),
                ]),
              ),
              files: sealedRows([]),
            },
          });
        },
      });

      let drawn: readonly DrawnManagerThread[] = [];
      yield* Effect.forkScoped(
        threads.drawn((rows) => {
          drawn = rows;
        }),
      );

      const harness = yield* subject({ pool, messagesOn: () => true, agentListed: () => AGENT });
      yield* harness.open;

      const landed: Effect.Effect<void> = Effect.suspend(() =>
        drawn.length > 0
          ? Effect.void
          : Effect.andThen(
              Effect.promise(() => new Promise((resolve) => setImmediate(resolve))),
              Effect.andThen(TestClock.adjust(1), landed),
            ),
      );

      yield* landed;

      const stands = () => drawn.map(({ unread, mentionsUnread }) => ({ unread, mentionsUnread }));
      const read = { agentId: AGENT_ID, readMark: READ_MARK.READ, thread: "chat-one" } as const;
      const refusal = yield* Deferred.make<{ readonly failure: "not-found" }>();
      const taking = yield* Deferred.make<{ readonly agent: typeof AGENT }>();
      const marked = vi.spyOn(harness.client, "markRead");
      marked.mockReturnValueOnce(Deferred.await(refusal));
      marked.mockReturnValueOnce(Deferred.await(taking));

      const before = stands();
      const refused = yield* Effect.forkChild(harness.acts.AGENTS_MARK_READ(read));
      yield* settled;
      const pressed = stands();
      yield* Deferred.succeed(refusal, { failure: AGENT_CALL_FAILURE.NOT_FOUND });
      yield* Fiber.join(refused);
      yield* settled;
      const takenBack = stands();

      const taken = yield* Effect.forkChild(harness.acts.AGENTS_MARK_READ(read));
      yield* settled;
      yield* Deferred.succeed(taking, { agent: AGENT });
      yield* Fiber.join(taken);
      yield* settled;

      vi.spyOn(harness.client, "remindThread").mockReturnValue(Effect.never);
      yield* Effect.forkScoped(
        harness.acts.AGENTS_REMIND_THREAD({ agentId: AGENT_ID, thread: "chat-one", until: 500 }),
      );
      yield* settled;

      const unread = [{ unread: true, mentionsUnread: true }];
      const marks = [{ unread: false, mentionsUnread: undefined }];
      assert.deepEqual(
        { before, pressed, takenBack, stays: stands(), remindAt: drawn[0]?.remindAt },
        { before: unread, pressed: marks, takenBack: unread, stays: marks, remindAt: 500 },
      );
    }),
);

it.effect(
  "a mark the service took on a thread below the newest page stands once the read next answers without it",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ agentListed: () => AGENT });
      harness.live.managerThreads.set(threadsRows(newestThreads()));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      harness.live.managerThreadsOlder.set(threadsRows(olderThreads()));
      yield* harness.acts.AGENTS_MANAGER_THREADS_OLDER({ before: NEWEST_BEFORE });

      yield* harness.acts.AGENTS_MARK_READ({
        agentId: AGENT_ID,
        readMark: READ_MARK.READ,
        thread: `root-${OLDER_ROOT}`,
      });

      harness.live.managerThreads.set(threadsRows(newestThreads(NEWEST_SEQ + 1)));
      yield* nextPoll;

      const thread = harness
        .managerThreads()
        .at(-1)
        ?.["user-dana"]?.rows?.threads.find((each) => each.rootId === `root-${OLDER_ROOT}`);

      assert.equal(thread?.unread, false);
    }),
);

it.effect(
  "an older item kept before a relaunch that moved since to All's newest page lets go of none of the kept items it stood beside",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-older-");
      yield* olderReadTwoPages(stateRoot);

      const answered = { ...DEMO_ITEM, updatedAt: ITEM.updatedAt - 39 * 86_400_000 };
      const after = yield* olderLaunch(stateRoot);
      after.answerOlder(undefined, olderPage([answered, RENAME_ITEM], "page-2"));
      after.answerOlder("page-2", olderPage([STANDUP_ITEM], "page-3"));
      after.answerOlder("page-3", olderPage([RETRO_ITEM]));
      yield* after.acts.AGENTS_INBOX_OLDER_PAGE({});

      assert.deepEqual(
        olderTold(after.olderItems().at(-1)).ids.toSorted(),
        [RENAME_ITEM.id, STANDUP_ITEM.id, DEMO_ITEM.id, RETRO_ITEM.id].toSorted(),
      );
      yield* after.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "a model choice whose call went unanswered stands where the agent read again carries it, since the service may have taken it",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool({
        mintKey: () => "write-key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const harness = yield* subject({ pool });

      const rows = yield* pool.stand(AGENT_KIND, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: ephemeral(NOT_KEPT.PENDING),
      });

      yield* rows.answer([{ ...agentListRow(TASK_ID, 1_000), id: AGENT_ID }]);

      const choice = {
        model: "openai/gpt-5.5",
        effort: "low",
        contextWindow: CONTEXT_WINDOW.STANDARD,
      };

      vi.spyOn(harness.client, "choose").mockReturnValue(
        Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
      );
      harness.answerAgentPage({
        agent: {
          ...AGENT,
          ...choice,
          automationId: null,
          workspaceId: WORKSPACE_ID,
          repository: null,
        },
      });

      const answered = yield* harness.acts.AGENTS_CHOOSE({ agentId: AGENT_ID, ...choice });
      const row = pool.row(AGENT_KIND, AGENT_ID);

      assert.deepEqual(
        { failed: "failure" in answered, model: row?.model, effort: row?.effort },
        { failed: false, model: choice.model, effort: choice.effort },
      );
    }),
);

it.effect(
  "a whole answer of the account's items in pages is asked a page after another and kept on disk as every page named, an item kept before that no page carries let go with its messages and their words, and so is a message its item's page leaves out",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-paged-");
      const heldMessage = "3a4b5c6d-7e8f-4a9b-8c0d-1e2f3a4b5c6d";
      const otherMessage = "4b5c6d7e-8f9a-4b0c-9d1e-2f3a4b5c6d7e";
      const thirdMessage = "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f";
      const takenBack = "6d7e8f9a-0b1c-4d2e-9f3a-4b5c6d7e8f9a";
      const quit = yield* Scope.make();
      const first = yield* Scope.provide(quit)(keptLaunch(root));
      first.sealItems(LIVE_ANSWERED);
      yield* first.open;
      yield* settled;

      first.live.items.set({
        stamps: [stampOf(HELD_ITEM, TASK_ID), stampOf(OTHER_ITEM, OTHER_TASK_ID)],
        items: [
          { ...ITEM_ROW, ...HELD_ITEM },
          { ...ITEM_ROW, ...OTHER_ITEM },
        ],
        messages: [
          messageRowOf(HELD_ITEM, heldMessage, 1),
          messageRowOf(OTHER_ITEM, otherMessage, 2),
          messageRowOf(OTHER_ITEM, takenBack, 4),
        ],
        files: [],
      });

      yield* toldTimes(first.accountItems, 1);
      yield* Scope.close(quit, Exit.void);

      const third = { ...OTHER_ITEM, id: "7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e" };

      const later = Array.from({ length: 25 }, (_, index) => ({
        ...OTHER_ITEM,
        id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      }));

      const lastPage = yield* Deferred.make<void>();
      const next = yield* keptLaunch(root, LISTED);
      next.sealItems(LIVE_ANSWERED);

      const cursor = next.pool
        .stand(INBOX_THREAD, {
          kept: { ...KEPT_LIST.INBOX, row: ROWS_IN_COLLECTION },
          redraw: () => Effect.void,
          confirmation: () => undefined,
        })
        .pipe(
          Effect.map((read) => read.stored),
          Effect.scoped,
        );

      next.pageItems(
        [
          {
            stamps: [stampOf(OTHER_ITEM, OTHER_TASK_ID)],
            items: [{ ...ITEM_ROW, ...OTHER_ITEM }],
            messages: [messageRowOf(OTHER_ITEM, otherMessage, 2)],
          },
          {
            stamps: later.map((item) => stampOf(item, OTHER_TASK_ID)),
            items: later.map((item) => ({ ...ITEM_ROW, ...item })),
          },
          {
            stamps: [stampOf(third, TASK_ID)],
            items: [{ ...ITEM_ROW, ...third }],
            messages: [messageRowOf(third, thirdMessage, 3)],
          },
        ],
        Deferred.await(lastPage),
      );

      yield* next.open;
      yield* settled;

      expect(yield* keptItemIds(next.pool)).toEqual([HELD_ITEM.id, OTHER_ITEM.id].toSorted());
      expect(yield* keptMessageIds(next.pool)).toEqual([heldMessage, otherMessage].toSorted());
      expect(yield* searchedThreads(next, ["at 1"])).toEqual([HELD_ITEM.id]);
      const openingCursor = yield* cursor;
      expect(openingCursor).toMatchObject({ holderAt: { [OTHER_TASK_ID]: OTHER_ITEM.updatedAt } });
      expect(openingCursor).not.toHaveProperty("at", "50");

      yield* Deferred.succeed(lastPage, undefined);
      yield* settled;

      assert.deepEqual(
        next.asked.filter((each) => each.startsWith("account-items-page:")),
        ["account-items-page:1", "account-items-page:2"],
      );
      assert.deepEqual(
        yield* keptItemIds(next.pool),
        [OTHER_ITEM.id, ...later.map((item) => item.id), third.id].toSorted(),
      );
      assert.deepEqual(yield* keptMessageIds(next.pool), [otherMessage, thirdMessage].toSorted());
      expect(yield* cursor).toMatchObject({
        at: "50",
        holderAt: { [OTHER_TASK_ID]: OTHER_ITEM.updatedAt, [TASK_ID]: third.updatedAt },
      });
      assert.deepEqual(
        {
          held: yield* searchedThreads(next, ["at 1"]),
          first: yield* searchedThreads(next, ["at 2"]),
          last: yield* searchedThreads(next, ["at 3"]),
          takenBack: yield* searchedThreads(next, ["at 4"]),
        },
        { held: [], first: [OTHER_ITEM.id], last: [third.id], takenBack: [] },
      );
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "a completed bulk Inbox snapshot yields during thread assembly but the first page does not",
  () =>
    Effect.gen(function* () {
      const rows = Schema.decodeUnknownSync(INBOX_ITEMS_READ.rows)({
        stamps: [],
        items: Array.from({ length: 26 }, (_, index) => ({
          ...ITEM_ROW,
          id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          updatedAt: ITEM_ROW.updatedAt + index,
        })),
        messages: [
          messageRowOf(
            { ...HELD_ITEM, id: "10000000-0000-4000-8000-000000000025" },
            "3a4b5c6d-7e8f-4a9b-8c0d-1e2f3a4b5c6d",
            1,
          ),
        ],
        files: [],
      });

      const first = { past: "", next: "", gone: [], paged: true } as const;
      const complete = { ...first, next: "50", carried: new Set(rows.items.map(({ id }) => id)) };

      const lay = (standing: typeof first | typeof complete) =>
        threadsLaid(
          rows,
          standing,
          () => undefined,
          () => Effect.die("whole snapshot read a thread"),
        );

      const ready = yield* Effect.forkChild(lay(first), { startImmediately: true });
      expect(ready.pollUnsafe()).toBeDefined();

      const preparing = yield* Effect.forkChild(lay(complete), { startImmediately: true });
      expect(preparing.pollUnsafe()).toBeUndefined();

      const landed = yield* Fiber.join(preparing);
      expect(landed.items.map(({ id }) => id)).toEqual(rows.items.map(({ id }) => id).reverse());
      expect(landed.items[0]?.thread?.[0]?.text).toBe("Said at 1");
      expect(landed).toEqual(yield* Fiber.join(ready));
    }),
);

it.effect(
  "an Inbox mark asked before the device knows whether it keeps the Inbox waits, and lands on the kept thread once it does",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-keeping-known-");
      const unread = { ...OTHER_ITEM, unread: true };
      let keeping: InboxKeeping = INBOX_KEEPING.WHOLE;
      const known = yield* Latch.make(false);
      const next = yield* keptLaunch(root, { keeping: () => keeping, known: known.await });

      const marked = yield* Effect.forkChild(
        next.acts.AGENTS_INBOX_READ_STATE({ itemId: unread.id, unread: false }),
      );

      yield* settled;
      keeping = INBOX_KEEPING.LEAN;
      next.sealItems(LIVE_ANSWERED);
      next.pageItems([
        {
          stamps: [stampOf(unread, OTHER_TASK_ID, { unread: true })],
          items: [{ ...ITEM_ROW, ...unread }],
        },
      ]);
      yield* next.open;
      yield* settled;
      yield* known.open;
      yield* Fiber.join(marked);
      yield* settled;

      assert.deepEqual(yield* keptUnread(next.pool), { [unread.id]: false });
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "an item of a whole answer's first page marked read while its later pages are read stays read on disk once the last lands",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("compose-agents-stored-paged-mark-");
      const unread = { ...OTHER_ITEM, unread: true };
      const lastPage = yield* Deferred.make<void>();
      const next = yield* keptLaunch(root);
      next.sealItems(LIVE_ANSWERED);
      next.pageItems(
        [
          {
            stamps: [stampOf(unread, OTHER_TASK_ID, { unread: true })],
            items: [{ ...ITEM_ROW, ...unread }],
          },
          { stamps: [], items: [] },
        ],
        Deferred.await(lastPage),
      );
      yield* next.open;
      yield* settled;

      yield* next.acts.AGENTS_INBOX_READ_STATE({ itemId: unread.id, unread: false });
      yield* settled;
      yield* Deferred.succeed(lastPage, undefined);
      yield* settled;

      assert.deepEqual(yield* keptUnread(next.pool), { [unread.id]: false });
    }).pipe(Effect.provide(keptPlatform)),
);

it.effect(
  "with transcripts kept, an agent's own transcript draws its kept turns and head, and moves with them, with no read of its own",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const read = transcriptRead();

      const turns = yield* turnsPool({
        pool,
        on: () => true,
        seal: read.seal,
        before: read.before,
      });

      const harness = yield* subject({ pool, turns });
      read.serve(AGENT_ID, [windowRow(AGENT_ID, 1)]);
      read.head(AGENT_ID, { status: AGENT_STATUS.RUNNING, title: "Teammate invitations" });
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;

      const opened = harness.held().at(-1);
      assert.equal(opened?.word?.title, "Teammate invitations");
      assert.equal(opened?.messages.length, 1);

      read.head(AGENT_ID, { status: AGENT_STATUS.COMPLETED, title: "Teammate invitations" });
      read.turn(AGENT_ID, AGENT_STATUS.COMPLETED);
      yield* TestClock.adjust("1 second");
      yield* settled;

      assert.equal(harness.held().at(-1)?.word?.status, AGENT_STATUS.COMPLETED);
    }),
);

it.effect.each([
  { served: 1, laid: 1, head: "no head kept yet" },
  { served: 60, laid: 50, head: "more turns kept than its first page" },
])(
  "with transcripts kept, an agent's own transcript with $head lays its newest kept turns, $laid of $served",
  ({ served, laid }) =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const read = transcriptRead();

      const turns = yield* turnsPool({
        pool,
        on: () => true,
        seal: read.seal,
        before: read.before,
      });

      const harness = yield* subject({ pool, turns });
      read.serve(
        AGENT_ID,
        Array.from({ length: served }, (_, at) => windowRow(AGENT_ID, at + 1)),
      );
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;

      const opened = harness.held().at(-1);
      assert.equal(opened?.messages.length, laid);
      assert.equal(opened?.messages.at(-1)?.seq, served);
      assert.equal(opened?.before, String(served - laid + 1));
    }),
);

it.effect.each([
  { moved: "newer kept turns move", served: 61, first: "older-9", before: "9" },
  {
    moved: "kept turns run a whole window past it",
    served: 200,
    first: `${AGENT_ID}-151`,
    before: "151",
  },
])(
  "with transcripts kept, an older page a reader scrolled to is laid below the kept turns only while they still meet it, when $moved",
  ({ served, first, before }) =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const read = transcriptRead();

      const turns = yield* turnsPool({
        pool,
        on: () => true,
        seal: read.seal,
        before: read.before,
      });

      const older = {
        messages: [{ id: "older-9", seq: 9, role: "assistant" as const, parts: [] }],
        before: "9",
      };

      const harness = yield* subject({
        pool,
        turns,
        agentClient: { messagesBefore: () => Effect.succeed(older) },
      });

      read.serve(
        AGENT_ID,
        Array.from({ length: 60 }, (_, at) => windowRow(AGENT_ID, at + 1)),
      );
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      yield* harness.acts.AGENTS_TRANSCRIPT_OLDER({ ...FOLLOWED, before: "11" });
      yield* settled;

      read.serve(
        AGENT_ID,
        Array.from({ length: served }, (_, at) => windowRow(AGENT_ID, at + 1)),
      );
      yield* TestClock.adjust("1 second");
      yield* settled;

      const laid = harness.held().at(-1);
      assert.equal(laid?.messages.at(-1)?.seq, served);
      assert.equal(laid?.messages[0]?.id, first);
      assert.equal(laid?.before, before);
    }),
);

it.effect(
  "with transcripts kept, an agent's own transcript the reader loses after it opened is laid unanswered, as one followed on its own read is",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const read = transcriptRead();

      const turns = yield* turnsPool({
        pool,
        on: () => true,
        seal: read.seal,
        before: read.before,
      });

      const harness = yield* subject({ pool, turns });
      read.serve(AGENT_ID, [windowRow(AGENT_ID, 1)]);
      harness.pageNewest(newestPage("1:0", "Reading the invites."));
      harness.pageNow(pageNow("1:0", { holds: false }));
      yield* harness.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;

      read.refuse(AGENT_ID);

      yield* TestClock.adjust("1 second");
      yield* settled;

      assert.equal(harness.held().at(-1)?.failure?.failure, AGENT_CALL_FAILURE.UNANSWERED);
    }),
);

it.effect(
  "an agent the reader loses after its transcript opened, or deletes, has its kept turns forgotten",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const read = transcriptRead();
      let on = true;

      const turns = yield* turnsPool({
        pool,
        on: () => on,
        seal: read.seal,
        before: read.before,
      });

      const keptTurns = Effect.gen(function* () {
        const collection = yield* pool.collection(TURN);

        const query = createLiveQueryCollection({
          query: (q) => q.from({ turn: collection }),
          startSync: true,
          gcTime: 0,
        });

        yield* Effect.promise(() => query.preload());
        const rows = query.toArray.map(({ id }) => id);
        yield* Effect.promise(() => query.cleanup());

        return rows;
      });

      const kept = (agentId: string) =>
        Effect.gen(function* () {
          read.serve(agentId, [windowRow(agentId, 1)]);
          const told = yield* Queue.unbounded<number>();

          const drawing = yield* Effect.forkChild(
            turns.drawn({ agentId, callId: undefined }, (rows) =>
              Queue.offerUnsafe(told, rows.length),
            ),
          );

          while ((yield* Queue.take(told)) === 0) yield* Effect.void;
          yield* Fiber.interrupt(drawing);
        });

      const lost = yield* subject({ pool, turns });
      yield* kept(AGENT_ID);
      on = false;
      lost.sealTranscript(LIVE_ANSWERED);
      lost.pageNow(pageNow("1:0", { holds: true }));
      yield* lost.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      lost.sealTranscript({ failure: AGENT_CALL_FAILURE.NOT_FOUND });
      lost.live.transcript.move();
      yield* nextPoll;
      yield* nextPoll;
      assert.deepEqual(yield* keptTurns, []);

      on = true;
      yield* kept("agent-deleted");
      yield* lost.acts.AGENTS_DELETE({ agentId: "agent-deleted" });
      yield* settled;
      assert.deepEqual(yield* keptTurns, []);
    }),
);

const CATCH_UP_ASK_ID = "8b3a2f10-4c5d-4e6f-8a9b-0c1d2e3f4a5b";

const CATCH_UP_ANSWERS = {
  ask: CATCH_UP_ASK_ID,
  reply: INBOX_REPLY.CHOSE,
  choices: ["Approve"],
} as const;

const CATCH_UP_ITEM: InboxItem = { ...ITEM };

function deliverCatchUpItem(live: { readonly items: ItemsLive }) {
  live.items.set({
    stamps: [stampOf(CATCH_UP_ITEM, TASK_ID, { messages: 1 })],
    items: [{ ...ITEM_ROW, ...CATCH_UP_ITEM, openAskMessageId: CATCH_UP_ASK_ID }],
    messages: [
      {
        ...messageRowOf(CATCH_UP_ITEM, CATCH_UP_ASK_ID, 1_800_000_000_000),
        text: "Ready to deploy?",
        ask: {
          type: INBOX_ASK.DECIDE,
          status: INBOX_ASK_STATUS.OPEN,
          options: [{ label: "Approve" }, { label: "Reject" }],
        },
      },
    ],
    files: [],
  });
}

for (const messagesOn of [true, false]) {
  it.effect(
    `an offline Catch up answer is queued (not marked failed), stays settled across a cold restart, and drains cleanly on reconnect (messagesOn=${String(messagesOn)})`,
    () =>
      Effect.gen(function* () {
        let minted = 0;

        const before = yield* entityPool({
          mintKey: () => {
            minted += 1;

            return `catch-up-write-${minted}`;
          },
          replayedForMs: Number.POSITIVE_INFINITY,
          replayRefused: Effect.void,
        });

        const first = yield* subject({ pool: before, messagesOn: () => messagesOn });
        yield* Effect.forkChild(Effect.scoped(Effect.andThen(first.lifetime, Effect.never)));
        first.sealItems(LIVE_ANSWERED);
        yield* first.open;
        yield* settled;
        deliverCatchUpItem(first.live);
        yield* toldTimes(first.accountItems, 1);

        first.leaveWritesUnanswered(true);

        yield* Effect.forkChild(
          first.acts.AGENTS_INBOX_MESSAGE({
            itemId: CATCH_UP_ITEM.id,
            text: "Ship it",
            answers: CATCH_UP_ANSWERS,
            revision: CATCH_UP_ITEM.revision,
            clientKey: SENT_KEY,
          }),
        );

        yield* settled;
        expect(before.queued()).toHaveLength(1);
        expect(heldItemTold(first.accountItems)?.status).toBe(INBOX_STATUS.ANSWERED);

        const beforeTold = first.messageSends().at(-1);

        expect(beforeTold).toMatchObject({
          queued: [
            {
              kind: "inbox-message",
              key: SENT_KEY,
              itemId: CATCH_UP_ITEM.id,
              taskId: TASK_ID,
              text: "Ship it",
              answers: CATCH_UP_ANSWERS,
            },
          ],
          refused: [],
        });

        const kept = before.queued();

        const after = yield* entityPool({
          mintKey: () => "catch-up-write-after",
          replayedForMs: Number.POSITIVE_INFINITY,
          replayRefused: Effect.void,
        });

        const relaunched = yield* subject({ pool: after, messagesOn: () => messagesOn });
        yield* Effect.forkChild(Effect.scoped(Effect.andThen(relaunched.lifetime, Effect.never)));
        relaunched.sealItems(LIVE_ANSWERED);
        yield* relaunched.open;
        yield* settled;
        deliverCatchUpItem(relaunched.live);
        yield* toldTimes(relaunched.accountItems, 1);

        relaunched.leaveWritesUnanswered(true);
        yield* after.requeue(kept, relaunched.queueable);
        yield* settled;

        expect(after.queued()).toHaveLength(1);
        expect(heldItemTold(relaunched.accountItems)?.status).toBe(INBOX_STATUS.ANSWERED);
        expect(relaunched.messageSends().at(-1)).toMatchObject({
          queued: [
            {
              kind: "inbox-message",
              key: SENT_KEY,
              itemId: CATCH_UP_ITEM.id,
              text: "Ship it",
              answers: CATCH_UP_ANSWERS,
            },
          ],
          refused: [],
        });

        relaunched.leaveWritesUnanswered(false);
        yield* after.resend;
        yield* settled;

        expect(after.queued()).toEqual([]);
        expect(relaunched.messageSends().at(-1)).toEqual({ queued: [], refused: [] });
        expect(
          relaunched.asked.filter((each) => each.startsWith(`inbox-message:${CATCH_UP_ITEM.id}:`)),
        ).toEqual([
          `inbox-message:${CATCH_UP_ITEM.id}:Ship it::${SENT_KEY}:answers ${CATCH_UP_ASK_ID} chose Approve`,
        ]);
      }),
  );

  it.effect(
    `a queued Catch up answer permanently refused on reconnect after a cold restart transitions to refused without losing answers or text, and unsend clears it (messagesOn=${String(messagesOn)})`,
    () =>
      Effect.gen(function* () {
        const before = yield* entityPool({
          mintKey: () => "refused-write-1",
          replayedForMs: Number.POSITIVE_INFINITY,
          replayRefused: Effect.void,
        });

        const first = yield* subject({ pool: before, messagesOn: () => messagesOn });
        first.sealItems(LIVE_ANSWERED);
        yield* first.open;
        yield* settled;
        deliverCatchUpItem(first.live);
        yield* toldTimes(first.accountItems, 1);

        first.leaveWritesUnanswered(true);
        yield* Effect.forkChild(
          first.acts.AGENTS_INBOX_MESSAGE({
            itemId: CATCH_UP_ITEM.id,
            text: "Ship it",
            answers: CATCH_UP_ANSWERS,
            revision: CATCH_UP_ITEM.revision,
            clientKey: SENT_KEY,
          }),
        );
        yield* settled;

        const kept = before.queued();

        const after = yield* entityPool({
          mintKey: () => "refused-write-after",
          replayedForMs: Number.POSITIVE_INFINITY,
          replayRefused: Effect.void,
        });

        const relaunched = yield* subject({ pool: after, messagesOn: () => messagesOn });

        vi.spyOn(relaunched.client, "messageInbox").mockReturnValue(
          Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_PERMITTED }),
        );

        yield* Effect.forkChild(Effect.scoped(Effect.andThen(relaunched.lifetime, Effect.never)));
        relaunched.sealItems(LIVE_ANSWERED);
        yield* relaunched.open;
        yield* settled;
        deliverCatchUpItem(relaunched.live);
        yield* toldTimes(relaunched.accountItems, 1);

        yield* after.requeue(kept, relaunched.queueable);
        yield* after.resend;
        yield* settled;

        expect(after.queued()).toEqual([]);
        expect(heldItemTold(relaunched.accountItems)?.status).toBe(INBOX_STATUS.OPEN);
        expect(relaunched.messageSends().at(-1)).toMatchObject({
          queued: [],
          refused: [
            {
              kind: "inbox-message",
              key: SENT_KEY,
              itemId: CATCH_UP_ITEM.id,
              taskId: TASK_ID,
              text: "Ship it",
              answers: CATCH_UP_ANSWERS,
              revision: CATCH_UP_ITEM.revision,
              failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
            },
          ],
        });

        yield* relaunched.acts.AGENTS_INBOX_UNSEND({
          itemId: CATCH_UP_ITEM.id,
          clientKey: SENT_KEY,
        });
        yield* settled;
        expect(relaunched.messageSends().at(-1)).toEqual({ queued: [], refused: [] });
      }),
  );
}

const DELIVERED_KEY = "b4a2d3e5-6f70-4b8c-9d0e-1f2a3b4c5d6e";

it.effect(
  "an offline Manager chat send is queued in messageSends, drains cleanly on reconnect, and permanent refusal transitions it to refused until unsent, and one that went is kept nowhere as unsent",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool({
        mintKey: () => "chat-write-1",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
      });

      const harness = yield* subject({ pool, messagesOn: () => true });
      yield* Effect.forkChild(Effect.scoped(Effect.andThen(harness.lifetime, Effect.never)));
      yield* settled;

      const chatSend = vi.spyOn(harness.client, "chatSend");

      chatSend.mockReturnValueOnce(
        Effect.succeed({
          failure: AGENT_CALL_FAILURE.UNANSWERED,
          cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, status: 504 },
        }),
      );

      const sending = yield* Effect.forkChild(
        harness.acts.AGENTS_CHAT_SEND({
          agentId: AGENT_ID,
          text: "Status update?",
          clientKey: SENT_KEY,
        }),
      );

      yield* settled;
      expect(pool.queued()).toHaveLength(1);
      expect(harness.messageSends().at(-1)).toMatchObject({
        queued: [
          {
            kind: "chat-send",
            key: SENT_KEY,
            agentId: AGENT_ID,
            text: "Status update?",
          },
        ],
        refused: [],
      });

      chatSend.mockReturnValueOnce(Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_PERMITTED }));

      yield* pool.resend;
      const answer = yield* Fiber.join(sending);
      yield* settled;

      expect(answer).toEqual({ failure: AGENT_CALL_FAILURE.NOT_PERMITTED });
      expect(pool.queued()).toEqual([]);
      expect(harness.messageSends().at(-1)).toMatchObject({
        queued: [],
        refused: [
          {
            kind: "chat-send",
            key: SENT_KEY,
            agentId: AGENT_ID,
            text: "Status update?",
            failure: AGENT_CALL_FAILURE.NOT_PERMITTED,
          },
        ],
      });

      for (const provider of [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI]) {
        const refusal = { failure: AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING, provider };
        chatSend.mockReturnValueOnce(Effect.succeed(refusal));

        yield* harness.acts.AGENTS_CHAT_SEND({
          agentId: AGENT_ID,
          text: "Status update?",
          clientKey: SENT_KEY,
        });
        yield* settled;
        expect(harness.messageSends().at(-1)).toMatchObject({
          queued: [],
          refused: [{ key: SENT_KEY, ...refusal }],
        });
      }

      yield* harness.acts.AGENTS_CHAT_UNSEND({ agentId: AGENT_ID, clientKey: SENT_KEY });
      yield* settled;
      expect(harness.messageSends().at(-1)).toEqual({ queued: [], refused: [] });

      const delivered = yield* harness.acts.AGENTS_CHAT_SEND({
        agentId: AGENT_ID,
        text: "Shipped",
        clientKey: DELIVERED_KEY,
      });

      expect(delivered).not.toHaveProperty("failure");
      expect(harness.refused.kept()).toEqual([]);
    }),
);

it.effect(
  "the account inbox is told to its other follower after one lets go, and to none after both",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject();
      harness.sealAccount(LIVE_ANSWERED);

      const waiting = (items: number) =>
        harness.live.account.set({
          items: [],
          taskless: [],
          tasks: [{ taskId: TASK_ID, items, updatedAt: items }],
          automations: [],
          failedRuns: [],
        });

      const told = () =>
        harness
          .accountInboxes()
          .map((answer) => isRecord(answer) && isWireArray(answer.tasks) && answer.tasks[0])
          .map((task) => isRecord(task) && task.items);

      waiting(1);
      const first = yield* Scope.make();
      const second = yield* Scope.make();
      yield* Scope.provide(harness.accountInboxFollow, first);
      yield* Scope.provide(harness.accountInboxFollow, second);
      yield* settled;
      expect(told()).toEqual([1, 1]);

      yield* Scope.close(first, Exit.void);
      waiting(2);
      yield* nextPoll;
      expect(told()).toEqual([1, 1, 2]);

      yield* Scope.close(second, Exit.void);
      waiting(3);
      yield* nextPoll;
      expect(told()).toEqual([1, 1, 2]);
    }),
);
