import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INPUT_LINE, PERMISSION_MODE, RUNNER_ENV } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import {
  type Agent,
  createAgent,
  discardAgent,
  latestTurnsOfReached,
  readAgent,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { beatDevice, registerDevice } from "@repo/database/models/device-store";
import { DISPATCH_CLAIM, takeDispatchClaim } from "@repo/database/models/dispatch-claim";
import { rememberMemory, WORKSPACE_MEMORIES } from "@repo/database/models/memory-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { ANY_LAUNCH, pruneRunnerLines } from "@repo/database/models/runner-line-store";
import { recordSandboxOwner } from "@repo/database/models/sandbox-owners";
import { turnsWaitingOnDevice } from "@repo/database/models/turn-state";
import { type QueuedAgentTurn, storeWriter } from "@repo/database/models/writer";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { runnerLine } from "@repo/database/schemas/runner-line";
import { messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, deviceDb, madeManagerInPlace, startTask } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
import {
  AGENT_FAILURE,
  AGENT_MACHINE,
  AGENT_PAYER,
  DEVICE_LEASE,
  MAC_PRESENCE,
} from "@repo/features/agent-wire";
import { DEVICE_AGENT_LINE_KIND } from "@repo/features/device-agent-wire";
import { SANDBOX_REQUEST_KIND } from "@repo/features/sandbox-request-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { ImageNotReady, Sandbox, SandboxUnavailable } from "@repo/sandbox";
import { WORKING_STYLE_DEFAULT } from "@repo/settings";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  ErrorReporter,
  Fiber,
  Layer,
  Logger,
  Option,
  Result,
} from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { TURN_FAILURE, TURN_STATUS } from "../../core.js";
import { keptAfterResponse } from "../../http/after-response.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../../storage/blob-store.js";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import {
  deliveredOpen,
  INSTRUCTIONS,
  message,
  newestFailureDetail,
  newestTurn,
  openAgent,
  openedIdle,
  openTurnsEnded,
  PLAN_TOKEN,
  RUNNER_FILES,
  registrySlowed,
  relayInstallation,
  repositoryAgent,
  SLOW_SNAPSHOT,
  SUITE,
  savePlanSealedWith,
  services,
  sessionsFor,
  snapshotsSlowly,
  writtenLine,
} from "../../testing/claude-code-sessions-rig.js";
import { requestOf } from "../../testing/host-mac-fake.js";
import { movedOntoHostVm } from "../../testing/host-vm-agent.js";
import { writtenLine as memberLine, sandboxLaunch } from "../../testing/runner-rig.js";
import {
  launchConfig,
  launchLines,
  pulledInputLines,
  readClaudeCodeConfig,
  runnerSandboxApi,
  runnerTook,
} from "../../testing/runner-sandbox-fake.js";
import { changedAgent } from "../agent-change.js";
import { STORED_FILE_OPTION } from "../attached-files.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import {
  PLAN_REFUSAL,
  RUNTIME_REFUSAL,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { mintedSeedBuilderName } from "../workspace-drive.js";
import { DRIVE_BUILD_BOUNDS } from "../workspace-drive-build-vocabulary.js";
import { AgentImage } from "./agent-image.js";
import { startBoot } from "./boot.js";
import { CODER, HANDOVER_REFUSAL } from "./bounds.js";
import { hostWriteCarriedOn } from "./carry-on.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { FIRST_BOOT_ATTEMPT } from "./runner-failure.js";
import { agentRunnerLease } from "./runner-lease.js";
import { sandboxStoppedIfUnheld } from "./runner-sessions.js";
import { NativeAgentSessions, routedSessions, TURN_HANDOVER } from "./runtime-sessions.js";
import { HOST_VM_AWAY_DETAIL } from "./status.js";
import { agentLineSender, STEER_OUTCOME, type SteerLine, steerAgent } from "./steer.js";
import { stoppedForGood } from "./stop.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import {
  queuedTurnListener,
  TURN_PUBLISH,
  TURN_SENT,
  TurnQueue,
  type TurnQueueService,
} from "./turn-delivery.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

const ONE_PIXEL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const heldAtStart = (api: ReturnType<typeof runnerSandboxApi>) => {
  const started = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  api.hooks.onStart = async () => {
    api.hooks.onStart = undefined;
    started.resolve();
    await held.promise;
  };

  return {
    reached: Effect.promise(() => started.promise),
    release: Effect.sync(() => held.resolve()),
  };
};

const turnQueuedFor = (
  agent: Agent,
  sessions: Effect.Success<ReturnType<typeof sessionsFor>>,
  handOver: (
    line: Parameters<Effect.Success<ReturnType<typeof sessionsFor>>["open"]>[0],
  ) => Effect.Effect<boolean>,
) => {
  const text = "Fix the invitations.";
  const clientKey = randomUUID();

  const reached = Layer.succeed(NativeAgentSessions, {
    sessions: (_runtime, account) =>
      account === agent.userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
  });

  return Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    yield* Effect.exit(
      writer.writeAwaitingLine(
        { userId: agent.userId, conversationId: agent.conversationId },
        { text, clientKey, sender: { kind: MESSAGE_SENDER.APP } },
        handOver(message(agent, text, sentLineId(clientKey))),
      ),
    );

    for (let second = 0; second < 120; second += 1) {
      yield* TestClock.adjust(Duration.seconds(1));
      yield* TestClock.withLive(Effect.sleep(Duration.millis(10)));
    }
  }).pipe(Effect.provide(Layer.merge(queuedTurnListener, reached)));
};

