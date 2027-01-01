import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import { agentQueueNow } from "@repo/database/models/agent-queue-store";
import { latestTurnsOfReached, readAgent } from "@repo/database/models/agent-store";
import {
  claimMachineCommands,
  machineCommandResult,
  queueMachineCommand,
} from "@repo/database/models/machine-command-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { turns } from "@repo/database/schemas/storage";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
  setAgentBoot,
} from "@repo/database/testing";
import { BOOT_BOUNDS, BOOT_PHASE, type BootPhase } from "@repo/features/agent-boot";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { agentAtWork, STARTING_GRACE_MILLIS } from "@repo/features/agent-status";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { MACHINE_COMMAND_KIND, type MachineCommand } from "@repo/features/machine-command-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import {
  RUN_EVENT,
  RUN_TURN_ORIGIN,
  sessionKey,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_TRIGGER,
} from "../../core.js";
import { recordingSessions } from "../../testing/recording-sessions.js";
import {
  MACHINE_UP,
  SESSION_CANCEL_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { startBoot } from "./boot.js";
import { canceledTurn, everyStopsForGood, statusOf, stoppedForGood } from "./stop.js";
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

    it.effect(
      "answers the agent's own commands on a Mac, claimed or waiting, and no other agent's",
      () =>
        Effect.gen(function* () {
          const { agent } = yield* agentWithTurn(RUNTIME_TURN_ID, TURN_STANDING.RUNNING);
          const { agent: other } = yield* agentWithTurn(RUNTIME_TURN_ID, TURN_STANDING.RUNNING);

          const queued = (of: typeof agent) =>
            Effect.gen(function* () {
              const command: MachineCommand = {
                id: randomUUID(),
                kind: MACHINE_COMMAND_KIND.SHELL,
                command: "sleep 480",
                timeoutSeconds: 480,
              };

              yield* queueMachineCommand(of.userId, command, undefined, of.id);

              return command.id;
            });

          const claim = (of: typeof agent) =>
            Effect.flatMap(memberDb(of.userId), (db) =>
              claimMachineCommands(db, new Date(0), [MACHINE_COMMAND_KIND.SHELL]),
            );

          const running = yield* queued(agent);
          const others = yield* queued(other);
          yield* claim(agent);
          yield* claim(other);
          const waiting = yield* queued(agent);

          yield* stopped(agent);

          for (const id of [running, waiting]) {
            expect(Option.getOrThrow(yield* machineCommandResult(agent.userId, id))).toEqual({
              refused: expect.stringContaining("stopped"),
            });
          }

          expect(yield* claim(agent)).toEqual([]);
          expect(yield* machineCommandResult(other.userId, others)).toEqual(Option.none());
        }),
    );
  },
);

const startingAgent = (boot?: BootPhase) =>
  Effect.gen(function* () {
    const owner = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({ prompt: "Fix the flaky test." })
        .where(eq(agentTable.id, agentId)),
    );
    const agent = Option.getOrThrow(yield* readAgent(owner, agentId));
    yield* TestClock.setTime(agent.createdAt.getTime());

    if (boot !== undefined) {
      yield* setAgentBoot(agentId, {
        phase: boot,
        phaseAt: agent.createdAt,
        deadlineAt: new Date(agent.createdAt.getTime() + BOOT_BOUNDS.DEADLINE_MS),
      });
    }

    return agent;
  });

const firstLineOf = (userId: string) => ({
  id: randomUUID(),
  sendKey: randomUUID(),
  text: "Fix the flaky test.",
  attachments: [],
  line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
});

const bootPhaseOf = (agentId: string) =>
  Effect.map(agentBootOf(agentId), (boot) => Option.getOrUndefined(boot)?.phase);

it.layer(Layer.mergeAll(getTestDB(), memorySandbox().layer, UNREACHED))(
  "a Stop on an agent still starting, with no turn yet",
  (it) => {
    it.effect.each([
      { name: "its boot just begun", boot: BOOT_PHASE.STARTING, waited: 0 },
      {
        name: "its boot stuck past its deadline",
        boot: BOOT_PHASE.STARTING,
        waited: 2 * BOOT_BOUNDS.DEADLINE_MS,
      },
      { name: "its boot building", boot: BOOT_PHASE.BUILDING, waited: 0 },
      { name: "its boot handing off", boot: BOOT_PHASE.HANDING_OFF, waited: 0 },
      { name: "no boot, within the starting window", boot: undefined, waited: 0 },
    ])("stops it for good with $name", ({ boot, waited }) =>
      Effect.gen(function* () {
        const agent = yield* startingAgent(boot);
        yield* TestClock.adjust(waited);
        expect(yield* statusOf(agent)).toBe(AGENT_STATUS.STARTING);

        yield* stoppedForGood(writer, agent.userId, agent);

        expect(yield* statusOf(agent)).toBe(AGENT_STATUS.CANCELED);
        expect(yield* bootPhaseOf(agent.id)).toBe(BOOT_PHASE.READY);
      }),
    );

    it.effect("leaves an agent that never booted failed once its starting window is over", () =>
      Effect.gen(function* () {
        const agent = yield* startingAgent();
        yield* TestClock.adjust(STARTING_GRACE_MILLIS + 1);

        yield* stoppedForGood(writer, agent.userId, agent);

        expect(yield* statusOf(agent)).toBe(AGENT_STATUS.FAILED);
        expect(yield* bootPhaseOf(agent.id)).toBeUndefined();
      }),
    );

    it.effect("answers that it stopped, and lets its task be archived", () =>
      Effect.gen(function* () {
        const agent = yield* startingAgent(BOOT_PHASE.STARTING);

        expect(yield* everyStopsForGood([agent])).toBe(true);
        expect((yield* stopped(agent)).answer).toBe(true);
        expect((yield* stopped(agent)).answer).toBe(false);
      }),
    );

    it.effect.each([
      { name: "before its boot begins", before: true },
      { name: "while its machine comes up", before: false },
    ])("stopped $name, the boot hands no line on and the line waits", ({ before }) =>
      Effect.gen(function* () {
        const agent = yield* startingAgent();

        const services =
          yield* Effect.context<Effect.Services<ReturnType<typeof stoppedForGood>>>();

        const stop = stoppedForGood(writer, agent.userId, agent).pipe(
          Effect.provideContext(services),
          Effect.orDie,
        );

        const recorded = recordingSessions();

        const sessions = {
          ...recorded.sessions,
          boot: () =>
            Effect.succeed({
              outcome: SESSION_SEND_OUTCOME.ACCEPTED,
              sessionId: SESSION_ID,
              up: Effect.as(before ? Effect.void : stop, MACHINE_UP.READY),
            } as const),
        };

        if (before) yield* stop;
        yield* startBoot(sessions, agent, firstLineOf(agent.userId));

        expect(recorded.sent).toEqual([]);
        expect(yield* statusOf(agent)).toBe(AGENT_STATUS.CANCELED);
        expect(yield* agentQueueNow(agent.id)).toMatchObject({
          paused: { because: QUEUE_PAUSE.STOPPED },
          messages: [{ text: "Fix the flaky test." }],
        });
      }),
    );
  },
);
