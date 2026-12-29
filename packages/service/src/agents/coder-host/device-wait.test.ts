import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, latestTurnsOf } from "@repo/database/models/agent-store";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { beatDevice, registerDevice } from "@repo/database/models/device-store";
import { enrollOwnDevice } from "@repo/database/models/host-store";
import { storeWriter } from "@repo/database/models/writer";
import { conversations } from "@repo/database/schemas/storage";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  deviceDb,
  getTestDB,
  openAccount,
  openRunningTurn,
} from "@repo/database/testing";
import { DEVICE_LEASE, MAC_PRESENCE } from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { TURN_FAILURE } from "../../core.js";
import { DUE_CHECK_ACTED } from "../../due-checks/due-check-handler.js";
import { HostedEnvironment } from "../../environment.js";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { openLocalAgent } from "../../testing/local-agent.js";
import {
  instructionsHolding,
  RIG_ENVIRONMENT,
  RIG_ORIGIN,
  wordsOf,
} from "../../testing/runner-rig.js";
import { readInputLine, runnerSandboxApi } from "../../testing/runner-sandbox-fake.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { removeAccountHost } from "../hosts-procedures.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { AgentImage } from "./agent-image.js";
import { hostWriteCarriedOn } from "./carry-on.js";
import { claudeCodeAdapter } from "./claude-code-sessions.js";
import { FORK_KEY } from "./fork-key.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { reconciledBeforeWrite, turnDeadlineChecks } from "./reconcile.js";
import { type RunnerSessionsOptions, runnerSessions } from "./runner-sessions.js";
import { NativeAgentSessions, routedSessions, turnHandedOver } from "./runtime-sessions.js";
import { hostAwayDetail } from "./status.js";
import { STEER_OUTCOME, steerAgent } from "./steer.js";
import { stoppedTurn } from "./stop.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const SUITE = Layer.mergeAll(getTestDB(), memorySandbox().layer, NO_GITHUB, noNetwork);

const AWAY = Duration.millis(MAC_PRESENCE.FRESH_MS + 1);

const localAgent = Effect.gen(function* () {
  const { userId, deviceId, agent } = yield* openLocalAgent();
  const beforeSend: Effect.Effect<void>[] = [];
  yield* (yield* Database)
    .update(conversations)
    .set({ runtimeSessionId: `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}` })
    .where(eq(conversations.id, agent.conversationId));

  const api = runnerSandboxApi();
  const environment = Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT);

  const options: RunnerSessionsOptions = {
    userId,
    eventsUrl: `${RIG_ORIGIN}/api/agents/runner/events`,
    linesUrl: `${RIG_ORIGIN}/api/agents/runner-lines`,
    mcpUrl: `${RIG_ORIGIN}/api/agents/mcp`,
    mcpToolTimeoutSeconds: 800,
    transcriptsUrl: `${RIG_ORIGIN}/api/agents/runner-transcripts`,
    picturesUrl: `${RIG_ORIGIN}/api/agents/runner-pictures`,
    tokenUrl: `${RIG_ORIGIN}/api/agents/runner-token`,
    integrations: () => Effect.succeed([]),
    agyToolLists: () => Effect.succeed({}),
    instructions: () => Effect.succeed(instructionsHolding("You are a Vespin coding agent.")),
    nextSequence: () => Effect.succeed(1),
  };

  const sessions = yield* runnerSessions(claudeCodeAdapter(options), options).pipe(
    Effect.provide(
      Layer.mergeAll(
        api.layer,
        agentMachinesLayer({ run: (effect) => Effect.runPromise(effect) }).pipe(
          Layer.provide(Layer.merge(api.layer, environment)),
        ),
        environment,
        NO_GITHUB,
        Layer.succeed(AgentImage, { ...fixtureAgentImage() }),
      ),
    ),
  );

  const interposed: typeof sessions = {
    ...sessions,
    send: (sessionId, message) =>
      Effect.andThen(
        Effect.suspend(() => beforeSend.shift() ?? Effect.void),
        sessions.send(sessionId, message),
      ),
  };

  const reached = Layer.succeed(NativeAgentSessions, {
    sessions: (_runtime, account) =>
      account === userId ? Option.some(Effect.succeed(interposed)) : Option.none(),
  });

  const sent = (text: string) =>
    Effect.gen(function* () {
      return yield* steerAgent(
        yield* routedSessions(userId),
        storeWriter({ tools: CODER_TOOL_SET }),
        userId,
        agent,
        {
          forkKey: FORK_KEY.OWN_THREAD,
          text,
          clientKey: randomUUID(),
          sender: { kind: MESSAGE_SENDER.MEMBER, userId },
        },
      );
    }).pipe(Effect.provide(reached));

  const beats = (id = deviceId, owner = userId) =>
    hostWriteCarriedOn(
      routedSessions,
      owner,
      id,
      () => Effect.void,
      Effect.flatMap(deviceDb(owner, id), (db) => beatDevice(db)),
    ).pipe(Effect.provide(reached));

  return { userId, deviceId, agent, reached, sent, beats, beforeSend };
});

