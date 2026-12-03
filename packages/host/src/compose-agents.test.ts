import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { ConversationPaging } from "@repo/features";
import type { AgentBoot } from "@repo/features/agent-boot";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND, PULL_REQUEST_PART } from "@repo/features/agent-view";
import {
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentStatus,
  CONVERSATION_ENTRY,
  CONVERSATION_PAGE,
  type ConversationEntry,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
} from "@repo/features/inbox-wire";
import {
  LIVE_POLL_URL,
  LIVE_READ,
  type SealedLiveQueryWire,
  type TranscriptNowAnswer,
} from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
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
import { type EntityPool, entityPool, ephemeral, NOT_KEPT } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { isRecord, type WireRecord, type WireValue } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { Deferred, Effect, Exit, Fiber, Layer, Scope, Stream } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import {
  type AppAgentFollowers,
  type AppManagerThreads,
  type AppTranscript,
  OWN_TRANSCRIPT,
} from "./app-state.js";
import { INBOX_KEEPING, INBOX_THREAD } from "./inbox-collections.js";
import { type LocalCopy, localCopy } from "./local-copy.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { TASK_LIST_KEEPING, taskListKinds } from "./task-list-collections.js";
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
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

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

afterEach(() => {
  vi.restoreAllMocks();
});

/** The key a message sent from a window goes under. */
const SENT_KEY = "a3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

/** A message sent to the agent, as the window asks it. */
const SENT = { agentId: AGENT_ID, text: "Deploy to staging", clientKey: SENT_KEY };

const FOLLOWERS = { workspaceId: WORKSPACE_ID, agentId: AGENT_ID };

const OWNER = { userId: "user-owner", owner: true, machines: true };

const READER = { userId: "user-dana", owner: false, machines: false };

/** The Manager's followers as one telling of their slice holds them. */
function followersIn(told: WireValue | undefined): AppAgentFollowers[string][string] | undefined {
  // SAFETY: the held followers are the host's own, told as built.
  return (told as AppAgentFollowers | undefined)?.[WORKSPACE_ID]?.[AGENT_ID];
}

/** The held item as the account's items last told it. */
function heldItemTold(accountItems: () => readonly unknown[]): InboxItem | undefined {
  // SAFETY: the account's items are told as wire values.
  const account = accountItems().at(-1) as WireValue | undefined;

  const tasks =
    isRecord(account) && isRecord(account.rows) ? account.rows[INBOX_SCOPE_KIND.TASK] : undefined;

  const items = isRecord(tasks) ? tasks[TASK_ID] : undefined;

  // SAFETY: a telling's items are inbox items, as the window is told them.
  return Array.isArray(items) ? (items[0] as InboxItem | undefined) : undefined;
}

/** The ids of the thread the account's items last told of the held item, in the order told. */
function heldThreadTold(accountItems: () => readonly unknown[]): readonly string[] | undefined {
  return heldItemTold(accountItems)?.thread?.map((message) => message.id);
}

it.effect(
  "a reply under Instant surfaces, answered as the new message alone, is laid over the thread held, which stands whole and in order",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ instantSurfaces: true });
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

/** The Manager's followers told last, as its Settings draws them. */
function followersTold(told: readonly WireValue[]): AppAgentFollowers[string][string] | undefined {
  return followersIn(told.at(-1));
}

