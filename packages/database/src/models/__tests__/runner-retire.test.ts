import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
  type TurnOpenStatus,
  type TurnStatus,
} from "@repo/wire";
import { asc, eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { attachmentBlobTombstone } from "../../schemas/attachment-blob-tombstone.js";
import { runnerLine } from "../../schemas/runner-line.js";
import { messages, turns } from "../../schemas/storage.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, openAccount, startTask } from "../../testing/index.js";
import { createAgent, readAgentRouting, recordAgentRunnerToken } from "../agent-store.js";
import { pruneRunnerLines, RUNNER_RETIRE_HOLD, retireIdleRunner } from "../runner-line-store.js";

const QUEUED_AT = new Date("2026-12-14T18:00:00Z");

const openRunnerAgent = Effect.gen(function* () {
  const userId = yield* openAccount;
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
  const bearer = `digest-${randomUUID()}`;
  expect(yield* recordAgentRunnerToken(userId, agent.id, bearer)).toBe(true);

  return { userId, agentId: agent.id, conversationId: agent.conversationId, bearer };
});

const turnsWritten = (
  agent: { readonly userId: string; readonly conversationId: string },
  statuses: readonly (TurnOpenStatus | typeof TURN_STATUS.SETTLED)[],
) =>
  Database.use((db) =>
    db.insert(turns).values(
      statuses.map((status, index) => {
        const at = new Date(QUEUED_AT.getTime() + index);

        return {
          userId: agent.userId,
          conversationId: agent.conversationId,
          origin: TURN_ORIGIN.TYPED,
          status,
          queuedAt: at,
          settledAt: status === TURN_STATUS.SETTLED ? at : null,
        };
      }),
    ),
  );

const bearerOf = (agent: { readonly userId: string; readonly agentId: string }) =>
  Effect.map(readAgentRouting(agent.userId, agent.agentId), (routing) =>
    Option.map(routing, (row) => row.runnerTokenHash),
  );

it.layer(getTestDB())("retiring an idle runner", (it) => {
  it.effect("an agent whose turns have all ended gives up its bearer and hands it back", () =>
    Effect.gen(function* () {
      const agent = yield* openRunnerAgent;
      yield* turnsWritten(agent, [TURN_STATUS.SETTLED]);

      expect(yield* retireIdleRunner(agent.userId, agent.agentId)).toEqual({
        retired: true,
        bearer: agent.bearer,
      });
      expect(yield* bearerOf(agent)).toEqual(Option.some(null));
    }),
  );

  it.effect.each([TURN_STATUS.QUEUED, TURN_STATUS.RUNNING])(
    "a %s turn behind a newer ended one keeps the runner and its bearer",
    (status) =>
      Effect.gen(function* () {
        const agent = yield* openRunnerAgent;
        yield* turnsWritten(agent, [status, TURN_STATUS.SETTLED]);

        expect(yield* retireIdleRunner(agent.userId, agent.agentId)).toEqual({
          retired: false,
          heldBy: RUNNER_RETIRE_HOLD.TURN_AT_WORK,
        });
        expect(yield* bearerOf(agent)).toEqual(Option.some(agent.bearer));
      }),
  );

  it.effect("another account neither clears an agent's bearer nor is handed it", () =>
    Effect.gen(function* () {
      const agent = yield* openRunnerAgent;
      const outsider = yield* openAccount;
      yield* turnsWritten(agent, [TURN_STATUS.SETTLED]);

      const retirement = yield* retireIdleRunner(outsider, agent.agentId);

      expect(retirement).toEqual({ retired: true, bearer: null });
      expect(yield* bearerOf(agent)).toEqual(Option.some(agent.bearer));
    }),
  );
});

it.layer(getTestDB())("pruning runner lines", (it) => {
  it.effect("a line goes an hour after its turn is done, or at a day unless its turn is open", () =>
    Effect.gen(function* () {
      const agent = yield* openRunnerAgent;
      const db = yield* Database;
      const now = new Date("2026-12-20T18:00:00Z");

      const ago = (hours: number) =>
        new Date(now.getTime() - Duration.toMillis(Duration.hours(hours)));

      const blobKey = `attachments/${randomUUID()}`;

      const lines: readonly {
        readonly text: string;
        readonly written: number;
        readonly accepted?: true;
        readonly turn?: { readonly status: TurnStatus; readonly ended?: number };
      }[] = [
        {
          text: "settled",
          written: 3,
          accepted: true,
          turn: { status: TURN_STATUS.SETTLED, ended: 2 },
        },
        {
          text: "cancelled",
          written: 3,
          accepted: true,
          turn: { status: TURN_STATUS.CANCELED, ended: 2 },
        },
        {
          text: "just settled",
          written: 3,
          accepted: true,
          turn: { status: TURN_STATUS.SETTLED, ended: 0.5 },
        },
        { text: "untaken", written: 3, turn: { status: TURN_STATUS.SETTLED, ended: 2 } },
        {
          text: "failed",
          written: 3,
          accepted: true,
          turn: { status: TURN_STATUS.FAILED, ended: 2 },
        },
        {
          text: "old failed",
          written: 25,
          accepted: true,
          turn: { status: TURN_STATUS.FAILED, ended: 24 },
        },
        { text: "old running", written: 25, accepted: true, turn: { status: TURN_STATUS.RUNNING } },
        { text: "old paused", written: 25, accepted: true, turn: { status: TURN_STATUS.PAUSED } },
        { text: "old queued", written: 25, turn: { status: TURN_STATUS.QUEUED } },
        { text: "config", written: 3 },
        { text: "old config", written: 25 },
      ];

      for (const [seq, line] of lines.entries()) {
        const lineId = randomUUID();

        if (line.turn !== undefined) {
          const [turn] = yield* db
            .insert(turns)
            .values({
              userId: agent.userId,
              conversationId: agent.conversationId,
              origin: TURN_ORIGIN.TYPED,
              status: line.turn.status,
              queuedAt: ago(line.written),
              settledAt: line.turn.ended === undefined ? null : ago(line.turn.ended),
            })
            .returning({ id: turns.id });

          yield* db.insert(messages).values({
            userId: agent.userId,
            conversationId: agent.conversationId,
            seq,
            clientId: lineId,
            role: MESSAGE_ROLE.USER,
            parts: [],
            placedAt: ago(line.written),
            ...(line.accepted === true ? { turnId: turn?.id } : { awaitsTurnId: turn?.id }),
          });
        }

        yield* db.insert(runnerLine).values({
          userId: agent.userId,
          agentId: agent.agentId,
          launch: 1,
          text: line.text,
          lineId: line.turn === undefined ? null : lineId,
          createdAt: ago(line.written),
          acceptedAt: line.accepted === true ? ago(line.written) : null,
          files:
            line.text === "settled" ? [{ path: "/a", mode: 0o644, blobKey, byteCount: 1 }] : null,
        });
      }

      expect(yield* pruneRunnerLines(now)).toBe(4);

      const kept = yield* db
        .select({ text: runnerLine.text })
        .from(runnerLine)
        .where(eq(runnerLine.agentId, agent.agentId))
        .orderBy(asc(runnerLine.seq));

      expect(kept.map((line) => line.text)).toEqual([
        "just settled",
        "untaken",
        "failed",
        "old running",
        "old paused",
        "old queued",
        "config",
      ]);
      expect(
        yield* db
          .select({ key: attachmentBlobTombstone.key })
          .from(attachmentBlobTombstone)
          .where(eq(attachmentBlobTombstone.key, blobKey)),
      ).toEqual([{ key: blobKey }]);
    }),
  );
});