const turnOf = (agent: Agent) =>
  Effect.map(latestTurnsOf(agent.userId, [agent.conversationId]), (turns) =>
    turns.get(agent.conversationId),
  );

const wordsHanded = (userId: string, deviceId: string) =>
  Effect.gen(function* () {
    const words: string[] = [];

    for (const line of yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId))) {
      const claimed = Option.getOrThrow(
        yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), line.id).pipe(
          Effect.provide(Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT)),
        ),
      );

      const text =
        line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH && "secrets" in claimed
          ? Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(claimed.secrets)
              .stdin.trimEnd()
              .split("\n")
              .slice(1)
          : line.kind === DEVICE_AGENT_LINE_KIND.MESSAGE
            ? String(line.payload.text).trimEnd().split("\n")
            : [];

      words.push(...text.flatMap((each) => wordsOf(readInputLine(JSON.parse(each)))));
    }

    return words;
  });

it.layer(SUITE)("a turn sent to an agent whose Mac is away", (it) => {
  it.effect(
    "waits past its pickup, a later message joining it, and is handed over once, in order, when that Mac beats again and no other does",
    () =>
      Effect.gen(function* () {
        const { userId, deviceId, agent, sent, beats } = yield* localAgent;
        yield* TestClock.adjust(AWAY);

        expect(yield* sent("Fix the invitations.")).toBe(STEER_OUTCOME.SENT);
        const held = yield* turnOf(agent);
        expect(held).toMatchObject({
          status: TURN_STATUS.PAUSED,
          waitsOnDevice: true,
          failure: null,
        });

        yield* TestClock.adjust(Duration.hours(2));
        expect(yield* sent("Then tidy up.")).toBe(STEER_OUTCOME.SENT);
        yield* turnDeadlineChecks.handle(held?.id ?? "", yield* Clock.currentTimeMillis);
        expect(yield* turnOf(agent)).toMatchObject({ id: held?.id, status: TURN_STATUS.PAUSED });

        const other = yield* openAccount;
        const othersMac = randomUUID();
        yield* registerDevice(other, { id: othersMac, name: "Laptop", ...DEVICE_LAYOUT });
        yield* beats(othersMac, other);
        yield* beats(deviceId, other);
        expect(yield* wordsHanded(userId, deviceId)).toEqual([]);

        yield* beats();
        expect(yield* wordsHanded(userId, deviceId)).toEqual([
          "Fix the invitations.",
          "Then tidy up.",
        ]);
        yield* beats();
        expect(yield* wordsHanded(userId, deviceId)).toEqual([]);
        expect(yield* turnOf(agent)).toMatchObject({ id: held?.id, status: TURN_STATUS.QUEUED });
      }),
  );

  it.effect("waits behind the message the Mac went away before taking, and follows it", () =>
    Effect.gen(function* () {
      const { userId, deviceId, sent, beats } = yield* localAgent;
      yield* sent("Fix the invitations.");
      yield* TestClock.adjust(Duration.millis(DEVICE_LEASE.MS + 1));

      expect(yield* sent("Then tidy up.")).toBe(STEER_OUTCOME.SENT);
      yield* beats();
      expect(yield* wordsHanded(userId, deviceId)).toEqual([
        "Fix the invitations.",
        "Then tidy up.",
      ]);
    }),
  );

  it.effect("is handed over once with a message queued for that Mac just before it went away", () =>
    Effect.gen(function* () {
      const { userId, deviceId, sent, beats } = yield* localAgent;
      yield* sent("Fix the invitations.");
      yield* TestClock.adjust(AWAY);
      yield* sent("Then tidy up.");
      yield* beats();
      expect(yield* wordsHanded(userId, deviceId)).toEqual([
        "Fix the invitations.",
        "Then tidy up.",
      ]);
    }),
  );

  it.effect("is canceled by a Stop, and never handed over after it", () =>
    Effect.gen(function* () {
      const { userId, deviceId, agent, reached, sent, beats } = yield* localAgent;
      yield* TestClock.adjust(AWAY);
      yield* sent("Fix the invitations.");

      const stopped = yield* stoppedTurn(
        storeWriter({ tools: CODER_TOOL_SET }),
        userId,
        agent,
      ).pipe(Effect.provide(reached));

      expect(stopped).toBe(true);
      expect(yield* turnOf(agent)).toMatchObject({ status: TURN_STATUS.CANCELED });
      yield* beats();
      expect(yield* wordsHanded(userId, deviceId)).toEqual([]);
    }),
  );

  it.effect("fails at once when that Mac is removed", () =>
    Effect.gen(function* () {
      const { userId, deviceId, agent, sent } = yield* localAgent;
      yield* enrollOwnDevice(yield* memberDb(userId), {
        id: deviceId,
        version: "0.1.0",
        secretHash: `secret-${randomUUID()}`,
      });
      yield* TestClock.adjust(AWAY);
      yield* sent("Fix the invitations.");
      expect(yield* turnOf(agent)).toMatchObject({ status: TURN_STATUS.PAUSED });

      expect(yield* removeAccountHost(yield* memberDb(userId), deviceId)).toBeDefined();
      expect(yield* turnOf(agent)).toMatchObject({
        status: TURN_STATUS.FAILED,
        failure: TURN_FAILURE.MACHINE_AWAY,
      });
    }),
  );

  it.effect("fails once that Mac has stayed away past the longest a turn waits for one", () =>
    Effect.gen(function* () {
      const { agent, sent } = yield* localAgent;
      yield* TestClock.adjust(AWAY);
      yield* sent("Fix the invitations.");
      const held = yield* turnOf(agent);
      yield* TestClock.adjust(Duration.millis(TURN_DEADLINE.DEVICE_WAIT_MS + 2));

      expect(
        yield* turnDeadlineChecks.handle(held?.id ?? "", yield* Clock.currentTimeMillis),
      ).toEqual(DUE_CHECK_ACTED);
      expect(yield* turnOf(agent)).toMatchObject({ status: TURN_STATUS.FAILED });
    }),
  );

  it.effect("waits when the agent has no session yet, its messages opening one on return", () =>
    Effect.gen(function* () {
      const { userId, deviceId, agent, sent, beats } = yield* localAgent;
      yield* (yield* Database)
        .update(conversations)
        .set({ runtimeSessionId: null })
        .where(eq(conversations.id, agent.conversationId));
      yield* TestClock.adjust(Duration.hours(1));

      expect(yield* sent("Fix the invitations.")).toBe(STEER_OUTCOME.SENT);
      expect(yield* sent("Then tidy up.")).toBe(STEER_OUTCOME.SENT);
      yield* beats();

      const launches = (yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId))).filter(
        (line) => line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH,
      );

      expect(launches).toHaveLength(1);
      expect(yield* wordsHanded(userId, deviceId)).toEqual([
        "Fix the invitations.",
        "Then tidy up.",
      ]);
    }),
  );

  it.effect("keeps its messages in order when that Mac goes away again between them", () =>
    Effect.gen(function* () {
      const { userId, deviceId, sent, beats, beforeSend } = yield* localAgent;
      yield* TestClock.adjust(AWAY);
      yield* sent("Fix the invitations.");
      yield* sent("Then tidy up.");

      beforeSend.push(Effect.void, TestClock.adjust(AWAY));
      yield* beats();
      yield* beats();
      expect(yield* wordsHanded(userId, deviceId)).toEqual([
        "Fix the invitations.",
        "Then tidy up.",
      ]);
    }),
  );

  it.effect("is not overtaken by a message sent while it is handed over", () =>
    Effect.gen(function* () {
      const { userId, deviceId, sent, beats, beforeSend } = yield* localAgent;
      const services = yield* Effect.context<Effect.Services<ReturnType<typeof sent>>>();
      yield* TestClock.adjust(AWAY);
      yield* sent("Fix the invitations.");
      yield* sent("Then tidy up.");

      const sentMeanwhile = Effect.gen(function* () {
        const sending = yield* Effect.forkChild(Effect.exit(sent("And ship it.")));

        while (sending.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(100));
          yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
        }
      }).pipe(Effect.provide(services), Effect.orDie);

      beforeSend.push(Effect.void, sentMeanwhile);
      yield* beats();
      expect((yield* wordsHanded(userId, deviceId)).slice(0, 2)).toEqual([
        "Fix the invitations.",
        "Then tidy up.",
      ]);
    }),
  );

  it.effect("is not handed over once it has waited the longest a turn waits for a Mac", () =>
    Effect.gen(function* () {
      const { userId, deviceId, sent, beats } = yield* localAgent;
      yield* TestClock.adjust(AWAY);
      yield* sent("Fix the invitations.");
      yield* TestClock.adjust(Duration.millis(TURN_DEADLINE.DEVICE_WAIT_MS + 2));
      yield* beats();
      expect(yield* wordsHanded(userId, deviceId)).toEqual([]);
    }),
  );
});

