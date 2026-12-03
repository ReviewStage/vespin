/**
 * isolation-conversations.test.ts -- an agent's conversation and its lines, which no account outside its reach reads or writes.
 *
 * Over a real dialect, an agent's conversation, its lines, transcript, pictures, and queue, reach
 * none but the account, member, or workspace they belong to: each case
 * writes as one synthetic account and reads, changes, or deletes as
 * another, a teammate, or an outsider. The cases share one PGlite, so each
 * opens its own accounts and workspaces and never reads a table whole.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "@effect/vitest";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { wireValidatedTool } from "@repo/features/turn-run/tool-set";
import {
  CARRY_ON_REASON,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { USAGE_LIMIT_AGENT, USAGE_LIMIT_PART } from "@repo/wire/ui-messages";
import { and, asc, eq } from "drizzle-orm";
import { Duration, Effect, Option, Result, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { agentRead } from "../../schemas/agent-read.js";
import { user } from "../../schemas/auth.js";
import { conversations, messages, turns } from "../../schemas/storage.js";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
} from "../../storage-vocabulary.js";
import { getTestDB, openAccount, startTask } from "../../testing/index.js";
import { settleRunnerLostTurns } from "../abandoned-turns.js";
import { carryOnsUnanswered } from "../agent-carry-ons.js";
import { markAgentRead } from "../agent-chat-reads.js";
import {
  claimQueuedMessage,
  editQueuedMessage,
  pauseAgentQueue,
  queueAgentMessage,
  readAgentQueue,
  reorderAgentQueue,
  resumeAgentQueue,
  takeQueuedMessage,
} from "../agent-queue-store.js";
import { writeAgentRunnerRecord } from "../agent-runner-record.js";
import { createAgent, recordAgentRunnerToken } from "../agent-store.js";
import { ATTACHMENT_BODY } from "../attachment-body.js";
import {
  appendSessionEntries,
  deleteSessionEntries,
  listSessionEntrySessions,
  loadSessionEntries,
  loadSessionEntryPage,
  type SessionEntryPage,
} from "../claude-session-entries.js";
import {
  keepConversationPicture,
  type PictureToKeep,
  readConversationPicture,
} from "../conversation-pictures.js";
import { REWIND_REFUSAL, rewindConversation } from "../conversation-rewind.js";
import {
  listMessagesBefore,
  listMessagesFrom,
  listMessagesPast,
  messageCursorNow,
  readMessageById,
} from "../message-reads.js";
import { nativeCallKeyOf, readNativeCallKeys } from "../native-call-keys.js";
import {
  readNativeProjection,
  readNativeSequence,
  withNativeProjection,
} from "../native-projection-store.js";
import { claimRuntimeSession } from "../recorded-session.js";
import { acceptRunnerLine, queueRunnerLine, runnerLinesPast } from "../runner-line-store.js";
import { type ConversationTarget, storeWriter } from "../writer.js";

it.layer(getTestDB())(
  "an agent's conversation and its lines, which no account outside its reach reads or writes",
  (it) => {
    describe("a coding agent's carry-ons", () => {
      const NOW = new Date("2026-11-24T19:00:00Z");

      const openAgent = (userId: string) =>
        Effect.gen(function* () {
          const task = yield* startTask(userId, { name: "Invitations", repository: "acme/relay" });

          const started = yield* createAgent(userId, {
            taskId: task.id,
            idempotencyKey: randomUUID(),
            model: "openai/gpt-5.5",
            effort: "high",
            descriptionSnapshot: "# Invitations\n",
            prompt: null,
            repository: "acme/relay",
            runtime: CONVERSATION_RUNTIME.CODEX,
          });

          return Option.getOrThrow(started).agent;
        });

      const WORDS = [{ type: "text", text: "Words." }] as const;

      /**
       * The rows the count reads: a carry-on line, a line of the developer's, the
       * agent's own answer, which a turn of its own writes, and a turn's row that
       * holds only the notice of a usage limit, as a harness out of its plan writes
       * before the model is ever called.
       */
      const LINE = {
        CARRY_ON: {
          role: MESSAGE_ROLE.USER,
          metadata: { channel: MESSAGE_CHANNEL.CARRY_ON, reason: CARRY_ON_REASON.RUNNER_LOST },
          parts: WORDS,
          answer: false,
        },
        TYPED: {
          role: MESSAGE_ROLE.USER,
          metadata: { channel: MESSAGE_CHANNEL.TYPED },
          parts: WORDS,
          answer: false,
        },
        ANSWER: { role: MESSAGE_ROLE.ASSISTANT, metadata: null, parts: WORDS, answer: true },
        USAGE_LIMIT: {
          role: MESSAGE_ROLE.ASSISTANT,
          metadata: null,
          parts: [
            {
              type: USAGE_LIMIT_PART,
              id: "1",
              data: { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt: NOW.getTime() + 3_600_000 },
            },
          ],
          answer: true,
        },
      } as const;

      /** One row of the agent's conversation at the place given. */
      const written = (
        agent: { readonly userId: string; readonly conversationId: string },
        seq: number,
        line: (typeof LINE)[keyof typeof LINE],
      ) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const { userId, conversationId } = agent;
          const turnId = line.answer ? randomUUID() : null;

          if (turnId !== null) {
            yield* db.insert(turns).values({
              id: turnId,
              userId,
              conversationId,
              origin: TURN_ORIGIN.TYPED,
              status: TURN_STATUS.SETTLED,
            });
          }

          yield* db.insert(messages).values({
            userId,
            conversationId,
            seq,
            turnId,
            clientId: randomUUID(),
            role: line.role,
            parts: [...line.parts],
            metadata: line.metadata,
            placedAt: NOW,
          });
        });

      it.effect(
        "the carry-on lines since the agent last answered are counted, its own starter's alone",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const other = yield* openAccount;
            const agent = yield* openAgent(owner);
            const target = { userId: owner, conversationId: agent.conversationId };

            // Before the agent ever answered, every carry-on counts.
            yield* written(agent, 1, LINE.TYPED);
            yield* written(agent, 2, LINE.CARRY_ON);
            assert.equal(yield* carryOnsUnanswered(target), 1);

            // Its answer resets the count; the developer's own line counts for nothing.
            yield* written(agent, 3, LINE.ANSWER);
            assert.equal(yield* carryOnsUnanswered(target), 0);
            yield* written(agent, 4, LINE.CARRY_ON);
            yield* written(agent, 5, LINE.TYPED);
            yield* written(agent, 6, LINE.CARRY_ON);
            assert.equal(yield* carryOnsUnanswered(target), 2);

            assert.equal(
              yield* carryOnsUnanswered({ userId: other, conversationId: agent.conversationId }),
              0,
              "another account reads none of the agent's lines",
            );
          }),
      );
    });

    describe("a Manager's chat's read marks", () => {
      const EARLIER = new Date("2026-11-19T12:00:00Z");
      const LATER = new Date("2026-11-19T12:30:00Z");

      const openAgent = (userId: string) =>
        Effect.gen(function* () {
          const task = yield* startTask(userId, { name: "Billing", repository: "acme/relay" });

          const started = yield* createAgent(userId, {
            taskId: task.id,
            idempotencyKey: randomUUID(),
            model: "openai/gpt-5.5",
            effort: "high",
            descriptionSnapshot: "# Billing\n",
            prompt: null,
            repository: "acme/relay",
            runtime: CONVERSATION_RUNTIME.CODEX,
          });

          return Option.getOrThrow(started).agent.id;
        });

      /** The instant the member's mark of the agent reads through and whether it stands marked unread by hand, or none where they never looked. */
      const markOf = (userId: string, agentId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;

          const rows = yield* db
            .select({ readThrough: agentRead.readThrough, markedUnread: agentRead.markedUnread })
            .from(agentRead)
            .where(and(eq(agentRead.userId, userId), eq(agentRead.agentId, agentId)));

          const [mark] = rows;

          return mark === undefined
            ? undefined
            : [mark.readThrough.toISOString(), mark.markedUnread];
        });

      it.effect("a member's look moves their own mark alone, and never moves it back", () =>
        Effect.gen(function* () {
          const reader = yield* openAccount;
          const teammate = yield* openAccount;
          const agentId = yield* openAgent(reader);

          yield* markAgentRead(reader, agentId, LATER);
          yield* markAgentRead(reader, agentId, EARLIER);

          assert.deepEqual(
            [yield* markOf(reader, agentId), yield* markOf(teammate, agentId)],
            [[LATER.toISOString(), false], undefined],
          );
        }),
      );
    });

    describe("an agent's queue", () => {
      /** An account holding one agent. */
      const openAccount = Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });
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

        return { userId, agentId: Option.getOrThrow(started).agent.id };
      });

      it.effect("no account reads or writes the queue of an agent it does not reach", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const other = yield* openAccount;
          yield* queueAgentMessage(owner.userId, owner.agentId, {
            id: randomUUID(),
            text: "Theirs",
          });
          yield* pauseAgentQueue(owner.agentId, QUEUE_PAUSE.STOPPED);

          const [theirs] = Option.getOrThrow(
            yield* readAgentQueue(owner.userId, owner.agentId),
          ).messages;

          assert.ok(theirs !== undefined);

          assert.ok(Option.isNone(yield* readAgentQueue(other.userId, owner.agentId)));
          assert.ok(
            Option.isNone(
              yield* queueAgentMessage(other.userId, owner.agentId, {
                id: randomUUID(),
                text: "Intruder",
              }),
            ),
          );
          assert.ok(
            Option.isNone(yield* editQueuedMessage(other.userId, owner.agentId, theirs.id, "x")),
          );
          assert.ok(
            Option.isNone(yield* reorderAgentQueue(other.userId, owner.agentId, [theirs.id])),
          );
          assert.ok(
            Option.isNone(yield* takeQueuedMessage(other.userId, owner.agentId, theirs.id)),
          );
          assert.ok(Option.isNone(yield* resumeAgentQueue(other.userId, owner.agentId)));
          assert.ok(
            Option.isNone(yield* claimQueuedMessage(other.userId, owner.agentId, theirs.id)),
          );

          // Nothing the other account tried moved the queue on: its revision is the owner's two changes.
          assert.deepEqual(Option.getOrThrow(yield* readAgentQueue(owner.userId, owner.agentId)), {
            messages: [theirs],
            paused: { because: QUEUE_PAUSE.STOPPED, refusal: undefined },
            revision: 2,
          });
        }),
      );
    });

    describe("an agent's stored CLI transcript", () => {
      const PROJECT = "-workspace-repository";
      const SESSION = "6f1c2a4e-0d3b-4c55-9a8e-2f7d1b9c0e11";
      const MAIN = { projectKey: PROJECT, sessionId: SESSION };
      const SUBAGENT = { ...MAIN, subpath: "subagents/agent-1" };

      const entry = (uuid: string) => ({
        type: "user",
        uuid,
        message: { role: "user", content: uuid },
      });

      /** A key's whole transcript as the account reads it, none read as no entries. */
      const loaded = (userId: string, conversationId: string, key: typeof MAIN | typeof SUBAGENT) =>
        loadSessionEntries(userId, conversationId, key).pipe(
          Effect.map(Option.getOrElse(() => [])),
        );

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
    });

    describe("a conversation's pictures", () => {
      /** A synthetic picture, its bytes told apart by `mark` and uploaded afresh under a new id each time it is handed in; the store keeps what it is handed and sniffs nothing. */
      function picture(mark: number): PictureToKeep {
        const id = randomUUID();

        return {
          stored: { id, blobKey: `attachments/${id}`, byteCount: 6 },
          sha256: mark.toString(16).padStart(64, "0"),
          contentType: INBOX_IMAGE_TYPE.PNG,
          width: 1200,
          height: 720,
        };
      }

      const openConversation = Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });

        const [row] = yield* db
          .insert(conversations)
          .values({ userId, kind: CONVERSATION_KIND.AGENT })
          .returning({ id: conversations.id });

        assert.ok(row);
        const target: ConversationTarget = { userId, conversationId: row.id };

        return target;
      });

      it.effect(
        "the same bytes are one picture, read back through their own conversation alone",
        () =>
          Effect.gen(function* () {
            const owner = yield* openConversation;
            const other = yield* openConversation;

            const first = yield* keepConversationPicture(owner, picture(1));
            const again = yield* keepConversationPicture(owner, picture(1));
            const elsewhere = yield* keepConversationPicture(other, picture(1));

            assert.ok(Option.isSome(first) && Option.isSome(again) && Option.isSome(elsewhere));
            assert.deepEqual(
              again.value,
              first.value,
              "a picture handed in twice is the row kept first",
            );
            assert.notEqual(
              elsewhere.value.id,
              first.value.id,
              "another conversation keeps its own",
            );
            assert.deepEqual(
              { ...first.value, id: "" },
              { id: "", mediaType: INBOX_IMAGE_TYPE.PNG, width: 1200, height: 720, byteCount: 6 },
            );
            const read = yield* readConversationPicture(owner.conversationId, first.value.id);
            assert.deepEqual(
              read,
              Option.some({
                contentType: INBOX_IMAGE_TYPE.PNG,
                body: { kind: ATTACHMENT_BODY.STORED, blobKey: `attachments/${first.value.id}` },
              }),
            );
            assert.deepEqual(
              yield* readConversationPicture(other.conversationId, first.value.id),
              Option.none(),
              "a picture is not read through another account's conversation",
            );
          }),
      );
    });

    describe("rewinding a coding agent's conversation", () => {
      const openConversation = Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });
        const task = yield* startTask(userId, { name: "Teammate invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Teammate invitations",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agent = Option.getOrThrow(started).agent;

        return { userId, conversationId: agent.conversationId };
      });

      type Target = Effect.Success<typeof openConversation>;

      /** A turn queued at the instant given, settled. */
      const turnAt = (target: Target, at: number) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          yield* db.insert(turns).values({
            id,
            ...target,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            queuedAt: new Date(at),
          });

          return id;
        });

      /** A row of the conversation at the sequence given, by the role and turn given; answers its id. */
      const rowAt = (
        target: Target,
        seq: number,
        role: typeof MESSAGE_ROLE.USER | typeof MESSAGE_ROLE.ASSISTANT,
        turnId: string | null,
        at: number,
        takenAfterStep: number | null = null,
      ) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          yield* db.insert(messages).values({
            id,
            ...target,
            seq,
            turnId,
            clientId: `client-${seq}`,
            role,
            parts: [{ type: "text", text: `row ${seq}` }],
            placedAt: new Date(at),
            createdAt: new Date(at),
            takenAfterStep,
          });

          return id;
        });

      /** Two answered lines and a third awaiting its turn. */
      const threeLines = (target: Target) =>
        Effect.gen(function* () {
          const first = yield* turnAt(target, 1_000);
          const firstLine = yield* rowAt(target, 1, MESSAGE_ROLE.USER, first, 1_000);
          yield* rowAt(target, 2, MESSAGE_ROLE.ASSISTANT, first, 1_001);
          const second = yield* turnAt(target, 2_000);
          const secondLine = yield* rowAt(target, 3, MESSAGE_ROLE.USER, second, 2_000);
          const answer = yield* rowAt(target, 4, MESSAGE_ROLE.ASSISTANT, second, 2_001);
          yield* rowAt(target, 5, MESSAGE_ROLE.USER, null, 3_000);

          return { first, firstLine, second, secondLine, answer };
        });

      /** What stands of the conversation: its rows' sequences, its turns, and how it is marked. */
      const standing = (target: Target) =>
        Effect.gen(function* () {
          const db = yield* Database;

          const rows = yield* db
            .select({ seq: messages.seq })
            .from(messages)
            .where(eq(messages.conversationId, target.conversationId))
            .orderBy(asc(messages.seq));

          const turnRows = yield* db
            .select({ id: turns.id, status: turns.status })
            .from(turns)
            .where(eq(turns.conversationId, target.conversationId));

          const [conversation] = yield* db
            .select({
              journalRevision: conversations.journalRevision,
              rewoundRevision: conversations.rewoundRevision,
            })
            .from(conversations)
            .where(eq(conversations.id, target.conversationId));

          return {
            seqs: rows.map((row) => row.seq),
            turns: turnRows.map((row) => row.id),
            statuses: turnRows.map((row) => row.status),
            conversation,
          };
        });

      it.effect("never cuts another account's conversation", () =>
        Effect.gen(function* () {
          const target = yield* openConversation;
          const stranger = yield* openConversation;
          const { secondLine } = yield* threeLines(target);

          const refused = yield* rewindConversation(
            { userId: stranger.userId, conversationId: target.conversationId },
            secondLine,
          );

          assert.deepEqual(refused, Result.fail(REWIND_REFUSAL.NOT_FOUND));
          assert.deepEqual((yield* standing(target)).seqs, [1, 2, 3, 4, 5]);
        }),
      );
    });

    describe("a conversation's reader", () => {
      const openConversation = (userId: string, parentConversationId?: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          yield* db.insert(conversations).values({
            id,
            userId,
            kind:
              parentConversationId === undefined
                ? CONVERSATION_KIND.OBSERVED
                : CONVERSATION_KIND.CHILD,
            ...(parentConversationId === undefined ? undefined : { parentConversationId }),
          });

          return id;
        });

      /** A developer's line no turn owns, written at `at` where given. */
      const writeLine = (userId: string, conversationId: string, seq: number, at = new Date()) =>
        Database.use((db) =>
          db.insert(messages).values({
            userId,
            conversationId,
            seq,
            clientId: randomUUID(),
            role: MESSAGE_ROLE.USER,
            parts: [{ type: "text", text: `Line ${seq}` }],
            metadata: { channel: MESSAGE_CHANNEL.TYPED },
            createdAt: at,
            placedAt: at,
          }),
        );

      it.effect(
        "a reader at the cursor now has every row, so a read past it answers only what lands after; another account's conversation is the start",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const other = yield* openAccount;
            const conversation = yield* openConversation(owner);
            assert.equal((yield* messageCursorNow(owner, conversation)).seq, 0);
            yield* writeLine(owner, conversation, 1);
            yield* writeLine(owner, conversation, 2);

            const now = yield* messageCursorNow(owner, conversation);
            assert.equal(now.seq, 2);
            assert.equal((yield* listMessagesPast(owner, conversation, {}, now)).cursor.seq, 2);
            yield* writeLine(owner, conversation, 3);
            assert.equal((yield* listMessagesPast(owner, conversation, {}, now)).cursor.seq, 3);
            assert.deepEqual(yield* messageCursorNow(other, conversation), { seq: 0, revision: 0 });
          }),
      );

      it.effect(
        "a read back from the end answers the newest rows below the sequence asked, and a read on from a place the oldest at or above it, oldest first, and none of another account's conversation",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const other = yield* openAccount;
            const conversation = yield* openConversation(owner);

            for (const seq of [1, 2, 3, 4, 5]) yield* writeLine(owner, conversation, seq);

            const seqsOf = (read: Effect.Success<ReturnType<typeof listMessagesBefore>>) =>
              read.ok ? read.value.map((record) => record.seq) : assert.fail("the page read");

            assert.deepEqual(
              seqsOf(
                yield* listMessagesBefore(owner, conversation, {}, Number.MAX_SAFE_INTEGER, 2),
              ),
              [4, 5],
            );
            assert.deepEqual(
              seqsOf(yield* listMessagesBefore(owner, conversation, {}, 4, 2)),
              [2, 3],
            );
            assert.deepEqual(seqsOf(yield* listMessagesBefore(owner, conversation, {}, 2, 2)), [1]);
            assert.deepEqual(
              seqsOf(
                yield* listMessagesBefore(other, conversation, {}, Number.MAX_SAFE_INTEGER, 2),
              ),
              [],
            );
            // A read on from a place answers the oldest rows at or above it, oldest first.
            assert.deepEqual(
              seqsOf(yield* listMessagesFrom(owner, conversation, {}, 2, 2)),
              [2, 3],
            );
            assert.deepEqual(seqsOf(yield* listMessagesFrom(owner, conversation, {}, 5, 2)), [5]);
            assert.deepEqual(seqsOf(yield* listMessagesFrom(other, conversation, {}, 0, 2)), []);
          }),
      );

      it.effect(
        "a message is read by its id, and not in another conversation or another account's",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const other = yield* openAccount;
            const conversation = yield* openConversation(owner);
            const elsewhere = yield* openConversation(owner);
            yield* writeLine(owner, conversation, 1);
            yield* writeLine(owner, conversation, 2);
            const read = yield* listMessagesPast(owner, conversation, {}, { seq: 0, revision: 0 });
            const second = read.read.ok ? read.read.value[1] : assert.fail("the page read");
            assert.ok(second !== undefined);

            const partsOf = (page: Effect.Success<ReturnType<typeof readMessageById>>) =>
              page.ok
                ? page.value.map((record) => record.message.parts)
                : assert.fail("the row read");

            assert.deepEqual(partsOf(yield* readMessageById(owner, conversation, {}, second.id)), [
              [{ type: "text", text: "Line 2" }],
            ]);
            assert.deepEqual(partsOf(yield* readMessageById(owner, elsewhere, {}, second.id)), []);
            assert.deepEqual(
              partsOf(yield* readMessageById(other, conversation, {}, second.id)),
              [],
            );
          }),
      );
    });

    describe("native call keys", () => {
      const WINDOW_MS = 10 * 60_000;

      /** A new account with a coding agent's conversation of its own, answering both ids. */
      const openConversation = Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Database.use((db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );

        const [row] = yield* Database.use((db) =>
          db
            .insert(conversations)
            .values({ userId, kind: CONVERSATION_KIND.AGENT })
            .returning({ id: conversations.id }),
        );

        assert.ok(row);

        return { userId, conversationId: row.id };
      });

      it.effect(
        "a read answers the keys the conversation holds for its digests, and none of another's",
        () =>
          Effect.gen(function* () {
            const own = yield* openConversation;
            const other = yield* openConversation;
            const [kept, unkept] = [`digest-${randomUUID()}`, `digest-${randomUUID()}`];
            const key = yield* nativeCallKeyOf(own.userId, own.conversationId, kept, WINDOW_MS);
            yield* nativeCallKeyOf(other.userId, other.conversationId, unkept, WINDOW_MS);

            const read = yield* readNativeCallKeys(own.userId, own.conversationId, [kept, unkept]);
            const theirs = yield* readNativeCallKeys(other.userId, other.conversationId, [kept]);

            assert.deepEqual([...read], [[kept, key]]);
            assert.deepEqual([...theirs], []);
          }),
      );
    });

    describe("the native projection's place", () => {
      const openConversation = Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        // Note that each agent's runner holds a digest of its own, which the store keeps unique.
        const digest = randomUUID();
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });
        const task = yield* startTask(userId, { name: "Teammate invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Teammate invitations",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agent = Option.getOrThrow(started).agent;
        assert.equal(yield* recordAgentRunnerToken(userId, agent.id, digest), true);

        return { userId, conversationId: agent.conversationId, agentId: agent.id, digest };
      });

      /** What the conversation's projection reads as now, saving nothing. */
      const readBack = (target: { userId: string; conversationId: string; digest: string }) =>
        withNativeProjection(target, target.digest, (held) => Effect.succeed({ result: held }));

      it.effect(
        "the saved projection reads back to the account that holds the conversation, and to no other",
        () =>
          Effect.gen(function* () {
            const target = yield* openConversation;
            const stranger = yield* openConversation;
            const before = yield* readNativeProjection(target);
            yield* withNativeProjection(target, target.digest, () =>
              Effect.succeed({
                result: undefined,
                saved: { sequence: 2, projection: { turn: { servers: ["linear"] } } },
              }),
            );

            assert.equal(Option.isNone(before), true);
            assert.deepEqual(
              yield* readNativeProjection(target),
              Option.some({ turn: { servers: ["linear"] } }),
            );
            assert.equal(
              Option.isNone(
                yield* readNativeProjection({
                  userId: stranger.userId,
                  conversationId: target.conversationId,
                }),
              ),
              true,
            );
          }),
      );

      it.effect("a conversation another account holds, or one deleted, is never applied to", () =>
        Effect.gen(function* () {
          const db = yield* Database;
          const target = yield* openConversation;
          const stranger = yield* openConversation;
          const deleted = yield* openConversation;
          yield* db.delete(conversations).where(eq(conversations.id, deleted.conversationId));
          let ran = 0;

          const apply = () =>
            Effect.sync(() => {
              ran += 1;

              return { result: undefined, saved: { sequence: 5, projection: {} } };
            });

          const crossed = yield* withNativeProjection(
            { userId: stranger.userId, conversationId: target.conversationId },
            target.digest,
            apply,
          );

          const gone = yield* withNativeProjection(deleted, deleted.digest, apply);
          const untouched = yield* readBack(target);

          const strangers = yield* readNativeSequence({
            userId: stranger.userId,
            conversationId: target.conversationId,
          });

          assert.deepEqual([Option.isNone(crossed), Option.isNone(gone), ran], [true, true, 0]);
          assert.equal(Option.isNone(strangers), true);
          assert.equal(Option.getOrThrow(untouched).sequence, null);
        }),
      );
    });

    describe("the runner line store", () => {
      const LAUNCH = { FIRST: 1, NEXT: 40 } as const;

      const LIMIT = 50;

      /** An account holding one agent. */
      const openAccount = Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });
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

        const { agent } = Option.getOrThrow(started);

        return { userId, agentId: agent.id, conversationId: agent.conversationId };
      });

      /** A developer's line to the agent written as its send writes it, with the turn it awaits, under the line id it is queued for the runner by. */
      const lineSent = (account: { userId: string; conversationId: string }, clientKey: string) =>
        Effect.gen(function* () {
          const writer = yield* storeWriter({ tools: {} });
          yield* writer.writeAwaitingLine(
            { userId: account.userId, conversationId: account.conversationId },
            { text: clientKey, clientKey, sender: { kind: MESSAGE_SENDER.APP } },
            Effect.succeed(true),
          );

          return sentLineId(clientKey);
        });

      /** The texts a launch reads past its cursor. */
      const textsPast = (userId: string, agentId: string, launch: number, after = 0) =>
        Effect.map(runnerLinesPast(userId, agentId, { launch, after, limit: LIMIT }), (lines) =>
          lines.map((line) => line.text),
        );

      it.effect("no account queues for, reads, or acknowledges another's agent", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const other = yield* openAccount;
          const lineId = yield* lineSent(owner, "theirs");
          yield* queueRunnerLine(owner.userId, {
            agentId: owner.agentId,
            launch: LAUNCH.FIRST,
            text: "theirs",
            lineId,
          });

          const foreign = yield* queueRunnerLine(other.userId, {
            agentId: owner.agentId,
            launch: LAUNCH.FIRST,
            text: "intruder",
          });

          assert.ok(Option.isNone(foreign));
          assert.deepEqual(yield* textsPast(other.userId, owner.agentId, LAUNCH.FIRST), []);
          yield* acceptRunnerLine(other.userId, owner.agentId, lineId);
          // The next launch is the session's, recorded in the agent's mode, as a sandbox's is before its runner reads.
          const sessionId = randomUUID();
          const target = { userId: owner.userId, conversationId: owner.conversationId };
          assert.equal(yield* claimRuntimeSession(target, sessionId, new Date(0)), true);
          yield* writeAgentRunnerRecord(owner.userId, sessionId, {
            agentId: owner.agentId,
            sandboxName: "agent-next",
            firstSequence: LAUNCH.NEXT,
            fingerprint: null,
            permissionMode: null,
            sandboxSessionId: "sbs_next",
            commandId: "cmd_next",
          });
          assert.deepEqual(yield* textsPast(owner.userId, owner.agentId, LAUNCH.NEXT), ["theirs"]);
        }),
      );
    });

    describe("the store writer's awaiting lines", () => {
      /** The one tool the turn calls, whose input and output the journal takes as they come. */
      const TOOLS = {
        bash: wireValidatedTool("Runs a command.", Schema.Struct({ command: Schema.String })),
      };

      const openConversation = (kind: (typeof CONVERSATION_KIND)[keyof typeof CONVERSATION_KIND]) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const userId = `user-${randomUUID()}`;
          yield* db
            .insert(user)
            .values({ id: userId, name: "Test User", email: `${userId}@app.test` });
          const conversationId = randomUUID();
          yield* db.insert(conversations).values({ id: conversationId, userId, kind });

          return { userId, conversationId };
        });

      it.effect(
        "a line a failed turn never took is handed over again to its owner's resend alone, never to another account's naming the same conversation",
        () =>
          Effect.gen(function* () {
            const target = yield* openConversation(CONVERSATION_KIND.AGENT);
            const writer = yield* storeWriter({ tools: TOOLS });
            yield* writer.writeAwaitingLine(
              target,
              { text: "Draft the plan.", clientKey: "plan", sender: { kind: MESSAGE_SENDER.APP } },
              Effect.succeed(true),
            );
            // The launch fails after the line was written, as the service writes it: the turn the line queued settled failed.
            yield* TestClock.adjust(Duration.seconds(1));
            yield* settleRunnerLostTurns(writer, target.conversationId, 1000, "the sandbox failed");
            const handed: string[] = [];

            const dispatch = (line: { readonly clientId: string }) =>
              Effect.sync(() => {
                handed.push(line.clientId);

                return true;
              });

            const other = { userId: `user-${randomUUID()}`, conversationId: target.conversationId };
            const theirs = yield* writer.resendLostLines(other, dispatch);
            const handedToOther = [...handed];
            const owners = yield* writer.resendLostLines(target, dispatch);

            assert.ok(Result.isSuccess(theirs));
            assert.deepEqual(theirs.success, { taken: [], stopped: false });
            assert.deepEqual(handedToOther, []);
            assert.ok(Result.isSuccess(owners));
            assert.equal(owners.success.taken.length, 1);
            assert.deepEqual(handed, [sentLineId("plan")]);
          }),
      );
    });
  },
);
