import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "@effect/vitest";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import {
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  TURN_FAILURE,
  TURN_TRIGGER,
} from "@repo/features/turn-run";
import { wireValidatedTool } from "@repo/features/turn-run/tool-set";
import { sessionKey } from "@repo/runtime/vocabulary";
import {
  CARRY_ON_REASON,
  GITHUB_LINE_EVENT,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { USAGE_LIMIT_AGENT, USAGE_LIMIT_PART } from "@repo/wire/ui-messages";
import { and, asc, eq } from "drizzle-orm";
import { Duration, Effect, Exit, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentRead } from "../../schemas/agent-read.js";
import { user } from "../../schemas/auth.js";
import { claudeSessionEntries } from "../../schemas/claude-session-entry.js";
import { conversations, messages, turns } from "../../schemas/storage.js";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  type ConversationKind,
  MESSAGE_SENDER,
} from "../../storage-vocabulary.js";
import { getTestDB, openAccount, startTask } from "../../testing/index.js";
import { openRunningTurn } from "../../testing/turns.js";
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
import { readAgentRunnerRecord, writeAgentRunnerRecord } from "../agent-runner-record.js";
import { createAgent, recordAgentRunnerToken } from "../agent-store.js";
import { ATTACHMENT_BODY } from "../attachment-body.js";
import {
  appendSessionEntries,
  copySessionEntries,
  deleteSessionEntries,
  listSessionEntrySessions,
  listSessionEntrySubkeys,
  loadSessionEntries,
  loadSessionEntryPage,
  markSessionBroken,
  readSessionEntryOfUuid,
  type SessionEntry,
  type SessionEntryPage,
  sessionBroken,
} from "../claude-session-entries.js";
import {
  keepConversationPicture,
  type PictureToKeep,
  readConversationPicture,
  readConversationPictureHashes,
} from "../conversation-pictures.js";
import { REWIND_REFUSAL, rewindConversation } from "../conversation-rewind.js";
import {
  listGitHubPullRequestWakes,
  listMessagesBefore,
  listMessagesFrom,
  listMessagesPast,
  messageCursorNow,
  messageStandingNow,
  openTurnIdsOf,
  readMessageById,
  turnPeopleOf,
  turnSendersOf,
  turnSlackWritersOf,
} from "../message-reads.js";
import { nativeCallKeyOf } from "../native-call-keys.js";
import {
  readNativeProjection,
  readNativeSequence,
  withNativeProjection,
} from "../native-projection-store.js";
import { claimRuntimeSession } from "../recorded-session.js";
import {
  acceptRunnerLine,
  queueRunnerLine,
  runnerLaunchOfferedAt,
  runnerLinesPast,
} from "../runner-line-store.js";
import { type ConversationTarget, readSentLine, storeWriter, unsentTurnLines } from "../writer.js";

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

            yield* written(agent, 1, LINE.TYPED);
            yield* written(agent, 2, LINE.CARRY_ON);
            assert.equal(yield* carryOnsUnanswered(target), 1);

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

      const written = (entries: readonly SessionEntry[]) =>
        entries.map((entry) => ({ entry, blobKeys: [], blobBytes: 0 }));

      const loaded = (userId: string, conversationId: string, key: typeof MAIN | typeof SUBAGENT) =>
        loadSessionEntries(userId, conversationId, key).pipe(
          Effect.map(Option.getOrElse(() => [])),
          Effect.map((stored) => stored.map((row) => row.entry)),
        );

      const paged = (userId: string, conversationId: string, key: typeof MAIN | typeof SUBAGENT) =>
        Effect.gen(function* () {
          const pages: Array<ReadonlyArray<unknown>> = [];
          let after: number | null = null;

          do {
            const page: SessionEntryPage = yield* loadSessionEntryPage(
              userId,
              conversationId,
              key,
              after,
            );

            pages.push(page.entries.map((row) => row.entry));
            after = page.next;
          } while (after !== null);

          return pages;
        });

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

      it.effect("an account reads who wrote on its own turn, and never on another's", () =>
        Effect.gen(function* () {
          const owner = yield* openAgent;
          const other = yield* openAgent;
          const turnId = randomUUID();

          yield* (yield* Database).insert(messages).values({
            userId: owner.userId,
            conversationId: owner.conversationId,
            seq: 1,
            clientId: randomUUID(),
            role: MESSAGE_ROLE.USER,
            parts: [],
            placedAt: new Date(0),
            sender: MESSAGE_SENDER.SLACK,
            senderName: "Hunter",
            awaitsTurnId: turnId,
          });

          assert.deepEqual(
            [...(yield* turnSendersOf(other.userId, owner.conversationId, turnId))],
            [],
          );
          assert.deepEqual(
            [...(yield* turnSendersOf(owner.userId, owner.conversationId, turnId))],
            [MESSAGE_SENDER.SLACK],
          );
          assert.deepEqual(
            [
              ...(yield* turnPeopleOf(
                { userId: other.userId, conversationId: owner.conversationId },
                turnId,
              )),
            ],
            [],
          );
          assert.deepEqual(
            yield* turnSlackWritersOf(
              { userId: other.userId, conversationId: owner.conversationId },
              turnId,
            ),
            [],
          );
          assert.deepEqual(yield* turnSlackWritersOf(owner, turnId), [{ linked: false }]);
          const open = yield* openRunningTurn(owner, []);
          assert.deepEqual(
            yield* openTurnIdsOf({ userId: other.userId, conversationId: owner.conversationId }),
            [],
          );
          assert.deepEqual(yield* openTurnIdsOf(owner), [open]);
          assert.deepEqual([...(yield* turnPeopleOf(owner, turnId))], [null]);
        }),
      );

      it.effect(
        "an account reads a line its own agent's turn took, and never a queued line or another's",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAgent;
            const other = yield* openAgent;
            const db = yield* Database;
            const clientId = randomUUID();
            const turnId = randomUUID();

            const [line] = yield* db
              .insert(messages)
              .values({
                userId: owner.userId,
                conversationId: owner.conversationId,
                seq: 1,
                clientId,
                role: MESSAGE_ROLE.USER,
                parts: [{ type: "text", text: "Ship it" }],
                placedAt: new Date(0),
              })
              .returning({ id: messages.id });

            const id = line?.id ?? "";
            const read = (target: ConversationTarget) => readSentLine(target, id);

            expect(yield* read(owner)).toStrictEqual(Option.none());

            yield* db.insert(turns).values({
              id: turnId,
              userId: owner.userId,
              conversationId: owner.conversationId,
              origin: TURN_ORIGIN.TYPED,
              status: TURN_STATUS.SETTLED,
            });
            yield* db.update(messages).set({ turnId }).where(eq(messages.id, id));

            expect(
              yield* read({ userId: other.userId, conversationId: owner.conversationId }),
            ).toStrictEqual(Option.none());
            expect(Option.map(yield* read(owner), (sent) => sent.clientId)).toStrictEqual(
              Option.some(clientId),
            );
          }),
      );

      it.effect("an account reads and writes its own agent's transcript, and never another's", () =>
        Effect.gen(function* () {
          const owner = yield* openAgent;
          const other = yield* openAgent;
          yield* appendSessionEntries(
            owner.userId,
            owner.conversationId,
            MAIN,
            written([entry("a")]),
          );

          yield* appendSessionEntries(
            other.userId,
            owner.conversationId,
            MAIN,
            written([entry("x")]),
          );
          yield* deleteSessionEntries(other.userId, owner.conversationId, MAIN);
          assert.deepEqual(yield* loaded(other.userId, owner.conversationId, MAIN), []);
          assert.deepEqual(
            yield* listSessionEntrySessions(other.userId, owner.conversationId, PROJECT),
            [],
          );
          assert.deepEqual(yield* loaded(owner.userId, owner.conversationId, MAIN), [entry("a")]);
          expect(
            yield* readSessionEntryOfUuid(other.userId, owner.conversationId, "a"),
          ).toStrictEqual(Option.none());
          expect(
            Option.map(
              yield* readSessionEntryOfUuid(owner.userId, owner.conversationId, "a"),
              (stored) => stored.entry,
            ),
          ).toStrictEqual(Option.some(entry("a")));

          yield* markSessionBroken(other.userId, owner.conversationId, MAIN.sessionId);
          assert.equal(
            yield* sessionBroken(
              yield* memberDb(owner.userId),
              owner.conversationId,
              MAIN.sessionId,
            ),
            false,
          );
          yield* markSessionBroken(owner.userId, owner.conversationId, MAIN.sessionId);
          assert.equal(
            yield* sessionBroken(
              yield* memberDb(owner.userId),
              owner.conversationId,
              MAIN.sessionId,
            ),
            true,
          );
          assert.equal(
            yield* sessionBroken(
              yield* memberDb(other.userId),
              owner.conversationId,
              MAIN.sessionId,
            ),
            false,
          );
        }),
      );

      it.effect(
        "a session larger than one page loads whole and in order across its pages, and another account pages none of it",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAgent;
            const other = yield* openAgent;

            const large = ["a", "b", "c"].map((uuid) => ({
              ...entry(uuid),
              toolOutput: uuid.repeat(3 * 1024 * 1024),
            }));

            yield* appendSessionEntries(owner.userId, owner.conversationId, MAIN, written(large));

            const pages = yield* paged(owner.userId, owner.conversationId, MAIN);
            assert.ok(pages.length > 1);
            assert.ok(pages.every((page) => page.length > 0));
            assert.deepEqual(pages.flat(), large);
            assert.deepEqual(yield* paged(other.userId, owner.conversationId, MAIN), [[]]);
          }),
      );

      it.effect(
        "a cloud session written under either /workspace/repository or /data/workspace/repository loads, pages, lists, and deletes from both paths",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAgent;
            const other = yield* openAgent;
            const instaboxProject = "-data-workspace-repository";
            const instaboxMain = { projectKey: instaboxProject, sessionId: SESSION };
            const legacySession = randomUUID();

            yield* appendSessionEntries(
              owner.userId,
              owner.conversationId,
              MAIN,
              written([entry("vercel-1")]),
            );
            yield* appendSessionEntries(
              owner.userId,
              owner.conversationId,
              SUBAGENT,
              written([entry("sub-1")]),
            );

            expect(yield* loaded(owner.userId, owner.conversationId, instaboxMain)).toEqual([
              entry("vercel-1"),
            ]);
            expect((yield* paged(owner.userId, owner.conversationId, instaboxMain)).flat()).toEqual(
              [entry("vercel-1")],
            );
            expect(
              (yield* listSessionEntrySessions(
                owner.userId,
                owner.conversationId,
                instaboxProject,
              )).map((row) => row.sessionId),
            ).toEqual([SESSION]);
            expect(
              yield* listSessionEntrySubkeys(owner.userId, owner.conversationId, instaboxMain),
            ).toEqual(["subagents/agent-1"]);

            yield* (yield* Database).insert(claudeSessionEntries).values({
              conversationId: owner.conversationId,
              projectKey: instaboxProject,
              sessionId: legacySession,
              subpath: null,
              entry: entry("legacy-instabox-1"),
              opens: true,
            });
            yield* appendSessionEntries(
              owner.userId,
              owner.conversationId,
              { projectKey: instaboxProject, sessionId: legacySession },
              written([entry("instabox-2")]),
            );

            expect(
              yield* loaded(owner.userId, owner.conversationId, {
                projectKey: instaboxProject,
                sessionId: legacySession,
              }),
            ).toEqual([entry("legacy-instabox-1"), entry("instabox-2")]);
            expect(
              (yield* paged(owner.userId, owner.conversationId, {
                projectKey: PROJECT,
                sessionId: legacySession,
              })).flat(),
            ).toEqual([entry("legacy-instabox-1"), entry("instabox-2")]);
            expect(yield* loaded(other.userId, owner.conversationId, instaboxMain)).toEqual([]);

            yield* deleteSessionEntries(owner.userId, owner.conversationId, {
              projectKey: PROJECT,
              sessionId: legacySession,
            });
            expect(
              yield* loaded(owner.userId, owner.conversationId, {
                projectKey: instaboxProject,
                sessionId: legacySession,
              }),
            ).toEqual([]);
          }),
      );

      it.effect(
        "a long cloud session written under both paths pages in order, within a launch's wait",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAgent;
            const legacySession = randomUUID();
            const uuids = Array.from({ length: 8000 }, (_, at) => `long-${at}`);

            yield* (yield* Database).insert(claudeSessionEntries).values(
              uuids.map((uuid, at) => ({
                conversationId: owner.conversationId,
                projectKey: at % 2 === 0 ? "-data-workspace-repository" : PROJECT,
                sessionId: legacySession,
                subpath: null,
                entry: entry(uuid),
                opens: at === 0,
              })),
            );

            expect(
              (yield* paged(owner.userId, owner.conversationId, {
                projectKey: PROJECT,
                sessionId: legacySession,
              })).flat(),
            ).toEqual(uuids.map(entry));
          }),
        4_000,
      );

      it.effect(
        "a batch retried after its compaction step failed, or after its answer was lost, stores each entry once",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAgent;
            const client = yield* SqlClient.SqlClient;

            const compaction = {
              type: "system",
              subtype: "compact_boundary",
              uuid: "boundary",
              compactMetadata: { preservedMessages: { uuids: ["b"] } },
            };

            const batch = [entry("a"), entry("b"), compaction];

            const append = (key: typeof MAIN | typeof SUBAGENT) =>
              appendSessionEntries(owner.userId, owner.conversationId, key, written(batch));

            yield* client`create function refuse_resume() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`;
            yield* client`create trigger refuse_resume before update on claude_session_entries for each row execute function refuse_resume()`;
            const failed = yield* Effect.exit(append(MAIN));
            yield* client`drop trigger refuse_resume on claude_session_entries`;
            yield* client`drop function refuse_resume()`;

            expect(Exit.isFailure(failed)).toBe(true);
            expect(yield* loaded(owner.userId, owner.conversationId, MAIN)).toEqual([]);

            for (const key of [MAIN, MAIN, SUBAGENT, SUBAGENT]) yield* append(key);

            expect(yield* loaded(owner.userId, owner.conversationId, MAIN)).toEqual(batch);
            expect(yield* loaded(owner.userId, owner.conversationId, SUBAGENT)).toEqual(batch);
            expect(
              (yield* loadSessionEntryPage(owner.userId, owner.conversationId, MAIN, null, {
                fromLatestCompaction: true,
              })).entries.map((row) => row.entry),
            ).toEqual([entry("b"), compaction]);
          }),
      );

      it.effect("a copy that joins two projects' transcripts stores an entry they share once", () =>
        Effect.gen(function* () {
          const source = yield* openAgent;
          const copy = yield* openAgent;
          const batch = [entry("a"), entry("b")];

          for (const projectKey of [MAIN.projectKey, "-another-project"]) {
            yield* appendSessionEntries(
              source.userId,
              source.conversationId,
              { ...MAIN, projectKey },
              written(batch),
            );
          }

          yield* copySessionEntries(source, copy.conversationId, {
            projectKey: MAIN.projectKey,
            keptProjects: [],
          });

          expect(yield* loaded(copy.userId, copy.conversationId, MAIN)).toEqual(batch);
        }),
      );
    });

    describe("a conversation's pictures", () => {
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
            assert.deepEqual(
              yield* readConversationPictureHashes(other.conversationId, [first.value.id]),
              new Set(),
              "a picture's hash is not read through another account's conversation",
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

      const rowAt = (
        target: Target,
        seq: number,
        role: typeof MESSAGE_ROLE.USER | typeof MESSAGE_ROLE.ASSISTANT,
        turnId: string | null,
        at: number,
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
          });

          return id;
        });

      const threeLines = (target: Target) =>
        Effect.gen(function* () {
          const first = yield* turnAt(target, 1_000);
          yield* rowAt(target, 1, MESSAGE_ROLE.USER, first, 1_000);
          yield* rowAt(target, 2, MESSAGE_ROLE.ASSISTANT, first, 1_001);
          const second = yield* turnAt(target, 2_000);
          const secondLine = yield* rowAt(target, 3, MESSAGE_ROLE.USER, second, 2_000);
          yield* rowAt(target, 4, MESSAGE_ROLE.ASSISTANT, second, 2_001);
          yield* rowAt(target, 5, MESSAGE_ROLE.USER, null, 3_000);

          return secondLine;
        });

      const seqsOf = (target: Target) =>
        Effect.map(
          Database.use((db) =>
            db
              .select({ seq: messages.seq })
              .from(messages)
              .where(eq(messages.conversationId, target.conversationId))
              .orderBy(asc(messages.seq)),
          ),
          (rows) => rows.map((row) => row.seq),
        );

      it.effect("never cuts another account's conversation", () =>
        Effect.gen(function* () {
          const target = yield* openConversation;
          const stranger = yield* openConversation;
          const secondLine = yield* threeLines(target);

          const refused = yield* rewindConversation(
            { userId: stranger.userId, conversationId: target.conversationId },
            secondLine,
          );

          assert.deepEqual(refused, Result.fail(REWIND_REFUSAL.NOT_FOUND));
          assert.deepEqual(yield* seqsOf(target), [1, 2, 3, 4, 5]);
        }),
      );
    });

    describe("a conversation's reader", () => {
      const openConversation = (userId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          yield* db.insert(conversations).values({ id, userId, kind: CONVERSATION_KIND.OBSERVED });

          return id;
        });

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
            assert.deepEqual(yield* messageStandingNow(owner, conversation), {
              cursor: { seq: 3, revision: 0 },
              rewound: Option.none(),
            });
            assert.deepEqual(yield* messageStandingNow(other, conversation), {
              cursor: { seq: 0, revision: 0 },
              rewound: Option.none(),
            });
          }),
      );

      it.effect(
        "a reader catching up on more changed rows than a page holds is sent every one of them across the pages it asks again for, rows changed together never split between two",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const conversation = yield* openConversation(owner);

            for (const seq of [1, 2, 3, 4, 5]) yield* writeLine(owner, conversation, seq);
            const held = yield* messageCursorNow(owner, conversation);

            for (const [seq, revision] of [
              [1, 1],
              [2, 2],
              [3, 2],
              [4, 3],
            ] as const) {
              yield* Database.use((db) =>
                db
                  .update(messages)
                  .set({ revision })
                  .where(and(eq(messages.conversationId, conversation), eq(messages.seq, seq))),
              );
            }

            yield* Database.use((db) =>
              db
                .update(conversations)
                .set({ journalRevision: 3 })
                .where(eq(conversations.id, conversation)),
            );

            const sent: number[] = [];
            let cursor = held;

            for (let read = 0; read < 4; read++) {
              const page = yield* listMessagesPast(owner, conversation, {}, cursor, 2);
              const rows = page.read.ok ? page.read.value : assert.fail("the page read");
              sent.push(...rows.map((record) => record.seq));
              cursor = page.cursor;

              if (rows.length < 2) break;
            }

            assert.deepEqual(sent.toSorted(), [1, 2, 3, 4]);
            assert.deepEqual(cursor, { seq: 5, revision: 3 });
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

      it.effect("a digest keys its own conversation's call, never another's", () =>
        Effect.gen(function* () {
          const own = yield* openConversation;
          const other = yield* openConversation;
          const digest = `digest-${randomUUID()}`;
          const key = yield* nativeCallKeyOf(own.userId, own.conversationId, digest, WINDOW_MS);
          const again = yield* nativeCallKeyOf(own.userId, own.conversationId, digest, WINDOW_MS);

          const theirs = yield* nativeCallKeyOf(
            other.userId,
            other.conversationId,
            digest,
            WINDOW_MS,
          );

          assert.notEqual(theirs, key);
          assert.equal(again, key);
        }),
      );
    });

    describe("the native projection's place", () => {
      const openConversation = Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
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

      const runnerRecord = (agentId: string, sandboxSessionId: string | null) => ({
        agentId,
        sandboxName: "agent-next",
        firstSequence: LAUNCH.NEXT,
        fingerprint: null,
        permissionMode: null,
        sandboxSessionId,
        commandId: "cmd_next",
      });

      const textsPast = (userId: string, agentId: string, launch: number, after = 0) =>
        Effect.map(runnerLinesPast(userId, agentId, { launch, after, limit: LIMIT }), (lines) =>
          lines.map((line) => line.text),
        );

      it.effect("no account queues for, reads, or acknowledges another's agent", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const other = yield* openAccount;
          const lineId = yield* lineSent(owner, "theirs");

          const unsentTo = (userId: string) =>
            Effect.map(
              unsentTurnLines({ userId, conversationId: owner.conversationId }, owner.agentId),
              (lines) => lines.map((line) => line.clientId),
            );

          assert.deepEqual(yield* unsentTo(other.userId), []);
          assert.deepEqual(yield* unsentTo(owner.userId), [lineId]);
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

          assert.deepEqual(yield* unsentTo(owner.userId), []);
          assert.ok(Option.isNone(foreign));
          assert.deepEqual(yield* textsPast(other.userId, owner.agentId, LAUNCH.FIRST), []);
          yield* acceptRunnerLine(other.userId, owner.agentId, lineId);
          const sessionId = randomUUID();
          const target = { userId: owner.userId, conversationId: owner.conversationId };
          assert.equal(yield* claimRuntimeSession(target, sessionId, new Date(0)), true);
          const running = runnerRecord(owner.agentId, "sbs_next");
          const launched = runnerRecord(owner.agentId, null);
          yield* writeAgentRunnerRecord(owner.userId, sessionId, running);
          yield* writeAgentRunnerRecord(other.userId, sessionId, launched);
          assert.deepEqual(yield* textsPast(owner.userId, owner.agentId, LAUNCH.NEXT), ["theirs"]);
          assert.deepEqual(yield* textsPast(other.userId, owner.agentId, LAUNCH.NEXT), []);
          assert.deepEqual(
            yield* readAgentRunnerRecord(owner.userId, sessionId),
            Option.some(running),
          );

          yield* writeAgentRunnerRecord(owner.userId, sessionId, launched);
          yield* writeAgentRunnerRecord(other.userId, sessionId, running);
          assert.deepEqual(yield* textsPast(owner.userId, owner.agentId, LAUNCH.NEXT), []);
          assert.deepEqual(yield* textsPast(other.userId, owner.agentId, LAUNCH.NEXT), []);

          yield* queueRunnerLine(owner.userId, {
            agentId: owner.agentId,
            launch: LAUNCH.NEXT,
            text: "config",
          });

          const offeredTo = (userId: string) =>
            Effect.flatMap(memberDb(userId), (db) =>
              runnerLaunchOfferedAt(db, owner.agentId, LAUNCH.NEXT),
            );

          assert.ok(Option.isSome(yield* offeredTo(owner.userId)));
          assert.ok(Option.isNone(yield* offeredTo(other.userId)));
        }),
      );

      it.effect(
        "a launch an earlier session never finished keeps no line from the runner of the session after it",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const target = { userId: owner.userId, conversationId: owner.conversationId };
            const lineId = yield* lineSent(owner, "after the switch");
            yield* queueRunnerLine(owner.userId, {
              agentId: owner.agentId,
              launch: LAUNCH.NEXT,
              text: "after the switch",
              lineId,
            });

            const [earlier, later] = [`session-1-${randomUUID()}`, `session-2-${randomUUID()}`];
            assert.equal(yield* claimRuntimeSession(target, earlier, new Date(0)), true);
            yield* writeAgentRunnerRecord(owner.userId, earlier, runnerRecord(owner.agentId, null));
            assert.deepEqual(yield* textsPast(owner.userId, owner.agentId, LAUNCH.NEXT), []);

            assert.equal(yield* claimRuntimeSession(target, later, new Date(0)), true);
            yield* writeAgentRunnerRecord(
              owner.userId,
              later,
              runnerRecord(owner.agentId, "sbs_next"),
            );
            assert.deepEqual(yield* textsPast(owner.userId, owner.agentId, LAUNCH.NEXT), [
              "after the switch",
            ]);
          }),
      );
    });

    describe("the store writer's awaiting lines", () => {
      const TOOLS = {
        bash: wireValidatedTool("Runs a command.", Schema.Struct({ command: Schema.String })),
      };

      const openConversation = (kind: ConversationKind) =>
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
            yield* TestClock.adjust(Duration.seconds(1));
            yield* settleRunnerLostTurns(
              writer,
              target.conversationId,
              1000,
              TURN_FAILURE.SANDBOX,
              "the sandbox failed",
            );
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

      it.effect(
        "a turn takes each line by its own id, identical words included, and never another member's",
        () =>
          Effect.gen(function* () {
            const target = yield* openConversation(CONVERSATION_KIND.AGENT);
            const other = yield* openConversation(CONVERSATION_KIND.AGENT);
            const writer = yield* storeWriter({ tools: TOOLS });
            const keys = ["first", "second", "third"];

            for (const written of [target, other]) {
              for (const clientKey of keys) {
                yield* writer.writeAwaitingLine(
                  written,
                  { text: "Carry on.", clientKey, sender: { kind: MESSAGE_SENDER.APP } },
                  Effect.succeed(true),
                );
              }
            }

            const db = yield* Database;

            const [queued] = yield* db
              .select({ id: turns.id })
              .from(turns)
              .where(eq(turns.conversationId, target.conversationId));

            assert.ok(queued !== undefined);
            const turn = { conversationId: sessionKey(target.conversationId), turnId: queued.id };
            const at = 1_000;

            yield* writer.consume(target, {
              ...turn,
              kind: RUN_EVENT.TURN_STARTED,
              sequence: 1,
              origin: RUN_TURN_ORIGIN.TYPED,
              trigger: TURN_TRIGGER.ASK,
              at,
            });

            for (const clientKey of [...keys].reverse()) {
              yield* writer.takeAwaitingLine(target, {
                clientId: sentLineId(clientKey),
                turnId: queued.id,
              });
            }

            yield* writer.consume(target, {
              ...turn,
              kind: RUN_EVENT.TURN_ENDED,
              sequence: 2,
              status: RUN_STATUS.SUCCEEDED,
              responseIds: [],
              at,
            });

            const standing = yield* db
              .select({ id: turns.id, status: turns.status })
              .from(turns)
              .where(eq(turns.conversationId, target.conversationId));

            assert.deepEqual(standing, [{ id: queued.id, status: TURN_STATUS.SETTLED }]);

            const takenBy = (conversationId: string) =>
              Effect.map(
                db
                  .select({ turnId: messages.turnId })
                  .from(messages)
                  .where(eq(messages.conversationId, conversationId)),
                (rows) => rows.map((row) => row.turnId),
              );

            assert.deepEqual(yield* takenBy(target.conversationId), [
              queued.id,
              queued.id,
              queued.id,
            ]);
            assert.deepEqual(yield* takenBy(other.conversationId), [null, null, null]);
          }),
      );

      it.effect(
        "listGitHubPullRequestWakes returns PR review and comment wakes only for the owning account",
        () =>
          Effect.gen(function* () {
            const target = yield* openConversation(CONVERSATION_KIND.AGENT);
            const other = yield* openConversation(CONVERSATION_KIND.AGENT);
            const writer = yield* storeWriter({ tools: TOOLS });

            yield* writer.writeAwaitingLine(
              target,
              {
                text: "Bot review",
                clientKey: "delivery-1",
                sender: { kind: MESSAGE_SENDER.GITHUB, login: "coderabbitai[bot]" },
                metadata: {
                  channel: MESSAGE_CHANNEL.GITHUB,
                  event: GITHUB_LINE_EVENT.REVIEW,
                  repository: "Acme/Relay",
                  number: 41,
                  url: "https://github.com/Acme/Relay/pull/41#pullrequestreview-1",
                  by: "coderabbitai[bot]",
                  outside_words: false,
                },
              },
              Effect.succeed(true),
            );

            const owned = yield* listGitHubPullRequestWakes(
              target.userId,
              target.conversationId,
              "acme/relay",
              41,
            );

            const foreign = yield* listGitHubPullRequestWakes(
              other.userId,
              target.conversationId,
              "acme/relay",
              41,
            );

            expect(owned).toHaveLength(1);
            expect(owned[0]?.by).toBe("coderabbitai[bot]");
            expect(owned[0]?.event).toBe(GITHUB_LINE_EVENT.REVIEW);
            expect(foreign).toEqual([]);
          }),
      );
    });
  },
);
