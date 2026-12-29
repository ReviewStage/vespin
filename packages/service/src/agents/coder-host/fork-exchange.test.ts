import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { asManager } from "@repo/database/models/agent-forks";
import type { Agent } from "@repo/database/models/agent-store";
import { agentTable } from "@repo/database/schemas/agent";
import { messages, turns } from "@repo/database/schemas/storage";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB, openAccount, openManagerAgent } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
  type TurnStatus,
  UNKNOWN_ACTION_STATUS,
} from "@repo/wire";
import { type StoredUIMessage, TOOL_PART_STATE, toolPartType } from "@repo/wire/ui-messages";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect } from "vitest";
import { forkExchangesOf, forkExchangesSince, threadsAnswering } from "./fork-exchange.js";
import { FORK_KEY, type ForkKey } from "./fork-key.js";
import { handedAfterCompaction, type TurnHanded } from "./turn-context.js";
import { coderTurnMessage } from "./turn-message.js";

const THREAD = FORK_KEY.thread({ id: "first", threadRoot: null });

const openFork = (manager: Agent, forkKey: ForkKey) =>
  Effect.gen(function* () {
    const fork = yield* openManagerAgent(manager.userId, manager.organizationId);
    yield* Database.use((db) =>
      db.update(agentTable).set({ forkOf: manager.id, forkKey }).where(eq(agentTable.id, fork.id)),
    );

    return { ...fork, forkOf: manager.id, forkKey };
  });

const archive = (fork: Agent) =>
  Database.use((db) =>
    db.update(agentTable).set({ archivedAt: new Date() }).where(eq(agentTable.id, fork.id)),
  );

const exchanged = (
  fork: Agent,
  status: TurnStatus,
  settledAt: number,
  words: string,
  answer: StoredUIMessage["parts"],
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const turnId = randomUUID();
    const at = new Date(settledAt);
    const of = { userId: fork.userId, conversationId: fork.conversationId };
    yield* db.insert(turns).values({
      ...of,
      id: turnId,
      origin: TURN_ORIGIN.TYPED,
      status,
      queuedAt: at,
      settledAt: at,
    });
    yield* db.insert(messages).values([
      {
        ...of,
        turnId,
        seq: settledAt * 2,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: words }],
        metadata: { channel: MESSAGE_CHANNEL.TYPED },
        sender: MESSAGE_SENDER.SLACK,
        senderName: "Priya",
        placedAt: at,
        finishedAt: at,
      },
      {
        ...of,
        turnId,
        seq: settledAt * 2 + 1,
        clientId: turnId,
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [...answer],
        metadata: { author: MESSAGE_AUTHOR.MODEL },
        placedAt: at,
        finishedAt: at,
      },
    ]);

    return turnId;
  });

