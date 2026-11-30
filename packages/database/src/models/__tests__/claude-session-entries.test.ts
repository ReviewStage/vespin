import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { claudeSessionEntries } from "../../schemas/claude-session-entry.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, plansOf, startTask } from "../../testing/index.js";
import { createAgent } from "../agent-store.js";
import {
  appendSessionEntries,
  copySessionEntries,
  deleteSessionEntries,
  holdsSession,
  listSessionEntrySessions,
  listSessionEntrySubkeys,
  loadSessionEntries,
  loadSessionEntryPage,
  markSessionBroken,
  markSessionsForResume,
  type SessionEntryPage,
} from "../claude-session-entries.js";
import { deleteConversations } from "../conversation-delete.js";

/**
 * An agent's CLI transcript as Anthropic's reference Postgres store keeps
 * it, over a real dialect: the example's append, load, list, and delete,
 * each narrowed to the account's own conversation, a Start's copy of its
 * source's rows, and the rows' going with their conversation's purge.
 * Synthetic accounts throughout.
 */

const PROJECT = "-workspace-repository";
const SESSION = "6f1c2a4e-0d3b-4c55-9a8e-2f7d1b9c0e11";
const MAIN = { projectKey: PROJECT, sessionId: SESSION };
const SUBAGENT = { ...MAIN, subpath: "subagents/agent-1" };

const entry = (uuid: string) => ({ type: "user", uuid, message: { role: "user", content: uuid } });

/** A session's root: its first entry, the user's, with no parent. */
const root = (uuid: string) => ({ ...entry(uuid), parentUuid: null });

/** An entry of the kind given, standing alone in its chain. */
const said = (type: string, uuid: string) => ({ ...entry(uuid), type, parentUuid: null });

/** A compaction preserving the message given, which lists in `allUuids` a message never written, as the CLI's do. */
const compaction = (uuid: string, kept: string) => ({
  ...said("system", uuid),
  subtype: "compact_boundary",
  compactMetadata: {
    preservedMessages: { anchorUuid: "s", uuids: [kept], allUuids: [kept, "unwritten"] },
  },
});

/**
 * A session compacted twice, its latest compaction preserving the message
 * given: its whole transcript, and what a resume from that compaction loads
 * where the message is stored, the title before it kept.
 */
function compactedSession(preserved: string) {
  const title = { type: "custom-title", customTitle: "Invitations", sessionId: SESSION };

  const before = [
    root("a"),
    said("assistant", "b"),
    compaction("k1", "b"),
    title,
    said("user", "c"),
  ];

  const after = [said("assistant", "d"), compaction("k2", preserved), said("user", "s")];

  return { before, after, whole: [...before, ...after], resumed: [title, ...after] };
}

/** A compacted session appended in two batches, as the SDK mirrors it. */
const appendCompacted = (
  userId: string,
  conversationId: string,
  compacted: ReturnType<typeof compactedSession>,
) =>
  Effect.andThen(
    appendSessionEntries(userId, conversationId, MAIN, compacted.before),
    appendSessionEntries(userId, conversationId, MAIN, compacted.after),
  );

/** A key's whole transcript as the account reads it, none read as no entries. */
const loaded = (userId: string, conversationId: string, key: typeof MAIN | typeof SUBAGENT) =>
  loadSessionEntries(userId, conversationId, key).pipe(Effect.map(Option.getOrElse(() => [])));

/** A key's transcript read page by page from its first, each page's entries in its own list. */
const paged = (
  userId: string,
  conversationId: string,
  key: typeof MAIN | typeof SUBAGENT,
  options: { readonly fromLatestCompaction?: boolean } = {},
) =>
  Effect.gen(function* () {
    const pages: Array<ReadonlyArray<unknown>> = [];
    let after: number | null = null;

    do {
      const page: SessionEntryPage = yield* loadSessionEntryPage(
        userId,
        conversationId,
        key,
        after,
        options,
      );

      pages.push(page.entries);
      after = page.next;
    } while (after !== null);

    return pages;
  });

