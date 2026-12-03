import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { CALL_FAULT, ServiceReach } from "@repo/features";
import type { AgentBoot } from "@repo/features/agent-boot";
import { AGENT_CALL_FAILURE, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_CURSOR_START,
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentStatus,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { INBOX_MESSAGE_AUTHOR, INBOX_REPLY, type InboxItem } from "@repo/features/inbox-wire";
import type { LIVE_READ, TranscriptNowAnswer } from "@repo/features/live-wire";
import { REPLY_BUTTON_ACTION, type ReplyButtonView } from "@repo/features/reply-button-wire";
import { ForegroundClock } from "@repo/runtime/effect";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type EntityPool, entityPool } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { isRecord, type WireRecord, type WireValue } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { Deferred, Effect, Exit, Fiber, Layer, Scope, Stream, SubscriptionRef } from "effect";
import { TestClock } from "effect/testing";
import { type AppState, type AppTranscript, OWN_TRANSCRIPT } from "./app-state.js";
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