it.layer(getTestDB())("the exchanges a Manager's forks finished", (it) => {
  it.effect("each says the message, the whole reply, and every call, oldest settled first", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const inThread = yield* openFork(manager, THREAD);
      const onTask = yield* openFork(manager, FORK_KEY.task("task-1"));
      const reply = `The deploy is green. ${"x".repeat(50_000)}`;

      const cutOff = yield* exchanged(onTask, TURN_STATUS.CANCELED, 20, "Merge it", [
        {
          type: toolPartType(AGENT_TOOL.MESSAGE_AGENT),
          toolCallId: "one",
          state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
          input: { agentId: "a", text: "Merge" },
          output: { status: UNKNOWN_ACTION_STATUS, reason: "It may have run." },
        },
      ]);

      const finished = yield* exchanged(inThread, TURN_STATUS.SETTLED, 10, "Is it live?", [
        { type: "reasoning", text: "Private thoughts", state: "done" },
        { type: "text", text: "Checking.", state: "done" },
        {
          type: toolPartType(AGENT_TOOL.BASH),
          toolCallId: "one",
          state: TOOL_PART_STATE.OUTPUT_ERROR,
          input: { command: "deploy status" },
          errorText: "no such command",
        },
        {
          type: toolPartType(AGENT_TOOL.SEND_TO_USER),
          toolCallId: "two",
          state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
          input: { text: reply },
          output: { message_id: "sent-output" },
        },
      ]);

      yield* exchanged(onTask, TURN_STATUS.RUNNING, 30, "Still going", []);
      yield* archive(inThread);

      const [first, second, ...rest] = yield* forkExchangesOf(manager, []);
      expect(rest).toEqual([]);
      expect(first?.turnId).toBe(finished);
      expect(first?.text).toBe(
        [
          '<other_thread about="thread:first">',
          "You finished this in another thread. It is handled: do not answer it again.",
          "Priya: Is it live?",
          "You: Checking.",
          '[bash] {"command":"deploy status"} (failed: no such command)',
          `[chat_send] ${JSON.stringify({ text: reply })}`,
          "</other_thread>",
        ].join("\n\n"),
      );
      expect(second?.turnId).toBe(cutOff);
      expect(second?.text).toContain("You were cut off in another thread");
      expect(second?.text).toContain('{"text":"Merge","agentId":"a"} (unknown: It may have run.)');

      expect((yield* forkExchangesOf(manager, [finished])).map((each) => each.turnId)).toEqual([
        cutOff,
      ]);
    }),
  );

  it.effect(
    "a live fork is told what other threads finished, once, and what they are answering",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManagerAgent(yield* openAccount);
        const sibling = yield* openManagerAgent(manager.userId, manager.organizationId);
        const fork = yield* openFork(manager, THREAD);
        const other = yield* openFork(manager, FORK_KEY.task("task-1"));
        const elsewhere = yield* openFork(sibling, THREAD);

        const told = (agent: Agent, handed: TurnHanded, now: number, fresh = false) =>
          coderTurnMessage(
            {
              caller: agent.userId,
              target: { userId: agent.userId, conversationId: agent.conversationId },
              runtimeSessionId: undefined,
              timeZone: undefined,
            },
            agent,
            { turnId: randomUUID(), words: "Go on.", fresh },
            handed,
            now,
          );

        const said = (agent: Agent, settledAt: number, words: string) =>
          exchanged(agent, TURN_STATUS.SETTLED, settledAt, words, []);

        const live = asManager(fork);
        yield* said(other, 10, "Before it launched");
        const opening = yield* told(live, {}, 20, true);
        expect(opening.text).not.toContain("<other_thread");

        const stopped = yield* said(other, 30, "Merge it");
        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ cancelRequestedAt: new Date(36) })
            .where(eq(turns.id, stopped)),
        );
        yield* said(other, 33, "Then deploy it");
        yield* said(fork, 31, "Its own words");
        yield* said(elsewhere, 32, "Another Manager's");
        const next = yield* told(live, handedAfterCompaction(opening.handed), 40);
        expect(next.text?.match(/<other_thread/g)).toHaveLength(2);
        expect(next.text).toContain("Merge it");
        expect(next.text).toContain("Then deploy it");

        expect((yield* told(live, next.handed, 50)).text).not.toContain("<other_thread");

        const running = yield* exchanged(other, TURN_STATUS.RUNNING, 60, "Ship it", []);
        yield* Database.use((db) =>
          db.insert(messages).values({
            userId: other.userId,
            conversationId: other.conversationId,
            turnId: running,
            seq: 122,
            clientId: randomUUID(),
            role: MESSAGE_ROLE.USER,
            parts: [{ type: "text", text: "Also this" }],
            metadata: { channel: MESSAGE_CHANNEL.TYPED },
            placedAt: new Date(61),
            finishedAt: new Date(61),
          }),
        );
        const stopping = yield* openFork(manager, FORK_KEY.task("task-2"));
        const canceled = yield* exchanged(stopping, TURN_STATUS.RUNNING, 60, "Stopped", []);
        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ cancelRequestedAt: new Date(61) })
            .where(eq(turns.id, canceled)),
        );
        yield* exchanged(fork, TURN_STATUS.RUNNING, 60, "This one", []);
        yield* exchanged(elsewhere, TURN_STATUS.RUNNING, 60, "Another Manager's", []);

        for (const fresh of [true, false]) {
          const beside = yield* told(live, next.handed, 70, fresh);
          expect(beside.text?.match(/^- .+$/gm)).toEqual(['- task:task-1: "Ship it"']);
        }

        expect((yield* told(manager, opening.handed, 50)).text).not.toContain("<other_thread");
      }),
  );

  it.effect("no other Manager and no other account reads them", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const sibling = yield* openManagerAgent(manager.userId, manager.organizationId);
      const stranger = yield* openAccount;
      const fork = yield* openFork(manager, THREAD);
      yield* exchanged(fork, TURN_STATUS.SETTLED, 10, "Private", []);

      expect(yield* forkExchangesOf(sibling, [])).toEqual([]);
      expect(yield* forkExchangesOf({ id: manager.id, userId: stranger }, [])).toEqual([]);

      const heard = { conversationId: manager.conversationId, until: new Date(0) };

      const sinceFor = (userId: string) =>
        Effect.map(forkExchangesSince({ id: manager.id, userId }, heard), (read) => read.exchanges);

      expect(yield* sinceFor(stranger)).toEqual([]);
      expect(yield* sinceFor(manager.userId)).toHaveLength(1);

      yield* exchanged(fork, TURN_STATUS.RUNNING, 20, "Private", []);

      const answeringFor = (userId: string) =>
        threadsAnswering({ id: manager.id, userId }, manager.conversationId);

      expect(yield* answeringFor(stranger)).toBeUndefined();
      expect(yield* answeringFor(manager.userId)).toContain("Private");
      expect(yield* forkExchangesOf(manager, [])).toHaveLength(1);
    }),
  );

  it.effect("one live fork stands under a key, and a retired one makes room", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const fork = yield* openFork(manager, THREAD);

      expect((yield* Effect.exit(openFork(manager, THREAD)))._tag).toBe("Failure");
      yield* archive(fork);
      yield* openFork(manager, THREAD);
    }),
  );
});