it.layer(SUITE)("delivering messages to a coding agent's sessions on Claude Code", (it) => {
  it.effect("a session of another agent takes nothing from this conversation's messages", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const mine = yield* openAgent;
      const theirs = yield* openAgent;

      const theirSessions = yield* sessionsFor(theirs.userId, { next: 0 }).pipe(
        Effect.provide(services(api)),
      );

      const opened = yield* deliveredOpen(
        theirSessions,
        yield* writtenLine(theirs.agent, "Their work."),
      );

      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

      const mySessions = yield* sessionsFor(mine.userId, { next: 0 }).pipe(
        Effect.provide(services(api)),
      );

      const sent = yield* mySessions.send(opened.sessionId, message(mine.agent, "Not yours."));
      const lease = yield* agentRunnerLease(mine.agent.id, CODER.RUNNER_LEASE.HOLD);
      assert.equal(yield* lease.acquire(), true);

      const queuedBehind = yield* mySessions.send(
        opened.sessionId,
        message(mine.agent, "Still not yours."),
      );

      const canceled = yield* mySessions.cancel(opened.sessionId, "turn_0");
      const reset = yield* mySessions.reset(opened.sessionId);

      assert.deepEqual(sent, { outcome: SESSION_SEND_OUTCOME.RETIRED });
      assert.deepEqual(queuedBehind, { outcome: SESSION_SEND_OUTCOME.RETIRED });
      assert.equal(canceled.outcome, SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN);
      assert.equal(reset.outcome, SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION);
      assert.equal(api.sandboxes[0]?.deleted, false);
      assert.equal((yield* launchLines(api.commands[0])).length, 2);
    }),
  );

  it.effect(
    "a launch the sandbox provider refused on a turn's delivery logs the call, its status, and the provider's error, and no secret, and reads as the agent's failed turn",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const logged: string[] = [];

        const logger = Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), logger)),
        );

        api.failStart.remaining = 1;
        api.failStart.status = 400;

        const opened = yield* sessions
          .open(yield* writtenLine(agent, "Fix the invitations."))
          .pipe(Effect.provide(logger));

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* sessions
          .deliverTurn(opened.sessionId, agent.conversationId)
          .pipe(Effect.provide(logger));

        assert.equal(handed, TURN_HANDOVER.FAILED);
        assert.ok(
          logged.includes(
            "A Claude Code launch failed on a turn's delivery: Sandbox cmd call failed: sandbox unavailable: Error: Status code 400 is not ok: the command's start was refused",
          ),
          logged.join("\n"),
        );
        const bearer = api.commands[0]?.env[RUNNER_ENV.BEARER];
        assert.ok(bearer !== undefined);
        const written = logged.join("\n");

        for (const secret of [PLAN_TOKEN, bearer]) {
          assert.equal(written.includes(secret), false);
        }

        assert.deepEqual(yield* newestTurn(agent), {
          status: TURN_STATUS.FAILED,
          failure: AGENT_FAILURE.SANDBOX,
        });
        assert.equal(
          yield* newestFailureDetail(agent),
          `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} Sandbox cmd call failed: sandbox unavailable: Error: Status code 400 is not ok: the command's start was refused`,
        );
        assert.equal(
          (yield* latestTurnsOfReached([agent.conversationId])).get(agent.conversationId)?.failure,
          TURN_FAILURE.SANDBOX,
        );
      }),
  );

  it.effect(
    "a workspace handover that fails on a turn's delivery settles the turn as a sandbox failure, not a model failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        api.hooks.runExit = () => 1;
        api.hooks.runStdout = () => "\nVESPIN_BOOT_MS handover=12\nVESPIN_BOOT_FAIL handover 1\n";

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const latest = yield* latestTurnsOfReached([agent.conversationId]);

        expect({
          handed,
          detail: yield* newestFailureDetail(agent),
          failure: latest.get(agent.conversationId)?.failure,
        }).toEqual({
          handed: TURN_HANDOVER.FAILED,
          detail: expect.stringContaining(REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE),
          failure: TURN_FAILURE.SANDBOX,
        });
      }),
  );

  it.effect(
    "a saved setup token that cannot be read on a turn's delivery fails the turn as an unreadable plan, not a sandbox failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* savePlanSealedWith(userId, `1:${Buffer.alloc(32, 4).toString("base64")}`);

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(handed).toBe(TURN_HANDOVER.FAILED);
        expect(yield* newestTurn(agent)).toEqual({
          status: TURN_STATUS.FAILED,
          failure: AGENT_FAILURE.PLAN_UNREADABLE,
        });
        expect(yield* newestFailureDetail(agent)).toBe(
          HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.UNREADABLE],
        );
      }),
  );

  it.effect(
    "a launch its sandbox's provider refuses for good fails its turn at once and files no start failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const reported: unknown[] = [];
        const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = 1;
        api.failStart.status = 403;
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* sessions
          .deliverTurn(opened.sessionId, agent.conversationId)
          .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])));

        assert.equal(handed, TURN_HANDOVER.FAILED);
        assert.ok(
          (yield* newestFailureDetail(agent))?.startsWith(REPOSITORY_REFUSAL.SANDBOX_REFUSED),
        );
        assert.deepEqual(reported, []);
      }),
  );

  it.effect(
    "a launch whose agent is deleted before its runner starts is dropped and files no start failure",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const database = yield* Effect.context<DatabaseServices>();
        const reported: unknown[] = [];
        const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        api.hooks.onRun = async () => {
          api.hooks.onRun = undefined;
          await Effect.runPromiseWith(database)(discardAgent(userId, agent.id));
        };

        const handed = yield* sessions
          .deliverTurn(opened.sessionId, agent.conversationId)
          .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])));

        assert.equal(handed, TURN_HANDOVER.UNREACHED);
        assert.deepEqual(reported, []);
      }),
  );

  it.effect.each([
    {
      name: "that its own retry brings up is not reported",
      failures: 1,
      failure: undefined,
      reports: 0,
    },
    {
      name: "that fails again on its own retry is reported once",
      failures: 2,
      failure: BOOT_FAILURE.MACHINE_UNAVAILABLE,
      reports: 1,
    },
  ])("a first boot $name", ({ failures, failure, reports }) =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const reported: unknown[] = [];
      const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      api.failCreate.remaining = failures;

      yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Fix the invitations.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
      }).pipe(
        Effect.provide(services(api)),
        Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
      );

      const boot = Option.getOrThrow(yield* agentBootOf(agent.id));

      assert.deepEqual(
        { attempt: boot.attempt, failure: boot.failure, reports: reported.length },
        { attempt: 2, failure, reports },
      );
    }).pipe(TestClock.withLive),
  );

  it.effect("a first boot stopped before its machine opens never opens one", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const real = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      const reach = yield* Effect.context<
        Effect.Services<ReturnType<typeof stoppedForGood>>
      >().pipe(Effect.provide(services(api)));

      const stop = stoppedForGood(storeWriter({ tools: CODER_TOOL_SET }), userId, agent).pipe(
        Effect.provideContext(reach),
        Effect.orDie,
      );

      const sessions = {
        ...real,
        boot: (conversationId: string, attempt: number) =>
          Effect.tap(real.boot(conversationId, attempt), () => stop),
      };

      yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Fix the invitations.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
      }).pipe(Effect.provide(services(api)));

      assert.deepEqual([api.sandboxes, api.commands], [[], []]);
      assert.equal(Option.getOrThrow(yield* agentBootOf(agent.id)).phase, BOOT_PHASE.READY);
    }).pipe(TestClock.withLive),
  );

  it.effect("a rate-limited first boot stays starting until the wait its provider asked for", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;
      const reported: unknown[] = [];
      const recorder = ErrorReporter.make(({ cause }) => reported.push(cause));

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      api.failCreate.remaining = 1;
      api.failCreate.retryAfterSeconds = 31;
      const before = yield* Clock.currentTimeMillis;

      yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: "Fix the invitations.",
        attachments: [],
        line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
      }).pipe(
        Effect.provide(services(api)),
        Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])),
      );

      const boot = Option.getOrThrow(yield* agentBootOf(agent.id));
      const waitedMs = boot.deadlineAt.getTime() - before;

      assert.deepEqual(
        { attempt: boot.attempt, phase: boot.phase, failure: boot.failure, reports: reported },
        { attempt: 1, phase: BOOT_PHASE.STARTING, failure: undefined, reports: [] },
      );
      assert.ok(waitedMs >= 31_000 && waitedMs < 60_000, `asked again after ${waitedMs} ms`);
    }).pipe(TestClock.withLive),
  );

  it.effect(
    "a launch that keeps failing in a way worth another try fails its turn with that cause once its line has waited past the retry window",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = Number.MAX_SAFE_INTEGER;
        api.failStart.status = 429;
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const early = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        assert.ok(Result.isFailure(early));
        assert.equal((yield* newestTurn(agent)).status, TURN_STATUS.QUEUED);
        yield* TestClock.adjust(Duration.minutes(3));
        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.equal(handed, TURN_HANDOVER.FAILED);
        assert.equal(
          yield* newestFailureDetail(agent),
          `${REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE} Sandbox cmd call failed: sandbox unavailable: Error: Status code 429 is not ok: the command's start was refused`,
        );
      }),
  );

  it.effect(
    "a launch whose store fails to forget the sandbox's readied runner is taken again and leaves its turn queued",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );
        api.idleStop();
        yield* TestClock.adjust(Duration.seconds(1));
        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Now the emails."));

        yield* Database.use((db) =>
          db.execute(
            sql.raw(`
              CREATE FUNCTION readied_unforgotten() RETURNS trigger AS $$
              BEGIN RAISE EXCEPTION 'the store is away'; END;
              $$ LANGUAGE plpgsql`),
          ),
        );
        yield* Database.use((db) =>
          db.execute(
            sql.raw(
              "CREATE TRIGGER readied_unforgotten BEFORE UPDATE OF readied_runner ON agent_session_sandbox FOR EACH ROW WHEN (NEW.readied_runner IS NULL) EXECUTE FUNCTION readied_unforgotten()",
            ),
          ),
        );

        const failed = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        yield* Database.use((db) =>
          db.execute(sql.raw("DROP TRIGGER readied_unforgotten ON agent_session_sandbox")),
        );

        expect(Result.isFailure(failed)).toBe(true);
        expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(handed).not.toBe(TURN_HANDOVER.FAILED);
        expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);
      }),
  );

  it.effect(
    "a message whose sender was killed before it reached the sandbox is sent once by its turn's delivery, after the dead hand-over's claim expires",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const target = { userId, conversationId: agent.conversationId };

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const booted = yield* sessions.boot(agent.conversationId, FIRST_BOOT_ATTEMPT);
        assert.ok(booted.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* booted.up;

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

        yield* Effect.exit(
          writer.writeAwaitingLine(
            target,
            {
              text: "Fix the invitations.",
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.APP },
            },
            Effect.die("killed"),
          ),
        );
        yield* takeDispatchClaim(agent.conversationId);

        const early = yield* Effect.forkChild(
          sessions.deliverTurn(booted.sessionId, agent.conversationId),
        );

        while (early.pollUnsafe() === undefined) {
          yield* TestClock.adjust(Duration.millis(400));
          yield* TestClock.withLive(Effect.sleep(Duration.millis(10)));
        }

        const first = api.commands[0];
        assert.ok(first !== undefined);
        expect(yield* Fiber.join(early)).toBe(TURN_HANDOVER.AWAITED);
        expect((yield* sandboxLaunch(userId, first)).texts).toEqual([]);

        yield* TestClock.adjust(DISPATCH_CLAIM.EXPIRY);
        yield* sessions.deliverTurn(booted.sessionId, agent.conversationId);
        yield* sessions.deliverTurn(booted.sessionId, agent.conversationId);

        const running = api.commands.at(-1);
        assert.ok(running !== undefined);
        expect((yield* sandboxLaunch(userId, running)).texts).toEqual(["Fix the invitations."]);
        expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);
      }),
  );

  it.effect("a turn whose sender was killed mid hand-over is delivered without the reconcile", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));
      const booted = yield* sessions.boot(agent.conversationId, FIRST_BOOT_ATTEMPT);
      assert.ok(booted.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* booted.up;

      yield* turnQueuedFor(agent, sessions, () => Effect.die("killed"));

      const running = api.commands.at(-1);
      assert.ok(running !== undefined);
      expect((yield* sandboxLaunch(userId, running)).texts).toEqual(["Fix the invitations."]);
      expect((yield* newestTurn(agent)).status).toBe(TURN_STATUS.QUEUED);
    }),
  );

  it.effect("a turn handed over keeps its one runner, however slowly that runner boots", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));

      yield* turnQueuedFor(agent, sessions, (line) =>
        sessions.open(line).pipe(
          Effect.map(({ outcome }) => outcome === SESSION_SEND_OUTCOME.ACCEPTED),
          Effect.orDie,
        ),
      );

      const [launched, ...again] = api.commands;
      assert.ok(launched !== undefined);
      expect(again).toEqual([]);
      expect((yield* sandboxLaunch(userId, launched)).texts).toEqual(["Fix the invitations."]);
    }),
  );

  it.effect(
    "a runner launched for a line that has long waited gets its own full grace to take it, and is replaced past it",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const deliver = sessions.deliverTurn(opened.sessionId, agent.conversationId);

        yield* TestClock.adjust(Duration.sum(TURN_DELIVERY.TAKE_GRACE, Duration.seconds(1)));
        yield* deliver;
        expect(api.commands).toHaveLength(1);

        yield* TestClock.adjust(TURN_DELIVERY.BUSY_AGAIN);
        expect(yield* deliver).toBe(TURN_HANDOVER.AWAITED);
        expect(api.commands).toHaveLength(1);

        yield* TestClock.adjust(TURN_DELIVERY.TAKE_GRACE);
        yield* deliver;
        expect(api.commands).toHaveLength(2);
      }),
  );

  it.effect("a retry after its turn's line was pruned hands the runner that line again", () =>
    Effect.gen(function* () {
      const api = runnerSandboxApi();
      const { userId, agent } = yield* openAgent;

      const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));
      const line = yield* writtenLine(agent, "Fix the invitations.");
      const opened = yield* deliveredOpen(sessions, line);
      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* runnerTook(agent.id);
      yield* openTurnsEnded(agent);

      const linesKept = Database.use((db) =>
        db
          .select({ lineId: runnerLine.lineId, acceptedAt: runnerLine.acceptedAt })
          .from(runnerLine)
          .where(and(eq(runnerLine.agentId, agent.id), isNotNull(runnerLine.lineId))),
      );

      yield* TestClock.adjust(Duration.hours(25));
      yield* pruneRunnerLines(new Date(yield* Clock.currentTimeMillis));
      expect(yield* linesKept).toEqual([]);

      const retried = yield* sessions.retry(opened.sessionId, line);

      expect(retried.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
      expect(yield* linesKept).toEqual([{ lineId: line.lineId, acceptedAt: null }]);
    }),
  );

  it.effect(
    "a runner that takes its line past its grace, as the delivery reads its sandbox, is kept",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const context = yield* Effect.context<DatabaseServices>();
        let taking = false;

        const takesAsRead = registrySlowed((sandbox) => ({
          ...sandbox,
          get: (name) =>
            Effect.suspend(() => (taking ? runnerTook(agent.id) : Effect.void)).pipe(
              Effect.provide(context),
              Effect.orDie,
              Effect.andThen(sandbox.get(name)),
            ),
        })).pipe(Layer.provide(api.layer));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api, Layer.merge(api.layer, takesAsRead))),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const deliver = sessions.deliverTurn(opened.sessionId, agent.conversationId);
        yield* deliver;

        yield* TestClock.adjust(Duration.sum(TURN_DELIVERY.TAKE_GRACE, Duration.seconds(1)));
        taking = true;

        expect(yield* deliver).toBe(TURN_HANDOVER.AWAITED);
        expect(api.commands).toHaveLength(1);
      }),
  );

  it.effect(
    "a line sent again on a new turn after its launch failed waits its own full retry window",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = Number.MAX_SAFE_INTEGER;
        api.failStart.status = 429;
        const written = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(written);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const pastRetries = Duration.sum(TURN_DELIVERY.LAUNCH_RETRIES_FOR, Duration.minutes(1));
        yield* TestClock.adjust(pastRetries);
        const first = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const context = yield* Effect.context<DatabaseServices>();

        const resent = yield* writer.resendLostLines(
          { userId: agent.userId, conversationId: agent.conversationId },
          () =>
            sessions.open(written).pipe(
              Effect.map((sent) => sent.outcome === SESSION_SEND_OUTCOME.ACCEPTED),
              Effect.orDie,
              Effect.provide(context),
            ),
        );

        assert.ok(Result.isSuccess(resent));
        assert.equal(resent.success.taken.length, 1);

        const again = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const afterResend = (yield* newestTurn(agent)).status;
        yield* TestClock.adjust(pastRetries);
        const last = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.equal(first, TURN_HANDOVER.FAILED);
        assert.ok(Result.isFailure(again));
        assert.equal(afterResend, TURN_STATUS.QUEUED);
        assert.equal(last, TURN_HANDOVER.FAILED);
      }),
  );

  it.effect(
    "a message sent after a switch of harness reaches the session its refused predecessor opened",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const target = { userId: agent.userId, conversationId: agent.conversationId };
        const write = storeWriter({ tools: CODER_TOOL_SET });
        const sender = { kind: MESSAGE_SENDER.MEMBER, userId } as const;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        yield* claimRuntimeSession(
          target,
          `${NATIVE_SESSION_PREFIX.codex}000000000000-${randomUUID()}`,
          new Date(0),
        );

        yield* (yield* write).writeAwaitingLine(
          target,
          { text: "Fix the invitations.", clientKey: randomUUID(), sender },
          Effect.succeed({
            refused: {
              failure: TURN_FAILURE.PLAN_LIMIT,
              failureDetail: "The plan is at its limit.",
            },
          }),
        );

        yield* TestClock.adjust(Duration.seconds(1));

        const sent = yield* steerAgent(sessions, write, userId, agent, {
          text: "Go on.",
          clientKey: randomUUID(),
          sender,
        }).pipe(Effect.provide(services(api)));

        const lines = yield* Database.use((db) =>
          db
            .select({ text: runnerLine.text })
            .from(runnerLine)
            .where(eq(runnerLine.agentId, agent.id))
            .orderBy(asc(runnerLine.seq)),
        );

        assert.equal(sent, STEER_OUTCOME.SENT);
        assert.equal(lines.length, 2);
        assert.match(lines[0]?.text ?? "", /Fix the invitations\./u);
        assert.match(lines[1]?.text ?? "", /Go on\./u);
      }),
  );

  it.effect(
    "a waiting line's file kept in the blob store is fetched onto the sandbox from its presigned address, and every kept file is tombstoned when the row goes",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), blobs.layer)),
        );

        const report = "%PDF-1.7 the quarterly report";
        const written = yield* writtenLine(agent, "Read the report.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Read the report." },
            {
              type: "file",
              mediaType: "application/pdf",
              filename: "report.pdf",
              data: Buffer.from(report).toString("base64"),
            },
          ],
        });

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const inline = yield* Effect.flatMap(Database, (db) =>
          db.select({ files: runnerLine.files }).from(runnerLine),
        );

        const [carried] = inline.flatMap((row) => row.files ?? []);
        assert.ok(carried !== undefined);
        const blobKey = "runner-line-files/kept";
        const goneKey = "runner-line-files/gone";

        yield* Effect.flatMap(BlobStore, (store) =>
          store.put(blobKey, Buffer.from(report), "application/pdf"),
        ).pipe(Effect.provide(blobs.layer));

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(runnerLine)
            .set({
              files: [
                { path: carried.path, mode: carried.mode, blobKey, byteCount: report.length },
                { path: "/tmp/gone.txt", mode: carried.mode, blobKey: goneKey, byteCount: 4 },
              ],
            })
            .where(eq(runnerLine.agentId, agent.id)),
        );

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.notEqual(handed, TURN_HANDOVER.FAILED);

        const fetched = api.runs.flatMap((run) => {
          const url = run.env.VESPIN_FETCH_URL;

          return url === undefined || !run.args.includes(carried.path)
            ? []
            : [new URL(url).pathname];
        });

        assert.deepEqual(fetched, [`/${blobKey}`]);

        const tombstones = yield* Effect.flatMap(Database, (db) =>
          Effect.andThen(
            db.delete(runnerLine).where(eq(runnerLine.agentId, agent.id)),
            db.select({ key: attachmentBlobTombstone.key }).from(attachmentBlobTombstone),
          ),
        );

        assert.deepEqual(tombstones.map((each) => each.key).sort(), [goneKey, blobKey]);
      }),
  );

  it.effect(
    "a host VM agent's send that the sandbox refuses for now stays queued while its Mac is fresh, past the cloud's launch retries, and fails on the Mac's name once the Mac has lapsed",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        yield* movedOntoHostVm(userId, agent.id, "Studio Mac");

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        api.failStart.remaining = Number.MAX_SAFE_INTEGER;
        api.failStart.status = 429;
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const whileFresh = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const queued = (yield* newestTurn(agent)).status;
        yield* TestClock.adjust(
          Duration.sum(TURN_DELIVERY.LAUNCH_RETRIES_FOR, Duration.minutes(1)),
        );

        const pastCloudRetries = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const stillQueued = (yield* newestTurn(agent)).status;
        yield* TestClock.adjust(DEVICE_LEASE.MS);
        const lapsed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.ok(Result.isFailure(whileFresh));
        assert.ok(Result.isFailure(pastCloudRetries));
        assert.deepEqual(
          [
            queued,
            stillQueued,
            lapsed,
            (yield* newestTurn(agent)).status,
            yield* newestFailureDetail(agent),
          ],
          [
            TURN_STATUS.QUEUED,
            TURN_STATUS.QUEUED,
            TURN_HANDOVER.FAILED,
            TURN_STATUS.FAILED,
            HOST_VM_AWAY_DETAIL,
          ],
        );
      }),
  );

  it.effect(
    "a send whose sandbox image outlasts one open's wait stays queued and launches once the image is built, and one whose image never comes fails before its pickup lapses",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const fixture = fixtureAgentImage(RUNNER_FILES);
        let built = false;
        let refusals = 0;

        const image = Layer.succeed(AgentImage, {
          ...fixture,
          fromBase: (vcpus, published) => (create) =>
            Effect.suspend(() => {
              if (built) return fixture.fromBase(vcpus, published)(create);
              refusals += 1;

              return Effect.fail(new ImageNotReady({ buildingForMinutes: 3 }));
            }),
        });

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), image)),
        );

        const delivered = (sessionId: string) =>
          Effect.gen(function* () {
            const delivering = yield* Effect.forkChild(
              Effect.result(sessions.deliverTurn(sessionId, agent.conversationId)),
            );

            while (delivering.pollUnsafe() === undefined) {
              yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));

              if (refusals === 0) continue;
              refusals = 0;
              yield* TestClock.adjust(Duration.seconds(10));
            }

            return yield* Fiber.join(delivering);
          });

        const first = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(first.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const sentAt = yield* Clock.currentTimeMillis;
        const whileBuilding = yield* delivered(first.sessionId);
        const queued = (yield* newestTurn(agent)).status;
        const again = yield* delivered(first.sessionId);
        const waited = (yield* Clock.currentTimeMillis) - sentAt;
        const lapsed = yield* newestTurn(agent);

        assert.ok(Result.isFailure(whileBuilding));
        assert.equal(queued, TURN_STATUS.QUEUED);
        assert.deepEqual(again, Result.succeed(TURN_HANDOVER.FAILED));
        assert.equal(lapsed.status, TURN_STATUS.FAILED);
        assert.ok(waited < TURN_DEADLINE.PICKUP_MS);

        const second = yield* sessions.open(yield* writtenLine(agent, "Try that again."));
        assert.ok(second.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        assert.ok(Result.isFailure(yield* delivered(second.sessionId)));
        built = true;

        assert.deepEqual(yield* delivered(second.sessionId), Result.succeed(TURN_HANDOVER.HANDED));
      }),
  );

  it.effect(
    "a video kept in storage reaches the sandbox by a presigned GET it fetches itself, never by upload or in a command's words, and one whose fetch fails is named to the agent as not passed",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();
        const { userId, agent } = yield* openAgent;
        const blobKey = "attachments/recording";
        const recording = new Uint8Array(5_000_000);

        yield* Effect.flatMap(BlobStore, (store) =>
          Effect.andThen(
            store.put(blobKey, recording, "video/mp4"),
            store.put("attachments/broken", recording, "video/mp4"),
          ),
        ).pipe(Effect.provide(blobs.layer));

        api.hooks.runExit = (args) => (args.some((arg) => arg.endsWith("broken.mp4")) ? 1 : 0);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), blobs.layer)),
        );

        const written = yield* writtenLine(agent, "Watch the recording.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Watch the recording." },
            {
              type: "file",
              mediaType: "video/mp4",
              filename: "recording.mp4",
              data: "",
              providerOptions: {
                [STORED_FILE_OPTION]: { blobKey, byteCount: recording.byteLength },
              },
            },
            {
              type: "file",
              mediaType: "video/mp4",
              filename: "broken.mp4",
              data: "",
              providerOptions: {
                [STORED_FILE_OPTION]: {
                  blobKey: "attachments/broken",
                  byteCount: recording.byteLength,
                },
              },
            },
          ],
        });

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.notEqual(handed, TURN_HANDOVER.FAILED);

        const fetched = api.runs.flatMap((run) =>
          run.args.some((arg) => arg.endsWith("recording.mp4")) ? [run] : [],
        );

        assert.equal(fetched.length, 1);
        const url = new URL(fetched[0]?.env.VESPIN_FETCH_URL ?? "");

        assert.deepEqual(
          [url.pathname, url.searchParams.get("operation")],
          [`/${blobKey}`, BLOB_STORE_OPERATION.PRESIGN_GET],
        );
        assert.ok(api.runs.every((run) => run.args.every((arg) => !arg.includes(url.host))));
        assert.ok(
          api.uploads.every((files) =>
            [...files.keys()].every((path) => !path.endsWith("recording.mp4")),
          ),
        );

        const read = (yield* Effect.flatMap(Database, (db) =>
          db.select({ text: runnerLine.text }).from(runnerLine),
        ))
          .map((row) => row.text)
          .join("\n");

        assert.deepEqual(
          [
            read.includes("[recording.mp4 (video/mp4, 5,000,000 bytes) was attached: it is at "),
            read.includes(
              "[broken.mp4 (video/mp4, 5,000,000 bytes) was attached, but it could not be passed to this machine]",
            ),
          ],
          [true, true],
        );
      }),
  );

  it.effect(
    "inline chat attachments on a cloud sandbox arrive via presigned GET, never hit writeFiles, leak no URL into args, and clean up their staged blobs",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();
        const { userId, agent } = yield* openAgent;
        const svg = "<svg xmlns='http://www.w3.org/2000/svg'></svg>";
        const report = "%PDF-1.7 inline report";
        const broken = "<svg>broken</svg>";

        api.hooks.runExit = (args) => (args.some((arg) => arg.endsWith("broken.svg")) ? 1 : 0);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), blobs.layer)),
        );

        const written = yield* writtenLine(agent, "Inspect the inline attachments.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Inspect the inline attachments." },
            {
              type: "image",
              mediaType: "image/svg+xml",
              image: Buffer.from(svg).toString("base64"),
            },
            {
              type: "file",
              mediaType: "application/pdf",
              filename: "report.pdf",
              data: Buffer.from(report).toString("base64"),
            },
            {
              type: "file",
              mediaType: "image/svg+xml",
              filename: "broken.svg",
              data: Buffer.from(broken).toString("base64"),
            },
          ],
        });

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        expect(handed).not.toBe(TURN_HANDOVER.FAILED);

        const fetches = api.runs.filter((run) => run.env.VESPIN_FETCH_URL !== undefined);
        expect(fetches).toHaveLength(3);

        for (const run of fetches) {
          const url = new URL(run.env.VESPIN_FETCH_URL ?? "");
          expect(url.pathname.startsWith("/sandbox-fetches/")).toBe(true);
          expect(url.searchParams.get("operation")).toBe(BLOB_STORE_OPERATION.PRESIGN_GET);
          expect(api.runs.every((each) => each.args.every((arg) => !arg.includes(url.host)))).toBe(
            true,
          );
          expect(api.runs.every((each) => each.args.every((arg) => !arg.includes(url.href)))).toBe(
            true,
          );
        }

        expect(
          api.uploads.every((files) =>
            [...files.keys()].every(
              (path) =>
                !path.endsWith("report.pdf") &&
                !path.endsWith("an-image") &&
                !path.endsWith("broken.svg"),
            ),
          ),
        ).toBe(true);
        expect(blobs.objects.size).toBe(0);

        const read = (yield* Effect.flatMap(Database, (db) =>
          db.select({ text: runnerLine.text }).from(runnerLine),
        ))
          .map((row) => row.text)
          .join("\n");

        expect(read).toContain(
          `[an image (image/svg+xml, ${svg.length} bytes) was attached: it is at `,
        );
        expect(read).toContain(
          `[report.pdf (application/pdf, ${report.length} bytes) was attached: it is at `,
        );
        expect(read).toContain(
          `[broken.svg (image/svg+xml, ${broken.length} bytes) was attached, but it could not be passed to this machine]`,
        );
      }),
  );

  it.effect(
    "a local Mac host without fetch-file still receives inline chat attachments over writeFiles without touching BlobStore",
    () =>
      Effect.gen(function* () {
        const { userId } = yield* openAgent;
        const blobs = memoryBlobStore();
        const task = yield* startTask(userId, { name: "Mac inline attachment" });
        const deviceId = randomUUID();
        yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: "mac-inline-key",
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Mac inline attachment\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.MAC_SIGN_IN,
          machine: AGENT_MACHINE.DEVICE,
          deviceId,
        });

        expect(Option.isSome(started)).toBe(true);

        if (Option.isNone(started)) return;
        const agent = started.value.agent;
        const onMac = runnerSandboxApi();

        const machines = agentMachinesLayer({
          run: () => assert.fail("a Mac's launch runs no sandbox checkout"),
        }).pipe(Layer.provide(onMac.layer));

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(machines),
          Effect.provide(Layer.merge(services(onMac), blobs.layer)),
        );

        const svg = "<svg xmlns='http://www.w3.org/2000/svg'></svg>";
        const written = yield* writtenLine(agent, "Inspect the diagram.");

        const opened = yield* deliveredOpen(sessions, {
          ...written,
          message: [
            { type: "text", text: "Inspect the diagram." },
            {
              type: "image",
              mediaType: "image/svg+xml",
              image: Buffer.from(svg).toString("base64"),
            },
          ],
        });

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const waiting = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
        expect(waiting.some((line) => line.kind === DEVICE_AGENT_LINE_KIND.FILES)).toBe(true);
        expect(blobs.objects.size).toBe(0);
      }),
  );

  it.effect(
    "when a configured BlobStore rejects staging an inline attachment, the message still reaches the cloud runner via writeFiles",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const blobs = memoryBlobStore();

        const failingStore = Layer.effect(
          BlobStore,
          Effect.map(BlobStore, (inner) => ({
            ...inner,
            put: (pathname: string) =>
              Effect.fail(
                new BlobStoreFailure({
                  operation: BLOB_STORE_OPERATION.PUT,
                  reason: BLOB_STORE_FAILURE.REQUEST,
                  pathnames: [pathname],
                }),
              ),
          })),
        ).pipe(Layer.provide(blobs.layer));

        const { userId, agent } = yield* openAgent;
        const report = "%PDF-1.7 fallback report";

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(Layer.merge(services(api), failingStore)),
        );

        const written = yield* writtenLine(agent, "Read the fallback report.");

        const opened = yield* sessions.open({
          ...written,
          message: [
            { type: "text", text: "Read the fallback report." },
            {
              type: "file",
              mediaType: "application/pdf",
              filename: "fallback.pdf",
              data: Buffer.from(report).toString("base64"),
            },
          ],
        });

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        expect(handed).not.toBe(TURN_HANDOVER.FAILED);

        const uploaded = api.uploads
          .flatMap((files) => [...files.entries()])
          .find(([path]) => path.endsWith("fallback.pdf"));

        expect(uploaded?.[1]).toBe(report);
      }),
  );

  it.effect(
    "a coding agent's first message reaches its runner in the turn's envelope, and its starter's command as the last block",
    () =>
      Effect.gen(function* () {
        const launchedOn = (text: string) =>
          Effect.gen(function* () {
            const api = runnerSandboxApi();
            const { userId, agent } = yield* openAgent;

            const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
              Effect.provide(services(api)),
            );

            const written = yield* memberLine(agent, text, userId);
            const opened = yield* deliveredOpen(sessions, written);
            assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
            const [launch] = api.commands;
            assert.ok(launch !== undefined);

            return (yield* sandboxLaunch(userId, launch)).blocks[0] ?? [];
          });

        const worded = (yield* launchedOn("Fix the invitations.")).at(-1) ?? "";
        assert.match(worded, /^<turn now="[^"]+" tz="[^"]+">\n {2}<event kind="member" sender="/u);
        assert.match(
          worded,
          /<message>Fix the invitations\.<\/message>\n {2}<\/event>\n<\/turn>$/u,
        );

        const commanded = yield* launchedOn("/compact");
        assert.equal(commanded.at(-1), "/compact");
        assert.match(commanded.at(-2) ?? "", /^<turn [\s\S]*<\/turn>$/u);
      }),
  );

  const gatheringManager = Effect.gen(function* () {
    const api = runnerSandboxApi();
    const blobs = memoryBlobStore();
    const { userId, agent } = yield* openAgent;
    yield* madeManagerInPlace(agent.id);
    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));
    const opened = yield* deliveredOpen(sessions, yield* writtenLine(agent, "Hello."));
    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    yield* runnerTook(agent.id);
    yield* Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: messages.awaitsTurnId })
        .where(eq(messages.conversationId, agent.conversationId)),
    );
    yield* openTurnsEnded(agent);
    const manager = Option.getOrThrow(yield* readAgent(agent.userId, agent.id));
    const published: { readonly turnId: string; readonly how: string }[] = [];

    const queue: TurnQueueService = {
      publish: ({ turnId }, how) =>
        Effect.sync(() => {
          published.push({ turnId, how });

          return TURN_SENT.SENT;
        }),
    };

    const steered = (line: Omit<SteerLine, "clientKey">) =>
      steerAgent(sessions, storeWriter({ tools: CODER_TOOL_SET }), agent.userId, manager, {
        ...line,
        clientKey: randomUUID(),
      }).pipe(
        Effect.provideService(TurnQueue, queue),
        Effect.provide(Layer.merge(services(api), blobs.layer)),
      );

    const reported = (from: Agent, text: string, attachments: SteerLine["attachments"] = []) =>
      steered({
        text,
        attachments,
        sender: agentLineSender(from),
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE, origins: [`origin of ${text}`] },
        gathers: true,
      });

    const launched = Effect.gen(function* () {
      const [launch] = api.commands;
      assert.ok(launch !== undefined);

      return yield* sandboxLaunch(agent.userId, launch);
    });

    const handed = Effect.map(launched, ({ texts }) => texts);

    const stored = Database.use((db) =>
      db
        .select({
          sender: messages.senderAgentId,
          awaits: messages.awaitsTurnId,
          metadata: messages.metadata,
          parts: messages.parts,
        })
        .from(messages)
        .where(
          and(eq(messages.conversationId, agent.conversationId), isNotNull(messages.senderAgentId)),
        )
        .orderBy(asc(messages.seq)),
    );

    return {
      manager,
      published,
      steered,
      reported,
      handed,
      wrapped: Effect.map(launched, ({ whole }) => whole),
      blocks: Effect.map(launched, (read) => read.blocks),
      stored,
      delivered: sessions
        .deliverTurn(opened.sessionId, agent.conversationId)
        .pipe(Effect.provide(blobs.layer)),
    };
  });

  it.effect(
    "agents' messages to an idle Manager gather behind one delayed delivery, then go to its runner together in order, each keeping its sender, origins, and picture",
    () =>
      Effect.gen(function* () {
        const { published, reported, handed, wrapped, stored, delivered } = yield* gatheringManager;
        const { agent: first } = yield* openAgent;
        const { agent: second } = yield* openAgent;
        const before = yield* handed;

        yield* reported(first, "The fix is up.");
        yield* reported(second, "The tests are red.", [
          { name: "red.png", mediaType: "image/png", data: ONE_PIXEL_PNG },
        ]);
        yield* reported(first, "The fix is merged.");

        const lines = yield* stored;
        const [turnId] = lines.map((line) => line.awaits);
        assert.deepEqual(yield* handed, before);
        assert.deepEqual(
          published.filter(({ how }) => how !== TURN_PUBLISH.GUARD),
          [{ turnId, how: TURN_PUBLISH.GATHERED }],
        );
        assert.deepEqual(
          lines.map(({ sender, awaits, metadata }) => ({ sender, awaits, metadata })),
          [
            [first.id, "The fix is up."],
            [second.id, "The tests are red."],
            [first.id, "The fix is merged."],
          ].map(([sender, text]) => ({
            sender,
            awaits: turnId,
            metadata: {
              channel: MESSAGE_CHANNEL.AGENT_MESSAGE,
              origins: [`origin of ${text}`],
            },
          })),
        );
        assert.equal(
          lines[1]?.parts.some((part) => part.type === "file"),
          true,
        );

        yield* delivered;
        const texts = (yield* handed).slice(before.length);
        const [picture] = texts.splice(2, 1);
        assert.match(picture ?? "", /^Image red\.png is attachment [0-9a-f-]{36}$/u);
        assert.deepEqual(texts, ["The fix is up.", "The tests are red.", "The fix is merged."]);

        const gathered = (yield* wrapped).slice(-3);
        assert.deepEqual(
          gathered.map((line) => [/<turn now=/u.test(line), line.match(/<event /gu)?.length]),
          [
            [true, 1],
            [false, 1],
            [false, 1],
          ],
          "the turn's time is written once",
        );

        yield* delivered;
        assert.equal((yield* handed).length, before.length + 4);
      }),
  );

  it.effect(
    "a member's message to a Manager gathering agents' messages goes at once behind them, and an agent's message after it waits no more",
    () =>
      Effect.gen(function* () {
        const { manager, published, steered, reported, handed, delivered } =
          yield* gatheringManager;

        const { agent: worker } = yield* openAgent;
        const before = yield* handed;

        yield* reported(worker, "The fix is up.");
        yield* steered({
          text: "Where does this stand?",
          sender: { kind: MESSAGE_SENDER.MEMBER, userId: manager.userId },
        });
        yield* reported(worker, "The fix is merged.");

        const texts = (yield* handed).slice(before.length);
        assert.equal(texts[0], "The fix is up.");
        assert.ok(texts.includes("Where does this stand?"), JSON.stringify(texts));
        assert.equal(texts.at(-1), "The fix is merged.");
        yield* delivered;
        assert.deepEqual((yield* handed).slice(before.length), texts);
        assert.equal(texts.filter((text) => text === "The fix is up.").length, 1);
        assert.equal(published.filter(({ how }) => how === TURN_PUBLISH.GATHERED).length, 1);
      }),
  );

  it.effect(
    "a member's command to a Manager stands last and alone, where Claude Code runs it, and an agent's stays words",
    () =>
      Effect.gen(function* () {
        const { manager, steered, reported, blocks, delivered } = yield* gatheringManager;
        const { agent: worker } = yield* openAgent;

        yield* steered({
          text: "/compact",
          sender: { kind: MESSAGE_SENDER.MEMBER, userId: manager.userId },
        });
        yield* reported(worker, "/compact");
        yield* delivered;

        const [asked = [], relayed = []] = (yield* blocks).slice(-2);
        assert.equal(asked.at(-1), "/compact");
        assert.match(asked.at(-2) ?? "", /<event kind="member" [\s\S]*<\/turn>$/u);
        assert.match(relayed.at(-1) ?? "", /<message>\/compact<\/message>\n {2}<\/event>$/u);
      }),
  );

  it.effect(
    "a message sent under Ask while a warm launch on full access holds the lease is never handed to that launch, and goes to one that asks",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const sequence = { next: 1 };
        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        api.idleStop();
        sequence.next = 2;
        const warmStart = heldAtStart(api);

        const warming = yield* Effect.forkChild(
          sessions.warm(opened.sessionId, agent.conversationId),
        );

        yield* warmStart.reached;
        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* warmStart.release;
        yield* Fiber.join(warming);
        const warm = api.commands[1];
        assert.ok(warm !== undefined);
        assert.equal((yield* launchConfig(warm, readClaudeCodeConfig)).permissionMode, undefined);
        assert.deepEqual((yield* sandboxLaunch(userId, warm)).texts, []);

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[2];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, ["Now the emails."]);
      }),
  );

  it.effect(
    "an agent's first launch, numbered as a line for any launch is, takes no message on full access once the agent asks, and its delivery comes again for a launch that asks",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: ANY_LAUNCH }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const start = heldAtStart(api);

        const delivering = yield* Effect.forkChild(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        yield* start.reached;
        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* start.release;
        const handover = yield* Fiber.join(delivering);
        const first = api.commands[0];
        assert.ok(first !== undefined);
        const config = yield* launchConfig(first, readClaudeCodeConfig);
        assert.deepEqual([config.firstSequence, config.permissionMode], [ANY_LAUNCH, undefined]);
        assert.deepEqual((yield* sandboxLaunch(userId, first)).texts, []);
        assert.equal(handover, TURN_HANDOVER.AWAITED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, [
          "Fix the invitations.",
          "Now the emails.",
        ]);
      }),
  );

  it.effect(
    "a message written for an idle runner on full access is never handed to it once the agent asks before it reads, and goes to a launch that asks",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        const sequence = { next: 1 };
        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        yield* settleRunnerLostTurns(
          writer,
          agent.conversationId,
          yield* Clock.currentTimeMillis,
          TURN_FAILURE.MODEL,
        );

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        yield* updateAgentPermissionModeCommitted(
          yield* memberDb(userId),
          agent.id,
          AGENT_PERMISSION_MODE.ASK,
        );
        const warm = api.commands[0];
        assert.ok(warm !== undefined);
        assert.deepEqual((yield* sandboxLaunch(userId, warm)).texts, []);
        sequence.next = 2;
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, ["Now the emails."]);
      }),
  );

  it.effect(
    "a message whose delivery was acknowledged for a launch on full access goes to a launch that asks once the agent asks before its runner reads",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        assert.equal(handed, TURN_HANDOVER.HANDED);
        const published: QueuedAgentTurn[] = [];

        const queue: TurnQueueService = {
          publish: (turn) =>
            Effect.sync(() => {
              published.push(turn);

              return TURN_SENT.SENT;
            }),
        };

        yield* changedAgent(yield* memberDb(userId), agent, {
          permissionMode: AGENT_PERMISSION_MODE.ASK,
        }).pipe(Effect.provideService(TurnQueue, queue));

        const first = api.commands[0];
        assert.ok(first !== undefined);
        assert.deepEqual((yield* sandboxLaunch(userId, first)).texts, []);
        assert.deepEqual(
          published.map((turn) => turn.conversationId),
          [agent.conversationId],
        );

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const asking = api.commands[1];
        assert.ok(asking !== undefined);

        assert.equal(
          (yield* launchConfig(asking, readClaudeCodeConfig)).permissionMode,
          PERMISSION_MODE.ASK,
        );
        assert.deepEqual((yield* sandboxLaunch(userId, asking)).texts, ["Fix the invitations."]);
      }),
  );

  it.effect(
    "a launch the plan limit refuses waits out its workspace's live seed builder across every round, stays queued while the builder cannot be read, and fails at once without one",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ machines: 1 });
        const { userId, agent } = yield* openAgent;

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const machineMade = (label: string) =>
          Effect.flatMap(Sandbox, (sandbox) =>
            sandbox.create({ label, from: { blank: true }, tags: {}, env: {} }),
          ).pipe(Effect.provide(api.sandboxLayer));

        const builder = yield* machineMade(mintedSeedBuilderName());

        const inSecondRound = Duration.sum(DRIVE_BUILD_BOUNDS.ROUND_LIMIT, Duration.hours(1));

        const startedAt = new Date(
          (yield* Clock.currentTimeMillis) - Duration.toMillis(inSecondRound),
        );

        yield* recordSandboxOwner({
          sandboxName: builder.name,
          organizationId: agent.organizationId,
          agentId: null,
          userId: null,
          createdAt: startedAt,
        });

        const opened = yield* sessions.open(yield* writtenLine(agent, "Push a branch."));
        assert.equal(opened.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

        const queuedTurn = Effect.flatMap(Database, (db) =>
          db
            .select({ status: turns.status, leaseUntil: turns.leaseUntil })
            .from(turns)
            .where(eq(turns.conversationId, agent.conversationId)),
        );

        api.unreadable.add(builder.name);

        const unread = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const [heldUnread] = yield* queuedTurn;

        assert.ok(Result.isFailure(unread) && unread.failure instanceof SandboxUnavailable);
        assert.match(unread.failure.message, /seed builder could not be read/u);
        assert.equal(heldUnread?.status, TURN_STATUS.QUEUED);

        api.unreadable.delete(builder.name);

        const waited = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        const [queued] = yield* queuedTurn;

        assert.ok(Result.isFailure(waited) && waited.failure instanceof SandboxUnavailable);
        assert.match(waited.failure.message, /the workspace's seed is still building/u);
        assert.deepEqual(queued, {
          status: TURN_STATUS.QUEUED,
          leaseUntil: new Date(
            startedAt.getTime() +
              Duration.toMillis(
                Duration.times(DRIVE_BUILD_BOUNDS.ROUND_LIMIT, DRIVE_BUILD_BOUNDS.ROUNDS),
              ),
          ),
        });

        yield* Effect.flatMap(Sandbox, (sandbox) => sandbox.delete(builder.name)).pipe(
          Effect.provide(api.sandboxLayer),
        );
        yield* machineMade("someone-elses-machine");

        const refused = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        assert.equal(refused, TURN_HANDOVER.FAILED);
        assert.equal((yield* newestTurn(agent)).status, TURN_STATUS.FAILED);
        assert.match((yield* newestFailureDetail(agent)) ?? "", /plan limit/u);
      }),
  );

  it.effect(
    "a host VM agent's queued turn whose Mac goes offline before its launch waits, and launches once the Mac is back",
    () =>
      Effect.gen(function* () {
        const { userId, agent, sessions, mac, onHost, github } = yield* repositoryAgent(
          runnerSandboxApi(),
          relayInstallation(),
          true,
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Check the relay."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* TestClock.adjust(Duration.millis(MAC_PRESENCE.FRESH_MS + 1));

        const handover = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const { deviceId } = agent;
        assert.ok(deviceId != null);
        const waiting = yield* turnsWaitingOnDevice(userId, deviceId);

        const reached = Layer.succeed(NativeAgentSessions, {
          sessions: (_runtime, account) =>
            account === userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
        });

        yield* onHost(
          Effect.gen(function* () {
            yield* hostWriteCarriedOn(
              routedSessions,
              userId,
              deviceId,
              () => Effect.void,
              beatDevice(yield* deviceDb(userId, deviceId)),
            );
            yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                reached,
                github,
                Layer.succeed(TurnQueue, { publish: () => Effect.succeed(TURN_SENT.SENT) }),
              ),
            ),
          ),
        );

        const launches = mac.seen
          .map(requestOf)
          .filter((request) => request.kind === SANDBOX_REQUEST_KIND.START_COMMAND);

        expect(handover).toBe(TURN_HANDOVER.WAITING);
        expect(waiting).toHaveLength(1);
        expect(yield* turnsWaitingOnDevice(userId, deviceId)).toEqual([]);
        expect(launches).toHaveLength(1);
        expect(yield* newestTurn(agent)).toMatchObject({ status: TURN_STATUS.QUEUED });
      }),
  );

  it.effect(
    "sending to a host VM agent whose Mac is offline fails as device away without reporting an error",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();

        const { agent, sessions, onHost } = yield* repositoryAgent(api, relayInstallation(), true);

        const opened = yield* onHost(
          deliveredOpen(sessions, yield* writtenLine(agent, "Check the relay.")),
        );

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        yield* TestClock.adjust(Duration.millis(MAC_PRESENCE.FRESH_MS + 1));

        const reported: string[] = [];

        const recorder = ErrorReporter.make(({ cause }) => {
          reported.push(String(cause));
        });

        const sent = yield* sessions
          .send(opened.sessionId, yield* writtenLine(agent, "Still there?"))
          .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder])));

        expect(sent).toMatchObject({
          outcome: SESSION_SEND_OUTCOME.FAILED,
          runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY,
        });
        expect(reported).toEqual([]);
      }),
  );

  it.effect(
    "a message with an attached file sent while a put-away snapshot holds the lease is accepted and delivered with its file on the next launch",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdle;
        const reached = yield* Deferred.make<void>();
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);

        const putAway = yield* sandboxStoppedIfUnheld({
          userId: agent.userId,
          agentId: agent.id,
          sessionId,
        }).pipe(
          Effect.provide(snapshotsSlowly(reached)),
          Effect.provide(provided),
          Effect.forkChild,
        );

        yield* Deferred.await(reached);

        const sessions = yield* sessionsFor(agent.userId, { next: 2 }).pipe(
          Effect.provide(services(api)),
        );

        const report = "%PDF-1.4\nquarterly";
        const written = yield* writtenLine(agent, "Read the report.");
        const reported: string[] = [];

        const recorder = ErrorReporter.make(({ cause }) => {
          reported.push(String(cause));
        });

        const sending = yield* Effect.forkChild(
          sessions
            .send(sessionId, {
              ...written,
              message: [
                { type: "text", text: "Read the report." },
                {
                  type: "file",
                  mediaType: "application/pdf",
                  filename: "report.pdf",
                  data: Buffer.from(report).toString("base64"),
                },
              ],
            })
            .pipe(Effect.provideService(ErrorReporter.CurrentErrorReporters, new Set([recorder]))),
        );

        yield* TestClock.adjust(Duration.sum(SLOW_SNAPSHOT, Duration.seconds(1)));

        const [stopped, sent] = yield* Effect.all([Fiber.join(putAway), Fiber.join(sending)]);
        expect(stopped).toBe(true);
        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        expect(reported).toEqual([]);

        yield* sessions.deliverTurn(sessionId, agent.conversationId);
        const resumed = api.commands[1];
        expect(resumed).toBeDefined();

        if (resumed === undefined) return;

        const uploaded = api.uploads
          .flatMap((files) => [...files.entries()])
          .find(([path]) => path.endsWith("/2-report.pdf"));

        expect(uploaded?.[1]).toBe(report);
        expect((yield* sandboxLaunch(agent.userId, resumed)).texts[0]).toContain(
          "Read the report.",
        );
      }),
  );

  const handedWords = (agent: Agent) =>
    Effect.gen(function* () {
      const rows = yield* Database.use((db) =>
        db
          .select({ text: runnerLine.text })
          .from(runnerLine)
          .where(eq(runnerLine.agentId, agent.id))
          .orderBy(asc(runnerLine.seq)),
      );

      return pulledInputLines(rows.map((row) => row.text)).flatMap((line) =>
        line.type === INPUT_LINE.MESSAGE
          ? [
              line.content
                .flatMap((block) => (block.type === "text" ? [block.text] : []))
                .join("\n"),
            ]
          : [],
      );
    });

  it.effect(
    "a pinned memory a cloud session's prompt left out, as when its read failed, is handed on the second turn alone, since the first line is queued before the prompt is built",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi();
        const { userId, agent } = yield* openAgent;
        yield* rememberMemory(
          yield* memberDb(userId),
          agent.organizationId,
          "Use pnpm, never npm.",
          undefined,
          undefined,
          WORKSPACE_MEMORIES,
          undefined,
          true,
        );
        const told = "Pinned memories changed: + Use pnpm, never npm.";

        const sessions = yield* sessionsFor(userId, { next: 0 }, () =>
          Effect.succeed({
            text: INSTRUCTIONS,
            held: { rules: [], workingStyle: WORKING_STYLE_DEFAULT },
          }),
        ).pipe(Effect.provide(services(api)));

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

        const sentNext = (words: string) =>
          Effect.gen(function* () {
            yield* runnerTook(agent.id);
            yield* openTurnsEnded(agent);
            const line = yield* writtenLine(agent, words);

            return (yield* sessions.send(opened.sessionId, line)).outcome;
          });

        expect(yield* sentNext("Now the emails.")).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        expect(yield* sentNext("And the reminders.")).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const handed = yield* handedWords(agent);

        expect(handed.map((words) => words.split(told).length - 1)).toEqual([0, 1, 0]);
      }),
  );

  it.effect(
    "sending to a cloud session while its sandbox provider is unavailable queues the line for delivery and still retires another agent's session",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdle;
        const other = yield* openAgent;

        expect(
          yield* sandboxStoppedIfUnheld({
            userId: agent.userId,
            agentId: agent.id,
            sessionId,
          }).pipe(Effect.provide(api.layer)),
        ).toBe(true);

        const unavailable = Effect.fail(
          new SandboxUnavailable({ retryable: true, detail: "GET /v1/machines returned 502" }),
        );

        const flaky = registrySlowed((sandbox) => ({
          ...sandbox,
          get: () => unavailable,
        })).pipe(Layer.provide(api.layer));

        const degraded = Layer.merge(api.layer, flaky);

        const sessions = yield* sessionsFor(agent.userId, { next: 2 }).pipe(
          Effect.provide(services(api, degraded)),
        );

        const otherSessions = yield* sessionsFor(other.userId, { next: 0 }).pipe(
          Effect.provide(services(api, degraded)),
        );

        const sent = yield* sessions.send(
          sessionId,
          yield* writtenLine(agent, "Ship the fix while the sandbox API is degraded."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const lease = yield* agentRunnerLease(agent.id, CODER.RUNNER_LEASE.HOLD);
        expect(yield* lease.acquire()).toBe(true);

        const sentWhileBusy = yield* sessions.send(
          sessionId,
          yield* writtenLine(agent, "Second message while lease is held."),
        );

        expect(sentWhileBusy.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        const wrongAgent = yield* otherSessions.send(
          sessionId,
          yield* writtenLine(other.agent, "Not my session."),
        );

        expect(wrongAgent).toEqual({ outcome: SESSION_SEND_OUTCOME.RETIRED });

        yield* lease.release;

        const recovered = yield* sessionsFor(agent.userId, { next: 2 }).pipe(
          Effect.provide(services(api)),
        );

        yield* recovered.deliverTurn(sessionId, agent.conversationId);

        const resumed = api.commands[1];
        expect(resumed).toBeDefined();

        if (resumed === undefined) return;
        const launched = yield* sandboxLaunch(agent.userId, resumed);

        expect(launched.texts.some((text) => text.includes("Ship the fix"))).toBe(true);
        expect(launched.texts.some((text) => text.includes("Second message"))).toBe(true);
      }),
  );
});