/** An account of its own with an agent of its own, by the agent's conversation. */
const openAgent = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Effect.flatMap(Database, (db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );
  const task = yield* startTask(userId, { name: "Invitations" });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    descriptionSnapshot: "# Invitations\n",
    prompt: null,
    repository: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  return { userId, conversationId: Option.getOrThrow(started).agent.conversationId };
});

it.layer(getTestDB())("an agent's stored CLI transcript", (it) => {
  it.effect("a session's transcripts load in order, list, and delete with their subpaths", () =>
    Effect.gen(function* () {
      const { userId, conversationId } = yield* openAgent;
      yield* appendSessionEntries(userId, conversationId, MAIN, [entry("a"), entry("b")]);
      yield* appendSessionEntries(userId, conversationId, SUBAGENT, [entry("s")]);
      yield* appendSessionEntries(userId, conversationId, MAIN, [entry("c")]);

      assert.deepEqual(yield* loaded(userId, conversationId, MAIN), [
        entry("a"),
        entry("b"),
        entry("c"),
      ]);
      assert.deepEqual(yield* loaded(userId, conversationId, SUBAGENT), [entry("s")]);
      assert.deepEqual(yield* paged(userId, conversationId, MAIN), [
        [entry("a"), entry("b"), entry("c")],
      ]);
      assert.deepEqual(yield* paged(userId, conversationId, SUBAGENT), [[entry("s")]]);
      assert.deepEqual(
        (yield* listSessionEntrySessions(userId, conversationId, PROJECT)).map(
          (listed) => listed.sessionId,
        ),
        [SESSION],
      );
      assert.deepEqual(yield* listSessionEntrySubkeys(userId, conversationId, MAIN), [
        SUBAGENT.subpath,
      ]);

      yield* deleteSessionEntries(userId, conversationId, MAIN);
      assert.deepEqual(yield* loaded(userId, conversationId, MAIN), []);
      assert.deepEqual(yield* loaded(userId, conversationId, SUBAGENT), []);
    }),
  );

  it.effect("an account reads and writes its own agent's transcript, and never another's", () =>
    Effect.gen(function* () {
      const owner = yield* openAgent;
      const other = yield* openAgent;
      yield* appendSessionEntries(owner.userId, owner.conversationId, MAIN, [entry("a")]);

      yield* appendSessionEntries(other.userId, owner.conversationId, MAIN, [entry("x")]);
      yield* deleteSessionEntries(other.userId, owner.conversationId, MAIN);
      assert.deepEqual(yield* loaded(other.userId, owner.conversationId, MAIN), []);
      assert.deepEqual(
        yield* listSessionEntrySessions(other.userId, owner.conversationId, PROJECT),
        [],
      );
      assert.deepEqual(yield* loaded(owner.userId, owner.conversationId, MAIN), [entry("a")]);
    }),
  );

  it.effect(
    "a session is held from its first entry where its root is stored, never where only a tail is, and a Start's copy of its source's transcript holds it as the source does",
    () =>
      Effect.gen(function* () {
        const source = yield* openAgent;
        const started = yield* openAgent;
        const tail = yield* openAgent;
        yield* appendSessionEntries(source.userId, source.conversationId, MAIN, [
          root("a"),
          entry("b"),
        ]);
        yield* appendSessionEntries(tail.userId, tail.conversationId, MAIN, [
          entry("b"),
          { type: "cost-state", sessionId: SESSION },
        ]);

        assert.equal(yield* holdsSession(source.userId, source.conversationId, SESSION), true);
        assert.equal(yield* holdsSession(tail.userId, tail.conversationId, SESSION), false);
        assert.equal(yield* holdsSession(started.userId, started.conversationId, SESSION), false);
        // A Cursor agent's store opens with the agent's row, whichever of its rows the store holds.
        const cursor = { projectKey: "cursor", sessionId: "agent-cursor" };
        yield* appendSessionEntries(tail.userId, tail.conversationId, cursor, [
          { type: "agent", agent: { agentId: "agent-cursor" } },
        ]);
        assert.equal(yield* holdsSession(tail.userId, tail.conversationId, "agent-cursor"), true);
        // Note that the copy takes one row a batch, so its rows land across batches in their order.
        yield* copySessionEntries(source, started.conversationId, undefined, { rowsPerBatch: 1 });
        assert.equal(yield* holdsSession(started.userId, started.conversationId, SESSION), true);
        assert.deepEqual(yield* loaded(started.userId, started.conversationId, MAIN), [
          root("a"),
          entry("b"),
        ]);
        assert.deepEqual(yield* loaded(source.userId, source.conversationId, MAIN), [
          root("a"),
          entry("b"),
        ]);
      }),
  );

  it.effect(
    "a Start's copy re-keyed to a new checkout moves the CLI's transcript to it and leaves each project kept where it stands",
    () =>
      Effect.gen(function* () {
        const source = yield* openAgent;
        const started = yield* openAgent;
        const cursor = { projectKey: "cursor", sessionId: "agent-cursor" };
        const moved = { ...MAIN, projectKey: "-workspace-elsewhere" };
        yield* appendSessionEntries(source.userId, source.conversationId, MAIN, [root("a")]);
        yield* appendSessionEntries(source.userId, source.conversationId, cursor, [entry("c")]);

        yield* copySessionEntries(source, started.conversationId, {
          projectKey: moved.projectKey,
          keptProjects: ["codex", "cursor"],
        });

        assert.deepEqual(yield* loaded(started.userId, started.conversationId, moved), [root("a")]);
        assert.deepEqual(yield* loaded(started.userId, started.conversationId, MAIN), []);
        assert.deepEqual(
          yield* loadSessionEntries(started.userId, started.conversationId, cursor).pipe(
            Effect.map(Option.getOrElse(() => [])),
          ),
          [entry("c")],
        );
      }),
  );

  it.effect(
    "a session larger than one page loads whole and in order across its pages, and another account pages none of it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAgent;
        const other = yield* openAgent;

        // Note that each entry of three megabytes holds more than a page's bytes alone, though far fewer than its count.
        const large = ["a", "b", "c"].map((uuid) => ({
          ...entry(uuid),
          toolOutput: uuid.repeat(3 * 1024 * 1024),
        }));

        yield* appendSessionEntries(owner.userId, owner.conversationId, MAIN, large);

        const pages = yield* paged(owner.userId, owner.conversationId, MAIN);
        assert.ok(pages.length > 1);
        assert.ok(pages.every((page) => page.length > 0));
        assert.deepEqual(pages.flat(), large);
        assert.deepEqual(yield* paged(other.userId, owner.conversationId, MAIN), [[]]);
      }),
  );

  it.effect.each([
    { found: true, from: "the earliest message its latest compaction preserves" },
    {
      found: false,
      from: "its first entry, where a message the compaction preserves is not stored",
    },
  ])(
    "a resume from the latest compaction loads the transcript from $from, every other kind kept",
    ({ found }) =>
      Effect.gen(function* () {
        const { userId, conversationId } = yield* openAgent;
        const compacted = compactedSession(found ? "d" : "lost");
        yield* appendCompacted(userId, conversationId, compacted);

        assert.deepEqual(
          yield* paged(userId, conversationId, MAIN, { fromLatestCompaction: true }),
          [found ? compacted.resumed : compacted.whole],
        );
      }),
  );

  it.effect(
    "a session stored before the marks resumes whole until the sweep has marked it, then from its latest compaction",
    () =>
      Effect.gen(function* () {
        const { userId, conversationId } = yield* openAgent;
        const compacted = compactedSession("d");
        yield* appendCompacted(userId, conversationId, compacted);
        const fromLatestCompaction = { fromLatestCompaction: true };

        // A row from before the marks carries none, and no queue names its session until the sweep's scan finds it.
        yield* Effect.flatMap(Database, (db) =>
          db
            .update(claudeSessionEntries)
            .set({ resumeRole: null, entryUuid: null, resumeFrom: null })
            .where(eq(claudeSessionEntries.conversationId, conversationId)),
        );
        assert.deepEqual(yield* paged(userId, conversationId, MAIN, fromLatestCompaction), [
          compacted.whole,
        ]);

        // Note that each sweep scans one session and marks a few rows, so the session is found and marked across several.
        const bounds = { sessionsPerSweep: 1, rowsPerSweep: 3, rowsPerBatch: 2 };

        while ((yield* markSessionsForResume(bounds)) > 0);

        assert.deepEqual(yield* paged(userId, conversationId, MAIN, fromLatestCompaction), [
          compacted.resumed,
        ]);
      }),
  );

  it.effect(
    "a page of a transcript takes each entry off the key's index, sorting only the page",
    () =>
      Effect.gen(function* () {
        for (const key of [MAIN, SUBAGENT]) {
          const [page] = yield* plansOf(
            loadSessionEntryPage(`user-${randomUUID()}`, randomUUID(), key, null),
          );

          const plan = page?.plan ?? "";

          assert.doesNotMatch(plan, /Filter: .*subpath/);
          // Note that the one sort is the page's own order, never a step's over the rest of the session.
          assert.equal(plan.match(/Sort Key/g)?.length, 1);
        }

        // A resume's start is read off the same index, from the transcript's end back.
        const [start] = yield* plansOf(
          loadSessionEntryPage(`user-${randomUUID()}`, randomUUID(), MAIN, null, {
            fromLatestCompaction: true,
          }),
        );

        assert.match(start?.plan ?? "", /Index Scan Backward using claude_session_entries_key_idx/);
      }),
  );

  it.effect("a transcript goes with its conversation when a delete removes it", () =>
    Effect.gen(function* () {
      const { userId, conversationId } = yield* openAgent;
      const kept = yield* openAgent;
      yield* appendSessionEntries(userId, conversationId, MAIN, [entry("a")]);
      yield* appendSessionEntries(kept.userId, kept.conversationId, MAIN, [entry("k")]);

      yield* deleteConversations([conversationId]);

      assert.deepEqual(yield* loaded(userId, conversationId, MAIN), []);
      assert.deepEqual(yield* loaded(kept.userId, kept.conversationId, MAIN), [entry("k")]);
    }),
  );

  it.effect(
    "a Start's copy cut off between its batches holds no session, and copying again leaves one whole copy, held where its source's is and broken where its source's is",
    () =>
      Effect.gen(function* () {
        const source = yield* openAgent;
        const started = yield* openAgent;
        const gapped = { ...MAIN, sessionId: "7a2d3b5f-1e4c-4d66-8b9f-3a8e2c0d1f22" };
        const whole = [root("a"), entry("b"), entry("c")];
        yield* appendSessionEntries(source.userId, source.conversationId, MAIN, whole);
        yield* appendSessionEntries(source.userId, source.conversationId, gapped, [root("g")]);
        yield* markSessionBroken(source.userId, source.conversationId, gapped.sessionId);

        // Note that a copy cut off after its first batch, by a failure or its instance going away, leaves that batch's rows and its guard on each session it copies.
        yield* appendSessionEntries(started.userId, started.conversationId, MAIN, [root("a")]);
        yield* markSessionBroken(started.userId, started.conversationId, MAIN.sessionId);
        assert.equal(
          yield* holdsSession(started.userId, started.conversationId, SESSION),
          false,
          "a copy cut off holds no session a launch would resume from",
        );

        yield* copySessionEntries(source, started.conversationId, undefined, { rowsPerBatch: 2 });

        assert.deepEqual(yield* loaded(started.userId, started.conversationId, MAIN), whole);
        assert.equal(yield* holdsSession(started.userId, started.conversationId, SESSION), true);
        assert.equal(
          yield* holdsSession(started.userId, started.conversationId, gapped.sessionId),
          false,
          "a session broken in the source stays broken in the copy",
        );
      }),
  );
});