it.effect(
  "a follow under Instant surfaces draws the reader among a Manager's held followers at once, and a refusal takes it back",
  () =>
    Effect.gen(function* () {
      const { acts, answerFollow, followers, live } = yield* subject({ instant: true });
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
      const { acts, answerFollow, followers, live } = yield* subject({ instant: true, held });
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

      const { acts, answerFollow, followers, live } = yield* subject({ instant: true, held });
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
    const { acts, followers, live } = yield* subject({ instant: true });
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
  "a Manager's followers let go are followed no longer once their workspace turns Instant surfaces off, though another keeps it on",
  () =>
    Effect.gen(function* () {
      let on = true;

      const { acts, followers, instantMoved, live } = yield* subject({
        instant: true,
        instantIn: (workspaceId) => workspaceId !== WORKSPACE_ID || on,
      });

      live.followers.set({ owner: [{ userId: OWNER.userId, startedAt: 1 }], followers: [] });

      const window = yield* Scope.make();
      yield* acts.AGENTS_FOLLOWERS_FOLLOW.hold(FOLLOWERS).pipe(Scope.provide(window));
      yield* settled;
      yield* Scope.close(window, Exit.void);
      yield* settled;
      assert.deepEqual(followersTold(followers()), { rows: [OWNER] });

      on = false;
      yield* instantMoved;
      yield* settled;
      assert.equal(followersTold(followers()), undefined);
      assert.equal(live.followers.held(), 0);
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

/** A transcript's newest page of the agent's lines `newest` back to `oldest`, oldest first, read below `before` where older ones stand. */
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

/** The steps `from` up to `to`, oldest first. */
function steps(from: number, to: number): readonly number[] {
  return Array.from({ length: to - from + 1 }, (_, at) => from + at);
}

/** The agent and its task as the task list holds them, the task in `planListRow`'s workspace, which an agent's transcript keeps more behind Instant surfaces in. */
const LISTED = {
  agentListed: () => AGENT,
  tasksListed: (taskIds: readonly string[]) =>
    taskIds.map((taskId) => taskSummaryOf(planListRow(taskId, "Invites"), undefined)),
};

/** The agent as a Manager the task list holds, with no task, in the workspace its workers' transcripts keep more behind Instant surfaces in. */
const MANAGER_LISTED = {
  agentListed: () => ({ ...AGENT, taskId: null, workspaceId: WORKSPACE_ID }),
};

it.effect.each([
  { name: "an agent's own", transcript: FOLLOWED, path: OWN_TRANSCRIPT, listed: LISTED },
  {
    name: "a worker's",
    transcript: { ...FOLLOWED, callId: "call-7" },
    path: "call-7",
    listed: LISTED,
  },
  {
    name: "a Manager's worker's",
    transcript: { ...FOLLOWED, callId: "call-7" },
    path: "call-7",
    listed: MANAGER_LISTED,
  },
])(
  "behind Instant surfaces in its workspace, $name transcript kept before a relaunch draws at once with its word on the agent and the older page a reader scrolled to, and the newest page read then joins on with every kept message where it stood",
  ({ transcript, path, listed }) =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[path];

      const stepsOf = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        opened(harness)?.rows?.messages.map((message) => Number(message.id.slice(2, -2)));

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...listed, held: first.local.held, instant: true });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest({ ...stepsPage(100, 51, "50"), queue: queueOf("Run the tests", 1) });
      before.pageNow(pageNow("100:0", { holds: false }));
      // The reader scrolls back a page, whose one message the fake service numbers 0 here.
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
      const after = yield* subject({ ...listed, held: second.local.held, instant: true });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest(stepsPage(101, 52, "51"));
      after.pageNow(pageNow("101:0", { holds: false }));
      const answered = yield* Deferred.make<void>();
      after.holdNewest(Deferred.await(answered));
      yield* after.acts.AGENTS_TRANSCRIPT.hold(transcript);
      yield* settled;
      assert.equal(opened(after)?.kept, true);
      assert.deepEqual(stepsOf(after), [0, ...steps(51, 100)]);
      assert.equal(opened(after)?.rows?.word?.status, AGENT_STATUS.RUNNING);
      assert.deepEqual(
        opened(after)?.rows?.word?.queue?.messages.map((message) => message.text),
        ["Run the tests"],
      );

      // Note that every kept message stands where it was drawn, and only the newer one after them.
      yield* Deferred.succeed(answered, undefined);
      yield* TestClock.adjust("30 seconds");
      yield* settled;
      assert.deepEqual(stepsOf(after), [0, ...steps(51, 101)]);
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "behind Instant surfaces, an agent's transcript kept before a relaunch stays marked kept through a read that fails and a Try again, so its word is never taken for the service's",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...LISTED, held: first.local.held, instant: true });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(stepsPage(50, 1));
      before.pageNow(pageNow("50:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      // The live read gets no answer past its bound, so the follow ends on a failure laid beside the kept window.
      const second = yield* localStore(stateRoot);
      const after = yield* subject({ ...LISTED, held: second.local.held, instant: true });
      yield* second.local.open("user-dana", after.refused);
      after.pageNewest(OFFLINE);
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* TestClock.adjust("1 minute");
      yield* settled;
      assert.notEqual(opened(after)?.rows?.failure, undefined);
      assert.equal(opened(after)?.kept, true);

      // Note that the newest page still gets no answer, so nothing the service says has replaced the kept window yet.
      after.sealTranscript(LIVE_ANSWERED);
      yield* after.acts.AGENTS_TRANSCRIPT.retry(FOLLOWED);
      yield* settled;
      assert.equal(opened(after)?.kept, true, "the kept word is still the kept one");
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "an agent's transcript keeps across a relaunch only what it kept before Instant surfaces where the experiment is on in another workspace alone",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-local-");
      const elsewhere = (workspaceId: string) => workspaceId === "workspace-team";

      const opened = (harness: Effect.Success<ReturnType<typeof subject>>) =>
        harness.transcriptReads().at(-1)?.[AGENT_ID]?.[OWN_TRANSCRIPT];

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...LISTED, held: first.local.held, instantIn: elsewhere });
      yield* first.local.open("user-dana", before.refused);
      before.sealTranscript(LIVE_ANSWERED);
      before.pageNewest(stepsPage(50, 1));
      before.pageNow(pageNow("50:0", { holds: false }));
      yield* Effect.scoped(Effect.andThen(before.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED), settled));
      yield* first.quit;

      const second = yield* localStore(stateRoot);
      const after = yield* subject({ ...LISTED, held: second.local.held, instantIn: elsewhere });
      yield* second.local.open("user-dana", after.refused);
      after.sealTranscript(LIVE_ANSWERED);
      after.pageNewest(OFFLINE);
      yield* after.acts.AGENTS_TRANSCRIPT.hold(FOLLOWED);
      yield* settled;
      assert.equal(opened(after)?.kept, true);
      assert.equal(opened(after)?.rows?.word, undefined, "no word on the agent is kept");
      yield* second.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect.each([
  { name: "on", on: true, kept: true },
  { name: "off", on: false, kept: undefined },
])(
  "with Instant surfaces $name in its task's workspace, a turn's changed files read before a relaunch draw at once after it while the service has not answered",
  ({ on, kept }) =>
    Effect.gen(function* () {
      const store = memoryKept();
      const turn = { agentId: AGENT_ID, messageId: "line-7" };
      const taskWorkspace = planListRow(TASK_ID, "Invites").workspaceId;
      const instantIn = (workspaceId: string) => on && workspaceId === taskWorkspace;

      const before = yield* subject({ ...LISTED, held: store, instantIn });
      yield* Effect.scoped(
        Effect.andThen(before.acts.AGENTS_TURN_CHANGES_FOLLOW.hold(turn), settled),
      );

      const after = yield* subject({ ...LISTED, held: store, instantIn });
      vi.spyOn(after.client, "turnChanges").mockReturnValue(Effect.never);
      yield* after.acts.AGENTS_TURN_CHANGES_FOLLOW.hold(turn);
      yield* settled;
      const held = after.turnChanges().at(-1)?.[AGENT_ID]?.["line-7"];

      assert.equal(held?.kept, kept);
      assert.equal(held?.rows !== undefined && "files" in held.rows, on);
    }),
);

it.effect("a turn's changed files a window held are let go as the account signs out", () =>
  Effect.gen(function* () {
    const harness = yield* subject(LISTED);
    yield* harness.acts.AGENTS_TURN_CHANGES_FOLLOW.hold({ agentId: AGENT_ID, messageId: "line-7" });
    yield* settled;
    const before = harness.turnChanges().at(-1)?.[AGENT_ID]?.["line-7"]?.rows;
    yield* harness.reset;

    assert.equal(before !== undefined && "files" in before, true);
    assert.deepEqual(harness.turnChanges().at(-1), {});
  }),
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

/** A plan's inbox answered by sync id: its items' rows, where it stands, and the items gone. */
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
  "behind Instant surfaces, a plan's inbox read by sync id lays what moved over the items it holds, each where it stood and the one gone let go, and a relaunch draws them at once and asks only past their id",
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
        const rows = isRecord(read) && Array.isArray(read.rows) ? read.rows : [];

        return {
          kept: isRecord(read) ? read.kept : undefined,
          // SAFETY: a plan's inbox is told as inbox items.
          items: (rows as readonly InboxItem[]).map((item) => [item.id, item.title]),
        };
      };

      const first = yield* localStore(stateRoot);
      const before = yield* subject({ ...LISTED, held: first.local.held, instant: true });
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
      const after = yield* subject({ ...LISTED, held: second.local.held, instant: true });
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
  "under Instant surfaces a thread started from an item's box is sent once however often it is pressed under its key, and one still out across a relaunch is drawn beside that item at once and sent once",
  () =>
    Effect.gen(function* () {
      const start = {
        agentId: AGENT_ID,
        text: "Split this out",
        clientKey: "start-1",
        from: { itemId: ITEM.id, workspaceId: WORKSPACE_ID },
      };

      const instantIn = (workspaceId: string) => workspaceId === WORKSPACE_ID;
      const before = yield* entityPool({ mintKey: () => "write-key", replayRefused: Effect.void });
      const first = yield* subject({ pool: before, instantIn });
      first.leaveWritesUnanswered(true);

      // Note that the start waits for the service, its caller held, so a press again under its key joins it.
      yield* Effect.forkChild(first.acts.AGENTS_INBOX_START(start));
      yield* Effect.forkChild(first.acts.AGENTS_INBOX_START(start));
      yield* settled;

      assert.deepEqual(
        first.asked.filter((each) => each.startsWith("inbox-start:")),
        [`inbox-start:${AGENT_ID}:undefined:Split this out:start-1`],
      );

      const kept = before.queued();
      const after = yield* entityPool({ mintKey: () => "write-key", replayRefused: Effect.void });
      const relaunched = yield* subject({ pool: after, instantIn });
      yield* Effect.forkChild(Effect.scoped(Effect.andThen(relaunched.lifetime, Effect.never)));
      yield* settled;
      yield* after.requeue(kept, relaunched.queueable);
      yield* settled;

      const drawn = relaunched.inboxStarts().at(-1);

      assert.deepEqual(
        isRecord(drawn) && Array.isArray(drawn.starts)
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
  "under Instant surfaces a thread start a launch before left waiting that the service refuses as it is sent again is told refused with why, beside the item it was pressed from, so its words are not lost",
  () =>
    Effect.gen(function* () {
      const start = {
        agentId: AGENT_ID,
        text: "Split this out",
        clientKey: "start-1",
        from: { itemId: ITEM.id, workspaceId: WORKSPACE_ID },
      };

      const instantIn = (workspaceId: string) => workspaceId === WORKSPACE_ID;
      const before = yield* entityPool({ mintKey: () => "write-key", replayRefused: Effect.void });
      const first = yield* subject({ pool: before, instantIn });
      first.leaveWritesUnanswered(true);
      yield* Effect.forkChild(first.acts.AGENTS_INBOX_START(start));
      yield* settled;

      const after = yield* entityPool({ mintKey: () => "write-key", replayRefused: Effect.void });
      const relaunched = yield* subject({ pool: after, instantIn });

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
        isRecord(told) && Array.isArray(told.refused)
          ? told.refused.map((each) =>
              isRecord(each) ? [each.key, each.itemId, each.text, each.failure] : [],
            )
          : [],
        [["start-1", ITEM.id, "Split this out", AGENT_CALL_FAILURE.NOT_PERMITTED]],
      );
      assert.deepEqual(isRecord(told) ? told.starts : undefined, []);
    }),
);

/** A comment of a pull request's conversation, known by `id`, as its pages carry it. */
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

/** Where a conversation's page is read past, and the entry it follows where it carries only those after it. */
interface ConversationPageMarks {
  readonly cursor: string;
  readonly after?: string;
}

/** The pull request a Pull request tab names by its repository and number. */
const RELAY_PULL_REQUEST = { workspaceId: WORKSPACE_ID, repository: "acme/relay", number: 42 };

it.effect(
  "under Instant surfaces a pull request's conversation asked again past its cursor is sent only the new comment, laid after those drawn without moving any, and a page sent whole stands in place of every entry it was not read past; with it off, no page is asked",
  () =>
    Effect.gen(function* () {
      const asked: (ConversationPaging | undefined)[] = [];

      const answer = (
        conversation: readonly ConversationEntry[],
        earlier: number,
        more: ConversationPageMarks,
      ) => ({ pullRequest: { reviewers: [], conversation, earlier, ...more } });

      // The first ask is read whole, the next past its cursor, as a comment below the page left, and the last whole again, as a comment on it was edited.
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

      const conversations = (instant: boolean) =>
        Effect.gen(function* () {
          asked.length = 0;

          const harness = yield* subject({
            instantIn: (workspaceId) => instant && workspaceId === WORKSPACE_ID,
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
          yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part);
          yield* settled;
          const followed = heldNow();
          yield* harness.acts.PULL_REQUESTS_PART_FOLLOW.retry(part);
          yield* settled;

          return { followed, whole: heldNow() };
        });

      const { followed, whole } = yield* conversations(true);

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

      yield* conversations(false);
      assert.deepEqual(asked, [undefined, undefined, undefined]);
    }),
);

it.effect(
  "under Instant surfaces an older page of a pull request's conversation is laid before the entries drawn without moving any, and one landing while a newer comment is asked for loses neither",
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

          // The newest page past the cursor stays out until the older page has landed, and counts the earlier entries from where its run began.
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
        instantIn: (workspaceId) => workspaceId === WORKSPACE_ID,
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

/** The newest page of the conversation the older-page cases start from: two comments, two earlier on GitHub. */
const NEWEST_PAGE = {
  pullRequest: {
    reviewers: [],
    conversation: [conversationEntry("IC_3"), conversationEntry("IC_4")],
    earlier: 2,
    cursor: "c-1",
  },
};

/** The conversation `harness` holds of the relay pull request, where it answered. */
function relayConversation(harness: Effect.Success<ReturnType<typeof subject>>) {
  const held = harness.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION).at(-1)?.[
    WORKSPACE_ID
  ]?.["acme/relay"]?.["42"]?.rows;

  return held === undefined || "failure" in held ? undefined : held.pullRequest;
}

it.effect(
  "under Instant surfaces an older page of a pull request's conversation that lands after the reader's access to it was refused lays nothing",
  () =>
    Effect.gen(function* () {
      const olderOut = yield* Deferred.make<void>();
      let newestAsks = 0;

      const harness = yield* subject({
        instantIn: (workspaceId) => workspaceId === WORKSPACE_ID,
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

              // Note that the read again the refusal asks stays out, so the entries read before it stand while the older page lands.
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
  "under Instant surfaces an older page of a pull request's conversation read empty below a deleted entry reads the conversation whole again rather than hiding the earlier comments",
  () =>
    Effect.gen(function* () {
      const asked: (ConversationPaging | undefined)[] = [];

      const harness = yield* subject({
        instantIn: (workspaceId) => workspaceId === WORKSPACE_ID,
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
  "under Instant surfaces a conversation kept trimmed to fewer entries than its cursor vouches for is asked whole on the next launch, so its earlier count stands",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();
      const asked: (string | undefined)[] = [];

      const comments = (from: number, to: number) =>
        Array.from({ length: to - from }, (_, index) => conversationEntry(`IC_${from + index}`));

      // The first launch reads the newest hundred whole, then a hundred-and-first past its cursor; a launch after reads the newest hundred whole again.
      const launch = (
        answers: (cursor: string | undefined) => RepositoryOverviewConversationAnswerView,
      ) =>
        Effect.gen(function* () {
          const harness = yield* subject({
            instantIn: (workspaceId) => workspaceId === WORKSPACE_ID,
            keptPullRequests: store,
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
  "under Instant surfaces a pull request's viewed marks kept on one launch draw on the next before the service answers; with it off, none are kept",
  () =>
    Effect.gen(function* () {
      const marks = {
        outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
        files: [{ path: "src/relay.ts", state: FILE_VIEWED_STATE.VIEWED }],
      };

      const part = { part: PULL_REQUEST_PART.VIEWED, ...RELAY_PULL_REQUEST };

      // One launch holds the marks and lets them go; the next holds them while the service never answers, and reads what is drawn.
      const relaunched = (instant: boolean) =>
        Effect.gen(function* () {
          const store = memoryKept();
          const instantIn = (workspaceId: string) => instant && workspaceId === WORKSPACE_ID;

          const first = yield* subject({
            instantIn,
            keptPullRequests: store,
            pullRequests: { viewed: () => Effect.succeed(marks) },
          });

          yield* Effect.scoped(
            Effect.andThen(first.acts.PULL_REQUESTS_PART_FOLLOW.hold(part), settled),
          );
          yield* settled;

          const next = yield* subject({
            instantIn,
            keptPullRequests: store,
            pullRequests: { viewed: () => Effect.never },
          });

          return yield* Effect.scoped(
            Effect.gen(function* () {
              yield* next.acts.PULL_REQUESTS_PART_FOLLOW.hold(part);
              yield* settled;

              const told = next.pullRequestParts(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED).at(-1);

              return told?.[WORKSPACE_ID]?.["acme/relay"]?.["42"]?.rows;
            }),
          );
        });

      assert.deepEqual(yield* relaunched(true), marks);
      assert.equal(yield* relaunched(false), undefined);
    }),
);

it.effect(
  "under Instant surfaces a viewed mark GitHub took answers once the marks were read again, so the mark drawn and kept across a launch is the one changed",
  () =>
    Effect.gen(function* () {
      let state: FileViewedState = FILE_VIEWED_STATE.VIEWED;
      const part = { part: PULL_REQUEST_PART.VIEWED, ...RELAY_PULL_REQUEST };

      const harness = yield* subject({
        instantIn: (workspaceId) => workspaceId === WORKSPACE_ID,
        keptPullRequests: memoryKept(),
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

it.effect(
  "under Instant surfaces the read a viewed mark GitHub took asks keeps the marks drawn where it fails",
  () =>
    Effect.gen(function* () {
      let reads = 0;

      const marks = {
        outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
        files: [{ path: "src/relay.ts", state: FILE_VIEWED_STATE.VIEWED }],
      };

      const harness = yield* subject({
        instantIn: (workspaceId) => workspaceId === WORKSPACE_ID,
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
  "under Instant surfaces an agent's published pull request kept on one launch gives way to the service refusing the agent on the next",
  () =>
    Effect.gen(function* () {
      const store = memoryKept();

      const launch = (agentClient?: NonNullable<Parameters<typeof subject>[0]>["agentClient"]) =>
        Effect.gen(function* () {
          const harness = yield* subject({
            ...LISTED,
            instantIn: () => true,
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

/** A task of the account's settled long ago, whose items only a page of older items answers. */
const OLDER_TASK_ID = "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f70";

/** An item of that task closed `days` back, past the account's items' window, under the id and key given. */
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

/** A page of older items on the settled task, which stands beside them with its agent, and the page after it, none after the last. */
function olderPage(items: readonly InboxItem[], next?: string) {
  return {
    stamps: items.map((item) => stampOf(item, OLDER_TASK_ID)),
    items: items.map((item) => ({ ...ITEM_ROW, ...item })),
    tasks: [planListRow(OLDER_TASK_ID, "Rename the flag")],
    agents: [agentListRow(OLDER_TASK_ID, 1_000)],
    ...(next === undefined ? undefined : { next }),
  };
}

/** The ids of the older items on the settled task as `told` laid them, and whether it marked them kept. */
function olderTold(told: WireValue | undefined) {
  const rows = isRecord(told) && isRecord(told.rows) ? told.rows : undefined;
  const tasks = rows === undefined ? undefined : rows[INBOX_SCOPE_KIND.TASK];
  const items = isRecord(tasks) ? tasks[OLDER_TASK_ID] : undefined;

  return {
    ids: (Array.isArray(items) ? items : []).map((item) => (isRecord(item) ? item.id : undefined)),
    kept: isRecord(told) && told.kept === true,
  };
}

/** A launch on `stateRoot`'s account folder that reads All's older pages, Instant surfaces on or off. */
function olderLaunch(stateRoot: string, instant: boolean) {
  return Effect.gen(function* () {
    const store = yield* localStore(stateRoot);
    const launch = yield* subject({ held: store.local.held, instant });
    yield* store.local.open("user-dana", launch.refused);
    yield* launch.open;

    return { ...launch, quit: store.quit };
  });
}

/** A first launch behind Instant surfaces that reads All's older items two pages deep, the second holding the standup and the demo items, and quits. */
function olderReadTwoPages(stateRoot: string) {
  return Effect.gen(function* () {
    const before = yield* olderLaunch(stateRoot, true);
    before.answerOlder(undefined, olderPage([RENAME_ITEM], "page-2"));
    before.answerOlder("page-2", olderPage([STANDUP_ITEM, DEMO_ITEM], "page-3"));
    yield* before.acts.AGENTS_INBOX_OLDER_PAGE({});
    yield* before.acts.AGENTS_INBOX_OLDER_PAGE({ before: "page-2" });
    yield* before.quit;
  });
}

it.effect(
  "behind Instant surfaces, All's older items read before a relaunch draw at once with the task they stand on, the pages read again let go of one deleted since without moving the rest, and All pages on past them",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-older-");
      yield* olderReadTwoPages(stateRoot);

      // Note that the standup item was deleted since, so the second page no longer answers it.
      const after = yield* olderLaunch(stateRoot, true);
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

      // Note that the next page is read below where the pages read again end, never through them.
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
      yield* after.quit;
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "with Instant surfaces off, All's older items read before a relaunch are not drawn, and All reads from its newest page as before",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-older-");
      yield* olderReadTwoPages(stateRoot);

      const after = yield* olderLaunch(stateRoot, false);
      after.answerOlder(undefined, olderPage([RENAME_ITEM], "page-2"));

      assert.deepEqual(yield* after.acts.AGENTS_INBOX_OLDER_PAGE({}), { next: "page-2" });
      assert.deepEqual(after.olderItems().map(olderTold), [{ ids: [RENAME_ITEM.id], kept: false }]);
      yield* after.quit;
    }).pipe(Effect.provide(localPlatform)),
);

/** A thread of the Manager's chat as the threads read answers it: rooted at `root`, last active at the message `latestSeq` names. */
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

/** A thread's root message as the threads read answers it. */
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

/** The threads read's parts for threads each rooted at `root-<seq>` and last active at the `seq` beside it, newest first, as the service answers one past a page. */
function threadsRows(threads: readonly (readonly [root: number, latestSeq: number])[]) {
  return {
    threads: threads.map(([root, latestSeq]) => threadRow(`root-${root}`, latestSeq)),
    messages: threads.map(([root]) => rootRow(`root-${root}`, root)),
  };
}

/** The threads from `from` down to `to`, each last active at its own root. */
function threadsDown(from: number, to: number): readonly (readonly [number, number])[] {
  return Array.from({ length: from - to + 1 }, (_, at) => [from - at, from - at] as const);
}

/** The threads the account's held page last told, by root, newest first, and where older than them is read. */
function toldThreads(harness: { readonly managerThreads: () => readonly AppManagerThreads[] }) {
  const page = harness.managerThreads().at(-1)?.["user-dana"]?.rows;

  return { roots: page?.threads.map((thread) => thread.rootId), before: page?.before };
}

it.effect(
  "with Instant surfaces on, a newest page of Manager threads is joined onto the older page read on scroll, and only the thread the service moved moves",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({ instantSurfaces: true });
      harness.live.managerThreads.set(threadsRows(threadsDown(151, 101)));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;

      harness.live.managerThreadsOlder.set(threadsRows(threadsDown(101, 51)));
      const older = yield* harness.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 102 });

      // The thread rooted at 60, on the older page, takes a reply, so the service moves it to the top.
      harness.live.managerThreads.set(threadsRows([[60, 160], ...threadsDown(151, 102)]));
      yield* nextPoll;

      const stood = threadsDown(151, 52)
        .map(([root]) => `root-${root}`)
        .filter((root) => root !== "root-60");

      assert.deepEqual(older, { landed: true });
      assert.deepEqual(toldThreads(harness), { roots: ["root-60", ...stood], before: 52 });
    }),
);

/** A launch on `stateRoot`'s local database, which keeps the account's Manager threads, with Instant surfaces on. */
function threadsLaunch(stateRoot: string) {
  return Effect.gen(function* () {
    const store = yield* localStore(stateRoot);
    const launch = yield* subject({ keptManagerThreads: store.local.held, instantSurfaces: true });
    yield* store.local.open("user-dana", launch.refused);
    yield* launch.open;

    return { ...launch, quit: store.quit };
  });
}

/** The roots of the threads from `from` down to `to`, newest first. */
function threadRoots(from: number, to: number): readonly string[] {
  return threadsDown(from, to).map(([root]) => `root-${root}`);
}

/**
 * A launch that reads two pages of Manager threads and quits, then a
 * relaunch whose newest page more than a page of other threads moved past
 * since, so it meets none of those kept: the relaunch, and the threads it
 * drew kept and then joined.
 */
function relaunchedPastKept() {
  return Effect.gen(function* () {
    const stateRoot = yield* temporaryDirectoryScoped("compose-agents-threads-");
    const before = yield* threadsLaunch(stateRoot);
    before.live.managerThreads.set(threadsRows(threadsDown(151, 101)));
    before.live.managerThreadsOlder.set(threadsRows(threadsDown(101, 51)));

    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* before.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
        yield* settled;
        yield* before.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 102 });
      }),
    );

    yield* before.quit;
    const after = yield* threadsLaunch(stateRoot);
    after.live.managerThreads.set(threadsRows(threadsDown(260, 210)));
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

/** The threads read's parts for the gap under the newest page of 260 down to 211: the threads from 210 down to 200, then those kept from 151 down to 110, each as `edit` leaves it, none where it answers none. */
function gapRows(
  edit: (thread: ReturnType<typeof threadRow>) => ReturnType<typeof threadRow> | undefined,
) {
  const rows = threadsRows([...threadsDown(210, 200), ...threadsDown(151, 110)]);
  const threads = rows.threads.flatMap((thread) => edit(thread) ?? []);
  const roots = new Set(threads.map((thread) => thread.rootId));

  return { threads, messages: rows.messages.filter((message) => roots.has(message.id)) };
}

/** The account's held thread rooted at `root`, as last told. */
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
  "with Instant surfaces on, Manager threads read past the newest page before a relaunch draw at once, and a newest page that moved past them all keeps each one drawn, reading the threads between before those under them",
  () =>
    Effect.gen(function* () {
      const { after, keptRoots, joined } = yield* relaunchedPastKept();

      // Note that since the launch before, the thread rooted at 140 was read on another device and the one rooted at 120 was deleted, so the gap's page reads the first anew and skips the second.
      after.live.managerThreadsOlder.set(
        gapRows((thread) => {
          if (thread.rootId === "root-120") return undefined;

          return thread.rootId === "root-140" ? { ...thread, unread: false } : thread;
        }),
      );

      const gap = yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 211 });
      yield* nextPoll;

      assert.deepEqual(
        {
          keptRoots,
          joined,
          gap,
          read: toldThread(after, "root-140")?.unread,
          filled: toldThreads(after),
        },
        {
          keptRoots: threadRoots(151, 52),
          joined: { roots: [...threadRoots(260, 211), ...threadRoots(151, 52)], before: 211 },
          gap: { landed: true },
          read: false,
          filled: {
            roots: [
              ...threadRoots(260, 200),
              ...threadRoots(151, 52).filter((root) => root !== "root-120"),
            ],
            before: 52,
          },
        },
      );
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "with Instant surfaces on, a kept thread the gap's page skips because it took a reply as the page was read stays drawn when more than a page of threads moved past it since",
  () =>
    Effect.gen(function* () {
      const { after } = yield* relaunchedPastKept();
      after.live.managerThreadsOlder.set(
        gapRows((thread) => (thread.rootId === "root-130" ? undefined : thread)),
      );
      const liveRead = after.client.liveRead;

      // The thread rooted at 130 takes a reply as the gap is read, and more than a page of threads after it, so the newest page next read carries none of them it held.
      vi.spyOn(after.client, "liveRead").mockImplementation((read, params, poll) =>
        params.before === undefined
          ? liveRead(read, params, poll)
          : Effect.tap(liveRead(read, params, poll), () =>
              Effect.sync(() => after.live.managerThreads.set(threadsRows(threadsDown(400, 350)))),
            ),
      );

      yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 211 });
      yield* nextPoll;

      assert.ok(toldThread(after, "root-130"));
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "with Instant surfaces on, a kept thread the gap's page skips as deleted goes once a later page closes the gap a newest page opened over it",
  () =>
    Effect.gen(function* () {
      const { after } = yield* relaunchedPastKept();
      after.live.managerThreadsOlder.set(
        gapRows((thread) => (thread.rootId === "root-120" ? undefined : thread)),
      );
      const liveRead = after.client.liveRead;

      // More than a page of threads moves as the gap is read, so the newest page next read opens a gap over the kept ones.
      vi.spyOn(after.client, "liveRead").mockImplementation((read, params, poll) =>
        params.before === undefined
          ? liveRead(read, params, poll)
          : Effect.tap(liveRead(read, params, poll), () =>
              Effect.sync(() => after.live.managerThreads.set(threadsRows(threadsDown(311, 261)))),
            ),
      );

      yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 211 });
      yield* nextPoll;
      const pending = toldThread(after, "root-120") !== undefined;
      vi.restoreAllMocks();
      after.live.managerThreadsOlder.set(threadsRows(threadsDown(261, 211)));
      yield* after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 262 });
      yield* nextPoll;

      assert.deepEqual(
        { pending, gone: toldThread(after, "root-120") === undefined },
        { pending: true, gone: true },
      );
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "with Instant surfaces on, a kept thread the account marks read while the gap over it is read stays read once the gap's page lands",
  () =>
    Effect.gen(function* () {
      const { after } = yield* relaunchedPastKept();
      after.live.managerThreadsOlder.set(gapRows((thread) => thread));
      const opened = yield* Deferred.make<void>();
      const liveRead = after.client.liveRead;

      // The gap's page is read before the mark, and answers after it.
      vi.spyOn(after.client, "liveRead").mockImplementation((read, params, poll) =>
        params.before === undefined
          ? liveRead(read, params, poll)
          : Effect.andThen(Deferred.await(opened), liveRead(read, params, poll)),
      );

      const reading = yield* Effect.forkChild(
        after.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 211 }),
      );

      yield* settled;

      yield* after.acts.AGENTS_MARK_READ({
        agentId: AGENT_ID,
        readMark: READ_MARK.READ,
        thread: "root-140",
      });

      yield* Deferred.succeed(opened, undefined);
      yield* Fiber.join(reading);
      // A newest page that carries none of the kept threads lets the mark's own draw go.
      after.live.managerThreads.set(threadsRows(threadsDown(261, 211)));
      yield* nextPoll;

      assert.equal(toldThread(after, "root-140")?.unread, false);
    }).pipe(Effect.provide(localPlatform)),
);

/** A message of the Manager's own chat as its read answers it, at `seq`. */
function chatRow(seq: number) {
  const { agentId: _agentId, ...row } = rootRow(`message-${seq}`, seq);

  return row;
}

/** The chat read's parts for the messages from `from` down to `to`, newest first. */
function chatRows(from: number, to: number) {
  return { messages: steps(to, from).toReversed().map(chatRow) };
}

/** A launch on `stateRoot`'s local database, which keeps the Manager's chat, with Instant surfaces on in its workspace alone. */
function chatLaunch(stateRoot: string) {
  return Effect.gen(function* () {
    const store = yield* localStore(stateRoot);

    const launch = yield* subject({
      held: store.local.held,
      agentListed: () => ({ ...AGENT, workspaceId: "workspace-managers" }),
      instantIn: (workspaceId) => workspaceId === "workspace-managers",
    });

    yield* store.local.open("user-dana", launch.refused);
    yield* launch.open;

    return { ...launch, quit: store.quit };
  });
}

it.effect(
  "with Instant surfaces on in a Manager's workspace, the older page of its chat read before a relaunch draws at once under the newest",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-chat-");
      const before = yield* chatLaunch(stateRoot);
      before.live.managerChat.set(chatRows(151, 101));
      before.live.managerChatOlder.set(chatRows(101, 52));

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* before.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
          yield* settled;
          yield* before.acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 102 });
        }),
      );

      yield* before.quit;
      const after = yield* chatLaunch(stateRoot);
      yield* after.acts.AGENTS_MANAGER_CHAT_FOLLOW.hold({ agentId: AGENT_ID });
      const kept = after.managerChats().at(-1)?.[AGENT_ID];

      assert.deepEqual(
        { kept: kept?.kept, seqs: kept?.rows?.messages.map((message) => message.seq) },
        { kept: true, seqs: steps(52, 151).toReversed() },
      );
    }).pipe(Effect.provide(localPlatform)),
);

it.effect(
  "with Instant surfaces on in a Manager's workspace, a message on its way whose row lands in a gap of its chat is let go as the gap is read",
  () =>
    Effect.gen(function* () {
      const harness = yield* subject({
        agentListed: () => ({ ...AGENT, workspaceId: "workspace-managers" }),
        instantIn: (workspaceId) => workspaceId === "workspace-managers",
      });

      harness.live.managerChat.set(chatRows(151, 101));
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

      // The message lands at 180, but the chat's newest page next read starts past it, so it stands in a gap.
      harness.live.managerChat.set(chatRows(260, 210));
      yield* nextPoll;
      const sent = harness.managerChats().at(-1)?.[AGENT_ID]?.rows?.sending?.length;
      harness.live.managerChatOlder.set(chatRows(210, 160));
      yield* harness.acts.AGENTS_MANAGER_CHAT_OLDER({ agentId: AGENT_ID, before: 211 });
      const chat = harness.managerChats().at(-1)?.[AGENT_ID]?.rows;

      assert.deepEqual(
        { sent, sending: chat?.sending, landed: chat?.messages.some((each) => each.seq === 180) },
        { sent: 1, sending: undefined, landed: true },
      );
    }),
);

/** The workspace Instant surfaces is on in, of the account's two, and the other, where it is off. */
const INSTANT_WORKSPACE = "workspace-instant";
const OTHER_WORKSPACE = "workspace-other";

/** A launch whose account is in two workspaces, Instant surfaces on in `INSTANT_WORKSPACE` alone, whose Manager stands in `managerWorkspace`. */
function twoWorkspaces(managerWorkspace: string) {
  return subject({
    instantSurfaces: true,
    instantIn: (workspaceId) => workspaceId === INSTANT_WORKSPACE,
    agentListed: () => ({ ...AGENT, workspaceId: managerWorkspace }),
  });
}

it.effect.each([
  {
    name: "on in its Manager's workspace, a thread's mark stands over a page the service answered before taking it, and is taken back where the service refuses it",
    managerWorkspace: INSTANT_WORKSPACE,
    expected: { drawn: false, polled: false, refused: true },
  },
  {
    name: "on in another workspace alone, a thread's mark is written as with it off, which no refusal takes back over the threads",
    managerWorkspace: OTHER_WORKSPACE,
    expected: { drawn: false, polled: false, refused: false },
  },
])("with Instant surfaces $name", ({ managerWorkspace, expected }) =>
  Effect.gen(function* () {
    const harness = yield* twoWorkspaces(managerWorkspace);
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

    // A page the service read before it took the mark lands while the write stands.
    harness.live.managerThreads.set(threadsRows([[101, 101]]));
    yield* nextPoll;
    const polled = unread();
    yield* Deferred.succeed(refusal, { failure: AGENT_CALL_FAILURE.NOT_FOUND });
    const answered = yield* Fiber.join(marking);

    assert.deepEqual(
      { drawn, polled, refused: unread(), answered },
      { ...expected, answered: { failure: "not-found" } },
    );
  }),
);

it.effect(
  "with Instant surfaces off, a thread's mark the service took stands over the agent's row on the task list no longer, since that list never reads a thread's mark",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const agentKind = taskListKinds(TASK_LIST_KEEPING.WHOLE).agent;

      // The task list holds the Manager, and its wait settles only on a transaction it reads, which a thread's mark never is.
      const list = yield* pool.stand(agentKind, {
        redraw: () => Effect.void,
        confirmation: () => () => Effect.never,
        kept: ephemeral(NOT_KEPT.ONE_SHOT),
      });

      yield* list.answer([{ ...agentListRow(TASK_ID, 1_000), id: AGENT_ID }]);
      const harness = yield* subject({ pool });
      harness.live.managerThreads.set(threadsRows([[101, 101]]));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      vi.spyOn(harness.client, "markRead").mockReturnValue(
        Effect.succeed({ agent: AGENT, txid: "56156850" }),
      );

      yield* harness.acts.AGENTS_MARK_READ({
        agentId: AGENT_ID,
        readMark: READ_MARK.READ,
        thread: "root-101",
      });

      yield* settled;
      assert.equal(pool.standing(agentKind)?.pending.has(AGENT_ID), false);
    }),
);

it.effect(
  "with Instant surfaces on, a mark the service took on a thread below the newest page stands once the read next answers without it",
  () =>
    Effect.gen(function* () {
      const harness = yield* twoWorkspaces(INSTANT_WORKSPACE);
      harness.live.managerThreads.set(threadsRows(threadsDown(151, 101)));
      yield* harness.open;
      yield* harness.acts.AGENTS_MANAGER_THREADS_FOLLOW.hold(undefined);
      yield* settled;
      harness.live.managerThreadsOlder.set(threadsRows(threadsDown(101, 51)));
      yield* harness.acts.AGENTS_MANAGER_THREADS_OLDER({ before: 102 });

      yield* harness.acts.AGENTS_MARK_READ({
        agentId: AGENT_ID,
        readMark: READ_MARK.READ,
        thread: "root-60",
      });

      // The service's next newest page carries none of the older page, so it never says the thread was read.
      harness.live.managerThreads.set(threadsRows(threadsDown(152, 102)));
      yield* nextPoll;

      const thread = harness
        .managerThreads()
        .at(-1)
        ?.["user-dana"]?.rows?.threads.find((each) => each.rootId === "root-60");

      assert.equal(thread?.unread, false);
    }),
);

it.effect(
  "behind Instant surfaces, an older item kept before a relaunch that moved since to All's newest page lets go of none of the kept items it stood beside",
  () =>
    Effect.gen(function* () {
      const stateRoot = yield* temporaryDirectoryScoped("compose-agents-older-");
      yield* olderReadTwoPages(stateRoot);

      // Note that the demo item, the oldest kept, was answered again since, so it now stands on the newest page.
      const answered = { ...DEMO_ITEM, updatedAt: ITEM.updatedAt - 39 * 86_400_000 };
      const after = yield* olderLaunch(stateRoot, true);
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
