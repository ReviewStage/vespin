import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { latestTurnsOfReached, readAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { storeWriter } from "@repo/database/models/writer";
import { turns } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { agentAtWork } from "@repo/features/agent-status";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { HttpClient } from "effect/http";
import {
  RUN_EVENT,
  RUN_TURN_ORIGIN,
  sessionKey,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_TRIGGER,
} from "../../core.js";
import { SESSION_CANCEL_OUTCOME } from "../sessions/agent-sessions.js";
import { canceledTurn, statusOf } from "./stop.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const SESSION_ID = "session-1";

const RUNTIME_TURN_ID = "turn_0";

const UNREACHED = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.die("unreached")),
);

const writer = storeWriter({ tools: CODER_TOOL_SET });

const TURN_STANDING = {
  QUEUED: "queued",
  RUNNING: "running",
  PAUSED: "paused",
} as const;

type TurnStanding = (typeof TURN_STANDING)[keyof typeof TURN_STANDING];

const agentWithTurn = (runtimeTurnId: string | undefined, standing: TurnStanding) =>
  Effect.gen(function* () {
    const owner = yield* openAccount;
    const workspaceId = yield* openWorkspace(owner);
    const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
    const agent = Option.getOrThrow(yield* readAgent(owner, agentId));
    const target = { userId: owner, conversationId: agent.conversationId };
    yield* claimRuntimeSession(target, SESSION_ID, new Date(0));
    const turnId = randomUUID();
    const write = yield* writer;

    yield* write.enqueueTurn(target, {
      turnId,
      origin: TURN_ORIGIN.TYPED,
      ...(runtimeTurnId === undefined ? undefined : { runtimeTurnId }),
    });

    if (standing !== TURN_STANDING.QUEUED && runtimeTurnId !== undefined) {
      yield* write.consume(target, {
        conversationId: sessionKey(target.conversationId),
        turnId,
        kind: RUN_EVENT.TURN_STARTED,
        sequence: 1,
        origin: RUN_TURN_ORIGIN.TYPED,
        trigger: TURN_TRIGGER.ASK,
        at: 0,
      });
    }

    if (standing === TURN_STANDING.PAUSED) {
      yield* Database.use((db) =>
        db
          .update(turns)
          .set({ status: TURN_STATUS.PAUSED, waitsUntil: new Date(60 * 60_000) })
          .where(eq(turns.id, turnId)),
      );
    }

    return { agent, turnId };
  });

const stopped = (agent: Effect.Success<ReturnType<typeof agentWithTurn>>["agent"]) =>
  Effect.gen(function* () {
    const cancels: (readonly [string, string])[] = [];

    const sessions = {
      cancel: (sessionId: string, turnId: string) =>
        Effect.sync(() => {
          cancels.push([sessionId, turnId]);

          return { outcome: SESSION_CANCEL_OUTCOME.ACCEPTED } as const;
        }),
    };

    const answer = yield* canceledTurn(Effect.succeed(sessions), writer, agent);
    const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(agent.conversationId);

    return { answer, cancels, turn };
  });

it.layer(Layer.mergeAll(getTestDB(), memorySandbox().layer, UNREACHED))(
  "a Stop on a coding agent's turn",
  (it) => {
    it.effect.each([TURN_STANDING.QUEUED, TURN_STANDING.PAUSED])(
      "settles a %s turn no runtime has taken yet as canceled, asking no runtime, and the agent stops working",
      (standing) =>
        Effect.gen(function* () {
          const { agent, turnId } = yield* agentWithTurn(undefined, standing);
          const { answer, cancels, turn } = yield* stopped(agent);

          expect({ answer, cancels, turn: turn?.id, status: turn?.status }).toEqual({
            answer: true,
            cancels: [],
            turn: turnId,
            status: TURN_STATUS.CANCELED,
          });
          expect(agentAtWork(yield* statusOf(agent))).toBe(false);
        }),
    );

    it.effect.each([
      { name: "a queued turn its runtime named", standing: TURN_STANDING.QUEUED },
      { name: "a running turn", standing: TURN_STANDING.RUNNING },
      { name: "a paused turn", standing: TURN_STANDING.PAUSED },
    ])("asks the runtime to stop $name and stamps it for its end", ({ standing }) =>
      Effect.gen(function* () {
        const { agent } = yield* agentWithTurn(RUNTIME_TURN_ID, standing);
        const { answer, cancels, turn } = yield* stopped(agent);

        expect({
          answer,
          cancels,
          status: turn?.status,
          stamped: turn?.cancelRequestedAt !== null,
        }).toEqual({
          answer: true,
          cancels: [[SESSION_ID, RUNTIME_TURN_ID]],
          status: standing,
          stamped: true,
        });
      }),
    );
  },
);
