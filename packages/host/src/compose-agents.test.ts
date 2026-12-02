import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { ServiceReach } from "@repo/features";
import type { AgentBoot } from "@repo/features/agent-boot";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_CURSOR_START,
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentStatus,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR, INBOX_REPLY, type InboxItem } from "@repo/features/inbox-wire";
import type { TranscriptNowAnswer } from "@repo/features/live-wire";
import { ForegroundClock } from "@repo/runtime/effect";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type EntityPool, entityPool } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { isRecord, type WireRecord, type WireValue } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { Deferred, Effect, Exit, Fiber, Layer, Scope, Stream, SubscriptionRef } from "effect";
import { TestClock } from "effect/testing";
import { type AppTranscript, OWN_TRANSCRIPT } from "./app-state.js";
import { INBOX_KEEPING, INBOX_THREAD } from "./inbox-collections.js";
import { type LocalCopy, localCopy } from "./local-copy.js";
import { LocalDatabaseDriver } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import {
  AGENT,
  AGENT_ID,
  FOLLOWED,
  holding,
  ITEM,
  type ItemsLive,
  LIVE_ANSWERED,
  NOW,
  nextPoll,
  OFFLINE,
  PAGE,
  settled,
  subject,
  TASK_ID,
  type TranscriptLive,
  WORKSPACE_ID,
} from "./testing/agents-subject.js";
import { localPlatform, localStore } from "./testing/local-store.js";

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

/** The key a message sent from a window goes under. */
const SENT_KEY = "a3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

/** A message sent to the agent, as the window asks it. */
const SENT = { agentId: AGENT_ID, text: "Deploy to staging", clientKey: SENT_KEY };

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
  "an agent's transcript read before a relaunch is drawn from the account's local database as a window holds it after, marked kept through a read that fails, its first newest page replaces it whole, and deleting the agent lets go of it on disk",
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

/** The account's items as the window is told them, by plan. */
function byPlan(tasks: Readonly<Record<string, readonly InboxItem[]>>) {
  return { rows: { [INBOX_SCOPE_KIND.TASK]: tasks } };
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