it.layer(SUITE)("a turn running on a Mac that goes away", (it) => {
  it.effect(
    "fails as the machine's, not the model's, and is carried on when that Mac is back",
    () =>
      Effect.gen(function* () {
        const { userId, deviceId, agent, beats } = yield* localAgent;
        yield* openRunningTurn({ userId, conversationId: agent.conversationId }, []);
        const running = yield* turnOf(agent);
        yield* TestClock.adjust(Duration.hours(1));

        expect(yield* reconciledBeforeWrite(agent)).toEqual([running?.id]);
        expect(yield* turnOf(agent)).toMatchObject({
          id: running?.id,
          status: TURN_STATUS.FAILED,
          failure: TURN_FAILURE.MACHINE_AWAY,
          failureDetail: hostAwayDetail("Studio"),
        });

        yield* beats();
        expect(yield* wordsHanded(userId, deviceId)).toEqual([
          expect.stringContaining("your previous turn was interrupted before it ended"),
        ]);
      }),
  );
});

it.layer(SUITE)("a turn whose sender was killed before the message reached its Mac", (it) => {
  it.effect("is sent to that Mac once by its delivery", () =>
    Effect.gen(function* () {
      const { userId, deviceId, agent, reached } = yield* localAgent;
      const target = { userId, conversationId: agent.conversationId };
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

      yield* Effect.exit(
        writer.writeAwaitingLine(
          target,
          {
            text: "Fix the invitations.",
            clientKey: randomUUID(),
            sender: { kind: MESSAGE_SENDER.MEMBER, userId },
          },
          Effect.die("killed"),
        ),
      );

      yield* turnHandedOver(target).pipe(Effect.provide(reached));
      yield* turnHandedOver(target).pipe(Effect.provide(reached));
      expect(yield* wordsHanded(userId, deviceId)).toEqual(["Fix the invitations."]);
    }),
  );
});
