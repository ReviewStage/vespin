import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import {
  agentBootOf,
  beginAgentBoot,
  failAgentBoot,
  rebootAgent,
} from "@repo/database/models/agent-boot-store";
import { forgetAgentRunnerRecord } from "@repo/database/models/agent-runner-record";
import {
  pausedAgentSandboxesUnused,
  recordAgentSandboxBooting,
} from "@repo/database/models/agent-sandboxes";
import { type Agent, readAgentRouting, runnerLaunchOf } from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { SESSION_CLAIM } from "@repo/database/models/session-claims";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_STATE, agentSandboxTable } from "@repo/database/schemas/agent-sandbox";
import { turns } from "@repo/database/schemas/storage";
import { BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
import { PROVIDER_KEY_STATUS } from "@repo/features/provider-key-wire";
import {
  SANDBOX_STATUS,
  SandboxEnding,
  type SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import {
  MEMORY_SNAPSHOT_STATUS,
  type MemorySnapshotStatus,
  memorySandboxEntry,
} from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { and, asc, eq } from "drizzle-orm";
import {
  Clock,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Logger,
  Option,
  Result,
} from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { TURN_STATUS } from "../../core.js";
import { DUE_CHECK_OUTCOME } from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import { keptAfterResponse } from "../../http/after-response.js";
import {
  deliveredOpen,
  idledAndReleased,
  newestFailureDetail,
  newestTurn,
  onTwoProviders,
  openAgent,
  openedIdleOn,
  openTurnsEnded,
  placedOn,
  RING,
  registrySlowed,
  SLOW_SNAPSHOT,
  SUITE,
  savePlanSealedWith,
  services,
  sessionsFor,
  snapshotsSlowly,
  writtenLine,
} from "../../testing/claude-code-sessions-rig.js";
import { sandboxLaunch } from "../../testing/runner-rig.js";
import {
  launchRead,
  readClaudeCodeConfig,
  runnerSandboxApi,
  runnerTook,
} from "../../testing/runner-sandbox-fake.js";
import { dueSandboxesChecked } from "../../testing/sandbox-due-checks.js";
import { openAgentSandbox, putAwaySnapshotOf } from "../agent-sandbox-open.js";
import {
  MACHINE_UP,
  PLAN_REFUSAL,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { CODER } from "./bounds.js";
import { reconciledBeforeWrite } from "./reconcile.js";
import { FIRST_BOOT_ATTEMPT } from "./runner-failure.js";
import { holdingRunner } from "./runner-lease.js";
import { runnerIdled, sandboxStoppedIfUnheld } from "./runner-sessions.js";
import { TURN_HANDOVER } from "./runtime-sessions.js";

const limitReached = (userId: string, resetsAt: number) =>
  Database.use((db) =>
    db
      .update(accountProviderKey)
      .set({ status: PROVIDER_KEY_STATUS.LIMIT_REACHED, limitResetsAt: new Date(resetsAt) })
      .where(eq(accountProviderKey.userId, userId)),
  );

it.layer(SUITE)("a coding agent's paused sandbox on Claude Code", (it) => {
  it.effect(
    "an idle runner on a sandbox whose pause keeps its memory is frozen with its sandbox, and the next message wakes it rather than launching another",
    () =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);
        const bearer = Option.getOrThrow(yield* readAgentRouting(userId, agent.id)).runnerTokenHash;

        const idled = yield* runnerIdled({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 1,
        }).pipe(Effect.provide(services(placed, sandboxes)));

        const atIdle = {
          idled,
          statuses: placed.sandboxes.map((each) => each.status),
          alive: placed.commands.map((command) => command.exitCode === null),
          bearer: Option.getOrThrow(yield* readAgentRouting(userId, agent.id)).runnerTokenHash,
        };

        yield* TestClock.adjust(Duration.hours(2));

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const [runner] = placed.commands;
        assert.ok(runner !== undefined);
        const { config } = yield* launchRead(runner, readClaudeCodeConfig);

        assert.notEqual(bearer, null);
        assert.deepEqual(atIdle, {
          idled: true,
          statuses: [SANDBOX_STATUS.STOPPED],
          alive: [true],
          bearer,
        });
        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.deepEqual(
          placed.sandboxes.map((each) => each.status),
          [SANDBOX_STATUS.RUNNING],
        );
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode === null),
          [true],
        );
        assert.ok((config.warmForMs ?? 0) > Duration.toMillis(Duration.hours(24)));
      }),
  );

  it.effect(
    "the sandboxes of a first launch that failed are paused by their own checks, never under a retry, whose launch waits for a pause under way and opens beside them",
    () =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, snapshotKeepsSource: true });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, placed.memory, true),
          pausedSavedAfter: Duration.days(1),
        });

        const provided = services(placed, sandboxes);
        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.INSTABOX);
        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(provided));

        const now = Effect.map(Clock.currentTimeMillis, (at) => new Date(at));

        const launched = (attempt: number) =>
          Effect.gen(function* () {
            const boot = yield* sessions.boot(agent.conversationId, attempt);
            assert.ok(boot.outcome === SESSION_SEND_OUTCOME.ACCEPTED);

            return yield* Effect.forkChild(boot.up);
          });

        const settled = <A, E>(launch: Fiber.Fiber<A, E>) =>
          Effect.gen(function* () {
            while (launch.pollUnsafe() === undefined) {
              yield* TestClock.adjust(Duration.seconds(1));
              yield* agentBootOf(agent.id);
            }

            return yield* Fiber.join(launch);
          });

        const launchFailed = (attempt: number) =>
          Effect.gen(function* () {
            const failure = yield* settled(yield* launched(attempt));
            assert.equal(failure, BOOT_FAILURE.MACHINE_UNAVAILABLE);
            yield* failAgentBoot(agent.id, failure, yield* now, attempt);
            yield* TestClock.adjust(Duration.seconds(1));
          });

        placed.failStart.remaining = Number.MAX_SAFE_INTEGER;
        yield* beginAgentBoot(agent.id, yield* now, undefined);
        yield* launchFailed(FIRST_BOOT_ATTEMPT);
        const { attempt } = Option.getOrThrow(yield* rebootAgent(agent.id, yield* now));
        yield* launchFailed(attempt);
        placed.failStart.remaining = 0;

        const statuses = () => placed.sandboxes.map((each) => each.status);
        const phase = Effect.map(agentBootOf(agent.id), (boot) => Option.getOrThrow(boot).phase);
        const [first, second] = placed.sandboxes.map((each) => each.name);
        assert.ok(first !== undefined && second !== undefined);
        const failed = { phase: yield* phase, statuses: statuses() };
        yield* TestClock.adjust(Duration.minutes(2));

        const checked = (name: string) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            DUE_CHECK_HANDLERS[DUE_CHECK_KIND.SANDBOX_IDLE].handle(name, at),
          ).pipe(
            Effect.map(({ outcome }) => outcome),
            Effect.provide(noNetwork),
          );

        yield* rebootAgent(agent.id, yield* now);
        const retriedBefore = yield* checked(first).pipe(Effect.provide(provided));
        const heldUp = statuses();
        yield* failAgentBoot(agent.id, BOOT_FAILURE.NO_RESPONSE, yield* now);
        const once = yield* checked(first).pipe(Effect.provide(provided));
        const again = yield* checked(first).pipe(Effect.provide(provided));

        const pausing = yield* Deferred.make<void>();

        const slowly = registrySlowed((api) => ({
          ...api,
          pause: (place) =>
            Deferred.succeed(pausing, undefined).pipe(
              Effect.andThen(Effect.sleep(Duration.seconds(5))),
              Effect.andThen(api.pause(place)),
            ),
        }));

        const pause = yield* Effect.forkChild(
          checked(second).pipe(Effect.provide(slowly), Effect.provide(provided)),
        );

        yield* Deferred.await(pausing);

        const rebooted = Option.getOrThrow(yield* rebootAgent(agent.id, yield* now));
        const launch = yield* launched(rebooted.attempt);
        yield* TestClock.adjust(Duration.seconds(1));
        const whilePausing = statuses();

        const up = yield* settled(launch);
        const raced = yield* Fiber.join(pause);
        const third = placed.sandboxes.at(-1)?.name;
        assert.ok(third !== undefined);
        yield* TestClock.adjust(Duration.minutes(2));
        const underRetry = yield* checked(third).pipe(Effect.provide(provided));

        const { RUNNING, STOPPED } = SANDBOX_STATUS;
        const { ACTED, MOVED, SETTLED } = DUE_CHECK_OUTCOME;
        assert.deepEqual(
          { failed, retriedBefore, heldUp, once, again, whilePausing, raced, up, underRetry },
          {
            failed: { phase: BOOT_PHASE.FAILED, statuses: [RUNNING, RUNNING] },
            retriedBefore: MOVED,
            heldUp: [RUNNING, RUNNING],
            once: ACTED,
            again: SETTLED,
            whilePausing: [STOPPED, RUNNING],
            raced: ACTED,
            up: MACHINE_UP.READY,
            underRetry: MOVED,
          },
        );
        assert.deepEqual(statuses(), [STOPPED, STOPPED, RUNNING]);
      }),
  );

  const TEMP_RUN = {
    PACKED: "temp-packed",
    THAWED: "temp-thawed",
    UNPACKED: "temp-unpacked",
  } as const;

  const pausedADay = Effect.gen(function* () {
    yield* Database.use((db) =>
      db
        .update(agentSandboxTable)
        .set({ state: AGENT_SANDBOX_STATE.RELEASED })
        .where(eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE)),
    );

    const placed = runnerSandboxApi({
      pauses: true,
      pauseKeepsMemory: true,
      snapshotKeepsSource: true,
      snapshotsPending: true,
    });

    const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
      ...memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, placed.memory, true),
      pausedSavedAfter: Duration.days(1),
      sessionOf: (_instance, info) => String(info.createdAt.getTime()),
    });

    const { userId, agent } = yield* openAgent;
    yield* placedOn(agent.id, SANDBOX_PROVIDER.INSTABOX);

    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
      Effect.provide(services(placed, sandboxes)),
    );

    const opened = yield* deliveredOpen(
      sessions,
      yield* writtenLine(agent, "Fix the invitations."),
    );

    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    const { sessionId } = opened;
    yield* runnerTook(agent.id);
    yield* openTurnsEnded(agent);

    yield* runnerIdled({
      target: { userId, conversationId: agent.conversationId },
      sessionId,
      sequence: 1,
    }).pipe(Effect.provide(services(placed, sandboxes)));

    const sweptOver = (slowed: ReturnType<typeof registrySlowed>) =>
      Effect.gen(function* () {
        const after = keptAfterResponse();
        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(slowed),
          Effect.provide(Layer.merge(services(placed, sandboxes), after.layer)),
        );
      });

    const swept = sweptOver(registrySlowed((api) => api));

    const openedOver = (slowed: ReturnType<typeof registrySlowed>) =>
      openAgentSandbox({
        sessionId,
        agentId: agent.id,
        tags: {},
        vcpus: undefined,
        provider: undefined,
      }).pipe(Effect.provide(slowed), Effect.provide(services(placed, sandboxes)));

    const openedElsewhere = openedOver(registrySlowed((api) => api));

    const messaged = Effect.gen(function* () {
      const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
      yield* sessions.deliverTurn(sessionId, agent.conversationId);
    });

    const messagedRefused = Effect.gen(function* () {
      const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

      yield* Database.use((db) =>
        db.update(agentTable).set({ model: "unknown" }).where(eq(agentTable.id, agent.id)),
      );

      return yield* sessions.deliverTurn(sessionId, agent.conversationId);
    });

    const messagedAgain = Effect.gen(function* () {
      const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);

      return yield* sessions.deliverTurn(sessionId, agent.conversationId);
    });

    const snapshotNow = (status: MemorySnapshotStatus) =>
      Effect.sync(() => {
        const taken = placed.memory.state.snapshots.at(-1);
        assert.ok(taken !== undefined);
        taken.status = status;

        return taken.id;
      });

    const standing = () =>
      placed.sandboxes.map(({ deleted, status }) => (deleted ? "gone" : status));

    const leftAtUnseal: number[] = [];

    placed.hooks.runExit = (args) => {
      if (args.includes("credentials-unsealed")) {
        const { snapshots } = placed.memory.state;
        leftAtUnseal.push(snapshots.filter(({ id }) => !placed.goneSnapshots.has(id)).length);
      }

      return 0;
    };

    const alive = () =>
      placed.memory.state.commands
        .filter((command) => command.detached && command.exit === null)
        .map((command) => command.name);

    const tempRuns = () =>
      placed.runs.flatMap(({ args }) =>
        Object.values(TEMP_RUN).filter((mark) => args.includes(mark)),
      );

    yield* TestClock.adjust(Duration.hours(23));
    yield* swept;
    assert.deepEqual([standing(), tempRuns()], [[SANDBOX_STATUS.STOPPED], []]);
    yield* TestClock.adjust(Duration.hours(2));

    return {
      userId,
      agent,
      sessionId,
      placed,
      sandboxes,
      swept,
      sweptOver,
      openedOver,
      openedElsewhere,
      leftAtUnseal,
      messaged,
      messagedRefused,
      messagedAgain,
      redelivered: sessions.deliverTurn(sessionId, agent.conversationId),
      warmed: sessions.warm(sessionId, agent.conversationId),
      snapshotNow,
      standing,
      alive,
      tempRuns,
    };
  });

  it.effect(
    "a sandbox paused a day is saved, deleted once its snapshot is ready, and made again from it for the next message, and its release deletes the snapshot",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;
        const whileSaving = at.standing();
        const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* at.swept;
        const onceSaved = { standing: at.standing(), alive: at.alive() };

        yield* at.messaged;

        assert.deepEqual(
          {
            whileSaving,
            onceSaved,
            restored: at.standing(),
            from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
            alive: at.alive(),
            tempRuns: at.tempRuns(),
          },
          {
            whileSaving: [SANDBOX_STATUS.RUNNING],
            onceSaved: { standing: ["gone"], alive: [] },
            restored: ["gone", SANDBOX_STATUS.RUNNING],
            from: saved,
            alive: [at.placed.sandboxes.at(-1)?.name],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.UNPACKED],
          },
        );

        yield* idledAndReleased(at.agent).pipe(Effect.provide(at.sandboxes));
        assert.deepEqual(at.standing(), ["gone", "gone"]);
        assert.ok(at.placed.goneSnapshots.has(saved));
      }),
  );

  it.effect(
    "a sandbox left marked as booting by a dead launch is paused, saved, deleted, and restored, and one whose launch is under way is neither paused nor saved",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.openedElsewhere;
        const name = at.placed.sandboxes[0]?.name;
        assert.ok(name !== undefined);
        const launchedAt = new Date(yield* Clock.currentTimeMillis);
        yield* recordAgentSandboxBooting(at.agent.id, name, launchedAt);

        yield* TestClock.adjust(Duration.minutes(30));
        yield* at.swept;
        const launching = at.standing();
        yield* TestClock.adjust(Duration.minutes(31));
        yield* at.swept;
        const stale = at.standing();

        yield* TestClock.adjust(Duration.hours(25));
        const wokenAt = new Date(yield* Clock.currentTimeMillis);
        yield* recordAgentSandboxBooting(at.agent.id, name, wokenAt);
        yield* at.swept;
        const packedWhileLaunching = at.tempRuns();

        yield* recordAgentSandboxBooting(at.agent.id, name, launchedAt);
        yield* at.swept;
        yield* TestClock.adjust(Duration.minutes(7));
        const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* at.swept;
        const onceSaved = at.standing();
        yield* at.messaged;

        assert.deepEqual(
          {
            launching,
            stale,
            packedWhileLaunching,
            onceSaved,
            restored: at.standing(),
            from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
            tempRuns: at.tempRuns(),
          },
          {
            launching: [SANDBOX_STATUS.RUNNING],
            stale: [SANDBOX_STATUS.STOPPED],
            packedWhileLaunching: [],
            onceSaved: ["gone"],
            restored: ["gone", SANDBOX_STATUS.RUNNING],
            from: saved,
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.UNPACKED],
          },
        );
      }),
  );

  it.effect.each([
    { place: "a paused sandbox whose runner is gone", saved: false },
    { place: "a saved sandbox", saved: true },
  ])(
    "a turn held to its plan's reset leaves $place as it was, as does a warm call, and wakes it after the reset",
    ({ saved }) =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const name = at.placed.sandboxes[0]?.name;
        assert.ok(name !== undefined);

        if (saved) {
          yield* at.swept;
          yield* TestClock.adjust(Duration.minutes(7));
          yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
          yield* at.swept;
        } else {
          yield* forgetAgentRunnerRecord(at.userId, at.sessionId, name);
        }

        const idle = at.standing();
        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(3));
        yield* limitReached(at.userId, resetsAt);

        const handed = yield* at.messagedAgain;
        const refused = at.standing();
        yield* at.warmed;
        const warmed = at.standing();

        yield* TestClock.adjust(Duration.hours(4));
        yield* at.redelivered;

        assert.deepEqual(
          { idle, handed, refused, warmed, after: at.standing().at(-1) },
          {
            idle: [saved ? "gone" : SANDBOX_STATUS.STOPPED],
            handed: TURN_HANDOVER.WAITING,
            refused: idle,
            warmed: idle,
            after: SANDBOX_STATUS.RUNNING,
          },
        );
      }),
  );

  it.effect(
    "a sandbox woken for a launch its model refuses is not left marked as booting, and is paused again",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;

        const name = at.placed.sandboxes[0]?.name;
        assert.ok(name !== undefined);
        yield* forgetAgentRunnerRecord(at.agent.userId, at.sessionId, name);

        const handed = yield* at.messagedRefused;

        const [row] = yield* Database.use((db) =>
          db
            .select({ bootingSince: agentSandboxTable.bootingSince })
            .from(agentSandboxTable)
            .where(eq(agentSandboxTable.sandboxName, name)),
        );

        const woken = at.standing();
        yield* TestClock.adjust(Duration.minutes(10));
        yield* at.swept;

        assert.deepEqual(
          { handed, row, woken, after: at.standing() },
          {
            handed: TURN_HANDOVER.FAILED,
            row: { bootingSince: null },
            woken: [SANDBOX_STATUS.RUNNING],
            after: [SANDBOX_STATUS.STOPPED],
          },
        );
      }),
  );

  it.effect(
    "an agent messaged while its paused sandbox is being saved runs on that sandbox, which no later sweep deletes",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* at.messaged;
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;

        assert.deepEqual(
          { standing: at.standing(), alive: at.alive(), tempRuns: at.tempRuns() },
          {
            standing: [SANDBOX_STATUS.RUNNING],
            alive: [at.placed.sandboxes[0]?.name],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect.each([
    { recorded: "is recorded", refused: false },
    { recorded: "could not be recorded", refused: true },
  ])(
    "an open during a save deletes the snapshot, whose id $recorded, before any credential can be written",
    ({ refused }) =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const sql = yield* SqlClient.SqlClient;

        if (refused) {
          yield* sql`create function refuse_id() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`;
          yield* sql`create trigger refuse_id before update on agent_session_sandbox for each row when (new.taking_snapshot_id is not null) execute function refuse_id()`;
        }

        yield* at.swept;

        if (refused) yield* sql`drop function refuse_id cascade`;

        const refusing = registrySlowed((api) => ({
          ...api,
          deleteSnapshot: () => Effect.fail(new SandboxUnavailable({ detail: "not deleted" })),
        }));

        const failure = yield* Effect.flip(at.openedOver(refusing));
        assert.ok(failure instanceof SandboxUnavailable && failure.retryable === true);
        const whileKept = [...at.leftAtUnseal];
        yield* at.openedElsewhere;

        assert.deepEqual(
          { whileKept, once: at.leftAtUnseal, standing: at.standing(), tempRuns: at.tempRuns() },
          {
            whileKept: [],
            once: [0, 0],
            standing: [SANDBOX_STATUS.RUNNING],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect(
    "an open that can never delete a save's snapshot works once the snapshot has finished",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;

        const refusing = registrySlowed((api) => ({
          ...api,
          deleteSnapshot: () => Effect.fail(new SandboxUnavailable({ detail: "not deleted" })),
        }));

        yield* at.swept;
        yield* Effect.flip(at.openedOver(refusing));
        const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.sweptOver(refusing);
        yield* at.openedOver(refusing);

        assert.deepEqual(
          {
            standing: at.standing(),
            from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
          },
          { standing: ["gone", SANDBOX_STATUS.RUNNING], from: saved },
        );
      }),
  );

  it.effect("an open of a sandbox that failed during its save waits for the snapshot", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      yield* at.swept;
      const [source] = at.placed.memory.state.sandboxes.values();
      assert.ok(source !== undefined);
      source.failed = true;
      const whilePending = yield* Effect.flip(at.openedElsewhere);
      const saved = yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
      yield* at.openedElsewhere;

      assert.ok(whilePending instanceof SandboxEnding);
      assert.deepEqual(
        {
          standing: at.standing(),
          from: at.placed.sandboxes.map((each) => each.sourceSnapshotId).at(-1),
        },
        { standing: ["gone", SANDBOX_STATUS.RUNNING], from: saved },
      );
    }),
  );

  it.effect("a sandbox whose sudo log cannot be cleared is not saved", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      at.placed.hooks.runExit = (args) => (args.includes("sudo-log-cleared") ? 1 : 0);
      yield* at.swept;
      assert.deepEqual(at.placed.memory.state.snapshots, []);
    }),
  );

  it.effect(
    "a snapshot still being made after half an hour is deleted before its sandbox's seal is lifted",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* TestClock.adjust(Duration.minutes(31));
        yield* at.swept;

        assert.deepEqual(
          { left: at.leftAtUnseal, standing: at.standing() },
          { left: [0, 0], standing: [SANDBOX_STATUS.STOPPED] },
        );
      }),
  );

  it.effect(
    "a message whose paused sandbox is being snapshotted for a fork stays queued past one delivery's wait, and the next delivery hands it over",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdleOn({
          pauses: true,
          snapshotKeepsSource: true,
          snapshotsPending: true,
        });

        const sessions = yield* sessionsFor(agent.userId, { next: 2 }).pipe(
          Effect.provide(services(api)),
        );

        const clockMovedUntil = (done: () => boolean) =>
          Effect.gen(function* () {
            while (!done()) {
              yield* TestClock.adjust(Duration.seconds(1));
              yield* TestClock.withLive(Effect.sleep(Duration.millis(5)));
            }
          });

        yield* sandboxStoppedIfUnheld({
          userId: agent.userId,
          agentId: agent.id,
          sessionId,
        }).pipe(Effect.provide(services(api)));
        const paused = api.sandboxes.map((each) => each.status);

        const fork = yield* Effect.forkChild(
          putAwaySnapshotOf(sessionId).pipe(Effect.provide(services(api))),
        );

        const { snapshots } = api.memory.state;
        yield* clockMovedUntil(() => snapshots.length > 0);
        yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));

        const delivery = yield* Effect.forkChild(
          Effect.result(sessions.deliverTurn(sessionId, agent.conversationId)),
        );

        yield* clockMovedUntil(() => delivery.pollUnsafe() !== undefined);
        const whileTaking = yield* Fiber.join(delivery);
        const turnWhileTaking = (yield* newestTurn(agent)).status;

        const [taken] = snapshots;
        assert.ok(taken !== undefined);
        taken.status = MEMORY_SNAPSHOT_STATUS.READY;
        yield* clockMovedUntil(() => fork.pollUnsafe() !== undefined);
        const forkedFrom = (yield* Fiber.join(fork))?.snapshotId;
        yield* sessions.deliverTurn(sessionId, agent.conversationId);
        const relaunched = api.commands.at(-1);
        assert.ok(relaunched !== undefined);
        const { texts } = yield* sandboxLaunch(agent.userId, relaunched);

        assert.deepEqual(
          {
            paused,
            whileTaking: Result.isFailure(whileTaking)
              ? whileTaking.failure._tag
              : whileTaking.success,
            turnWhileTaking,
            forkedFrom,
            handed: texts.some((text) => text.includes("Now the emails.")),
          },
          {
            paused: [SANDBOX_STATUS.STOPPED],
            whileTaking: "SandboxEnding",
            turnWhileTaking: TURN_STATUS.QUEUED,
            forkedFrom: taken.id,
            handed: true,
          },
        );
      }),
  );

  it.effect(
    "a sandbox made again from its save has no deadline, and the sweep still pauses it",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;
        yield* at.openedElsewhere;

        const deadlines = [...at.placed.memory.state.sandboxes.values()].map(
          (each) => each.expiresAt,
        );

        yield* TestClock.adjust(Duration.days(3));
        yield* at.swept;

        assert.equal(deadlines.at(-1), Infinity);
        assert.deepEqual(at.standing(), ["gone", SANDBOX_STATUS.STOPPED]);
      }),
  );

  it.effect(
    "an open between a save's cleared credentials and its snapshot waits for the snapshot to start, then undoes the save",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const reached = yield* Deferred.make<void>();
        const sweeping = yield* Effect.forkChild(at.sweptOver(snapshotsSlowly(reached)));
        yield* Deferred.await(reached);
        const opening = yield* Effect.forkChild(at.openedElsewhere);
        yield* TestClock.adjust(Duration.seconds(30));
        const whileStarting = { opened: opening.pollUnsafe() !== undefined, ran: at.tempRuns() };
        yield* TestClock.adjust(SLOW_SNAPSHOT);
        yield* Fiber.join(sweeping);

        while (opening.pollUnsafe() === undefined) yield* TestClock.adjust(SESSION_CLAIM.POLL);
        const { created } = yield* Fiber.join(opening);
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.READY);
        yield* TestClock.adjust(Duration.minutes(7));
        yield* at.swept;

        assert.deepEqual(
          { whileStarting, created, standing: at.standing(), tempRuns: at.tempRuns() },
          {
            whileStarting: { opened: false, ran: [TEMP_RUN.PACKED] },
            created: false,
            standing: [SANDBOX_STATUS.STOPPED],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect("a sandbox opened as the sweep finds its save failed is left running", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      const context = yield* Effect.context<DatabaseServices | SandboxRegistry>();
      const opening = Effect.provide(at.openedElsewhere, context);
      yield* at.swept;
      yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.FAILED);
      yield* TestClock.adjust(Duration.minutes(7));

      yield* at.sweptOver(
        registrySlowed((api) => ({
          ...api,
          snapshotProgress: (name, taking) =>
            Effect.tap(api.snapshotProgress(name, taking), () => Effect.ignore(opening)),
        })),
      );

      assert.deepEqual(
        { standing: at.standing(), tempRuns: at.tempRuns() },
        {
          standing: [SANDBOX_STATUS.RUNNING],
          tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
        },
      );
    }),
  );

  it.effect(
    "a sandbox that cannot be paused after its save failed is paused by the next sweep",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.FAILED);
        yield* TestClock.adjust(Duration.minutes(7));

        yield* at.sweptOver(
          registrySlowed((api) => ({
            ...api,
            pause: () => Effect.fail(new SandboxUnavailable({ detail: "the pause was refused" })),
          })),
        );
        const unpaused = at.standing();
        yield* at.swept;

        assert.deepEqual(
          [unpaused, at.standing()],
          [[SANDBOX_STATUS.RUNNING], [SANDBOX_STATUS.STOPPED]],
        );
      }),
  );

  it.effect.each([
    { failing: "snapshot fails", packs: true },
    { failing: "/tmp cannot be packed", packs: false },
  ])(
    "a sandbox whose $failing is paused again, kept, and logged, and is not saved again for a day",
    ({ packs }) =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const PACK_REFUSED = 16;

        at.placed.hooks.runExit = (args) =>
          !packs && args.includes(TEMP_RUN.PACKED) ? PACK_REFUSED : 0;
        yield* at.swept;

        const failed = packs ? yield* at.snapshotNow(MEMORY_SNAPSHOT_STATUS.FAILED) : undefined;
        yield* TestClock.adjust(Duration.minutes(7));
        const logged: string[] = [];

        const logger = Logger.layer([
          Logger.make((options) => {
            logged.push([options.message].flat().map(String).join(" "));
          }),
        ]);

        yield* at.swept.pipe(Effect.provide(logger));
        yield* TestClock.adjust(Duration.hours(23));
        yield* at.swept;
        const kept = { standing: at.standing(), tempRuns: at.tempRuns() };
        yield* TestClock.adjust(Duration.hours(2));
        yield* at.swept;

        assert.deepEqual(kept, {
          standing: [SANDBOX_STATUS.STOPPED],
          tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED],
        });
        assert.ok(logged.includes("an idle sandbox's save failed, and the sandbox is kept"));
        assert.ok(failed === undefined || at.placed.goneSnapshots.has(failed));
        assert.deepEqual(at.tempRuns(), [TEMP_RUN.PACKED, TEMP_RUN.THAWED, TEMP_RUN.PACKED]);
      }),
  );

  it.effect(
    "a paused sandbox that cannot be reached to save keeps its runner, which takes the next message alone",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const { name } = at.placed.sandboxes[0] ?? assert.fail("no sandbox was made");
        const routing = readAgentRouting(at.userId, at.agent.id);
        const { runnerTokenHash: bearer } = Option.getOrThrow(yield* routing);
        at.placed.unreadable.add(name);
        yield* at.swept;
        at.placed.unreadable.delete(name);
        assert.ok(bearer !== null);
        assert.equal(Option.getOrThrow(yield* routing).runnerTokenHash, bearer);
        yield* at.messaged;

        assert.deepEqual(
          { standing: at.standing(), alive: at.alive(), launched: at.placed.commands.length },
          { standing: [SANDBOX_STATUS.RUNNING], alive: [name], launched: 1 },
        );
      }),
  );

  it.effect("a runner stopped for a save keeps no bearer when its record cannot be forgotten", () =>
    Effect.gen(function* () {
      const at = yield* pausedADay;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`create function refuse_forget() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`;
      yield* sql`create trigger refuse_forget before delete on agent_runner_record for each row execute function refuse_forget()`;
      yield* at.swept;
      yield* sql`drop function refuse_forget cascade`;
      const routing = Option.getOrThrow(yield* readAgentRouting(at.userId, at.agent.id));
      assert.equal(routing.runnerTokenHash, null);
    }),
  );

  it.effect(
    "an open that cannot undo a save leaves it to the next open, which undoes it before the agent runs",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        yield* at.swept;
        const failing = [TEMP_RUN.THAWED, "credentials-unsealed"];

        at.placed.hooks.runExit = (args) => {
          if (failing[0] === undefined || !args.includes(failing[0])) return 0;
          failing.shift();

          return 1;
        };

        assert.ok(Exit.isFailure(yield* Effect.exit(at.messaged)));
        assert.ok(Exit.isFailure(yield* Effect.exit(at.messaged)));
        yield* at.messaged;

        assert.deepEqual(
          { standing: at.standing(), alive: at.alive(), tempRuns: at.tempRuns() },
          {
            standing: [SANDBOX_STATUS.RUNNING],
            alive: [at.placed.sandboxes[0]?.name],
            tempRuns: [TEMP_RUN.PACKED, TEMP_RUN.THAWED, TEMP_RUN.THAWED, TEMP_RUN.THAWED],
          },
        );
      }),
  );

  it.effect(
    "a sandbox whose runner cannot be retired gives up its place among those to save for a day",
    () =>
      Effect.gen(function* () {
        const at = yield* pausedADay;
        const db = yield* Database;
        yield* db.delete(turns).where(eq(turns.conversationId, at.agent.conversationId));
        yield* beginAgentBoot(at.agent.id, yield* DateTime.nowAsDate, undefined);

        const due = Effect.gen(function* () {
          const since = (yield* Clock.currentTimeMillis) - Duration.toMillis(Duration.days(1));

          return yield* pausedAgentSandboxesUnused(
            { provider: SANDBOX_PROVIDER.INSTABOX, namespace: "" },
            new Date(since),
            1,
          );
        });

        const before = yield* due;
        yield* at.swept;
        const after = yield* due;
        yield* TestClock.adjust(Duration.days(1));

        assert.deepEqual(
          [before, after, yield* due].map((each) => each.length),
          [1, 0, 1],
        );
        assert.deepEqual([at.standing(), at.tempRuns()], [[SANDBOX_STATUS.STOPPED], []]);
      }),
  );

  it.effect.each([SANDBOX_STATUS.STARTING, SANDBOX_STATUS.STOPPING])(
    "a message to a frozen runner whose sandbox reads as %s wakes it rather than launching another",
    (status) =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        expect.assert(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        yield* runnerIdled({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 1,
        }).pipe(Effect.provide(services(placed, sandboxes)));

        const midway = registrySlowed((sandbox) => ({
          ...sandbox,
          get: (name) =>
            Effect.map(sandbox.get(name), (listed) =>
              listed?.status === SANDBOX_STATUS.STOPPED ? { ...listed, status } : listed,
            ),
        })).pipe(Layer.provide(sandboxes));

        const during = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, Layer.merge(sandboxes, midway))),
        );

        const sent = yield* during.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        yield* during.deliverTurn(opened.sessionId, agent.conversationId);

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        expect(placed.commands.map((command) => command.exitCode)).toEqual([null]);
      }),
  );

  it.effect(
    "a message its plan's limit refuses leaves a frozen runner's sandbox paused and its last use unchanged, as do a warm call and a retry, and one after the reset wakes it",
    () =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(placed, sandboxes)),
        );

        const opened = yield* deliveredOpen(
          sessions,
          yield* writtenLine(agent, "Fix the invitations."),
        );

        expect.assert(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        yield* runnerIdled({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 1,
        }).pipe(Effect.provide(services(placed, sandboxes)));

        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(3));

        yield* limitReached(userId, resetsAt);

        const standing = Effect.gen(function* () {
          const rows = yield* Database.use((db) =>
            db
              .select({ usedAt: agentSandboxTable.usedAt })
              .from(agentSandboxTable)
              .where(eq(agentSandboxTable.agentId, agent.id))
              .orderBy(asc(agentSandboxTable.sandboxName)),
          );

          return { rows, statuses: placed.sandboxes.map((each) => each.status) };
        });

        const idle = yield* standing;
        yield* TestClock.adjust(Duration.hours(2));

        const line = yield* writtenLine(agent, "Read the checks.");
        const refused = yield* sessions.send(opened.sessionId, line);

        expect(refused).toMatchObject({
          outcome: SESSION_SEND_OUTCOME.FAILED,
          planRefusal: PLAN_REFUSAL.LIMIT_REACHED,
          planResetsAt: resetsAt,
        });
        expect(idle.statuses).toEqual([SANDBOX_STATUS.STOPPED]);
        expect(yield* standing).toEqual(idle);

        yield* sessions.warm(opened.sessionId, agent.conversationId);
        expect(yield* standing).toEqual(idle);

        const retried = yield* sessions.retry(opened.sessionId, line);
        expect(retried).toMatchObject({ planRefusal: PLAN_REFUSAL.LIMIT_REACHED });
        expect(yield* standing).toEqual(idle);

        yield* TestClock.adjust(Duration.hours(2));

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Read the checks again."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        expect((yield* standing).statuses).toEqual([SANDBOX_STATUS.RUNNING]);
      }),
  );

  const reportLine = (agent: Agent) =>
    Effect.map(
      writtenLine(agent, "Read the report."),
      (line): SessionMessage => ({
        ...line,
        message: [
          { type: "text", text: "Read the report." },
          {
            type: "file",
            mediaType: "application/pdf",
            filename: "report.pdf",
            data: Buffer.from("%PDF-1.7").toString("base64"),
          },
        ],
      }),
    );

  const queuedTurnStarted = (agent: Agent) =>
    Effect.gen(function* () {
      const attempt = yield* runnerLaunchOf(agent.id);
      const startedAt = new Date(yield* Clock.currentTimeMillis);

      yield* Database.use((db) =>
        db
          .update(turns)
          .set({ status: TURN_STATUS.RUNNING, attempt, startedAt })
          .where(
            and(
              eq(turns.conversationId, agent.conversationId),
              eq(turns.status, TURN_STATUS.QUEUED),
            ),
          ),
      );
    });

  const frozenIdle = Effect.gen(function* () {
    const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory: true });

    const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
      ...memorySandboxEntry(SANDBOX_PROVIDER.SAIL, placed.memory, true),
      sessionOf: (_instance, info) => String(info.createdAt.getTime()),
    });

    const { userId, agent } = yield* openAgent;
    yield* placedOn(agent.id, SANDBOX_PROVIDER.SAIL);

    const sessionsOver = (slowed: (api: SandboxService) => SandboxService) =>
      sessionsFor(userId, { next: 0 }).pipe(
        Effect.provide(
          services(
            placed,
            Layer.merge(sandboxes, registrySlowed(slowed).pipe(Layer.provide(sandboxes))),
          ),
        ),
      );

    const sessions = yield* sessionsOver((api) => api);

    const opened = yield* deliveredOpen(
      sessions,
      yield* writtenLine(agent, "Fix the invitations."),
    );

    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    const { sessionId } = opened;
    yield* runnerTook(agent.id);
    yield* openTurnsEnded(agent);

    yield* runnerIdled({
      target: { userId, conversationId: agent.conversationId },
      sessionId,
      sequence: 1,
    }).pipe(Effect.provide(services(placed, sandboxes)));

    const [frozen] = placed.commands;
    assert.ok(frozen !== undefined);
    assert.deepEqual(
      placed.sandboxes.map((each) => each.status),
      [SANDBOX_STATUS.STOPPED],
    );

    yield* TestClock.adjust(Duration.minutes(1));

    return { placed, userId, agent, sessionId, sessionsOver, frozen };
  });

  it.effect(
    "messages to a frozen runner are accepted while its sandbox is still waking, and the runner reads them in order once their files are written",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const waking = yield* Deferred.make<void>();
        const wake = yield* Deferred.make<void>();
        const readBeforeFiles: (readonly string[])[] = [];
        const writtenPaths: string[] = [];
        const database = yield* Effect.context<DatabaseServices>();
        const texts = Effect.map(sandboxLaunch(userId, frozen), (launched) => launched.texts);

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          resume: (name) =>
            Deferred.succeed(waking, undefined).pipe(
              Effect.andThen(Deferred.await(wake)),
              Effect.andThen(api.resume(name)),
            ),
          writeFiles: (place, files) =>
            texts.pipe(
              Effect.provide(database),
              Effect.orDie,
              Effect.tap((read) =>
                Effect.sync(() => {
                  readBeforeFiles.push(read);
                  writtenPaths.push(...files.map((file) => file.path));
                }),
              ),
              Effect.andThen(api.writeFiles(place, files)),
            ),
        }));

        const first = yield* sessions.send(sessionId, yield* reportLine(agent));

        const second = yield* sessions.send(
          sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        const wokenBySends = yield* Deferred.isDone(waking);

        const delivering = yield* Effect.forkChild(
          sessions.deliverTurn(sessionId, agent.conversationId),
        );

        yield* Deferred.await(waking);
        const third = yield* sessions.send(sessionId, yield* writtenLine(agent, "Then the tests."));
        const beforeWake = yield* texts;
        yield* Deferred.succeed(wake, undefined);
        const handover = yield* Fiber.join(delivering);

        assert.deepEqual(
          [first, second, third].map((sent) => sent.outcome),
          Array.from({ length: 3 }, () => SESSION_SEND_OUTCOME.ACCEPTED),
        );
        assert.equal(wokenBySends, false);
        assert.deepEqual(beforeWake, []);
        assert.ok(writtenPaths.some((path) => path.endsWith("report.pdf")));
        assert.deepEqual(
          readBeforeFiles.filter((read) => read.length > 0),
          [],
        );
        assert.equal(handover, TURN_HANDOVER.AWAITED);
        const read = (yield* texts).join("\n");

        const places = ["Read the report.", "Now the emails.", "Then the tests."].map((words) =>
          read.indexOf(words),
        );

        assert.ok(places.every((place) => place >= 0));
        assert.deepEqual(
          places,
          places.toSorted((one, other) => one - other),
        );
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode),
          [null],
        );
      }),
  );

  const WAKE = { FAILS: "fails to wake", HANGS: "does not wake in time", GONE: "is gone" } as const;

  it.effect.each(Object.values(WAKE))(
    "a message to a frozen runner whose sandbox %s is delivered to one new runner",
    (outcome) =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const waking = yield* Deferred.make<void>();
        let wakes = 0;

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          resume: (name) =>
            Effect.suspend(() => {
              wakes += 1;

              if (wakes > 1 || outcome === WAKE.GONE) return api.resume(name);

              return Effect.andThen(
                Deferred.succeed(waking, undefined),
                outcome === WAKE.HANGS
                  ? Effect.never
                  : Effect.fail(new SandboxUnavailable({ retryable: true, detail: "no answer" })),
              );
            }),
        }));

        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));

        if (outcome === WAKE.GONE) {
          for (const { name } of placed.sandboxes) yield* placed.memory.service.delete(name);
        }

        const delivering = yield* Effect.forkChild(
          sessions.deliverTurn(sessionId, agent.conversationId),
        );

        if (outcome === WAKE.HANGS) {
          yield* Deferred.await(waking);
          yield* TestClock.adjust(CODER.WAKE_REACH);
        }

        const handover = yield* Fiber.join(delivering);
        const goneSession = outcome === WAKE.GONE ? frozen.sandboxSessionId : undefined;

        const [taking, ...others] = placed.commands.filter(
          (command) => command.exitCode === null && command.sandboxSessionId !== goneSession,
        );

        assert.ok(taking !== undefined);
        const launched = yield* sandboxLaunch(userId, taking);

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.notEqual(handover, TURN_HANDOVER.FAILED);
        assert.deepEqual(others, []);
        assert.notEqual(taking, frozen);
        assert.equal(launched.texts.filter((text) => text.includes("Now the emails.")).length, 1);
      }),
  );

  it.effect("a frozen runner refused by a one-second start limit wakes in its own sandbox", () =>
    Effect.gen(function* () {
      const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
      const sessions = yield* sessionsOver((api) => api);
      placed.failResume.remaining = 1;

      yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));

      const clockMoving = TestClock.withLive(Effect.sleep(Duration.millis(20))).pipe(
        Effect.andThen(
          Effect.suspend(() =>
            placed.failResume.remaining === 0
              ? TestClock.adjust(Duration.millis(500))
              : Effect.void,
          ),
        ),
        Effect.forever,
      );

      const handover = yield* Effect.raceFirst(
        sessions.deliverTurn(sessionId, agent.conversationId),
        clockMoving,
      );

      const launched = yield* sandboxLaunch(userId, frozen);

      assert.equal(placed.failResume.remaining, 0);
      assert.equal(handover, TURN_HANDOVER.AWAITED);
      assert.equal(placed.sandboxes.length, 1);
      assert.deepEqual(
        placed.commands.map((command) => command.exitCode),
        [null],
      );
      assert.ok(launched.texts.some((text) => text.includes("Now the emails.")));
    }),
  );

  it.effect.each([
    { name: "a send that finds the runner lease free", busy: false },
    { name: "a send that finds the runner lease held", busy: true },
  ])("a frozen runner whose plan changed is replaced before it reads $name", ({ busy }) =>
    Effect.gen(function* () {
      const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
      const sessions = yield* sessionsOver((api) => api);
      yield* savePlanSealedWith(userId, RING, "renewed-plan-token");
      const sending = sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
      const sent = yield* busy ? holdingRunner(agent.id, sending) : sending;
      yield* sessions.deliverTurn(sessionId, agent.conversationId);

      const living = placed.commands.filter((command) => command.exitCode === null);
      assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
      assert.equal(living.length, 1);
      assert.notEqual(living[0], frozen);
      assert.equal(living[0]?.env[RUNNER_ENV.CLAUDE_TOKEN], "renewed-plan-token");
    }),
  );

  it.effect(
    "a message to a started turn whose runner is frozen wakes it with the earlier message's files written before either is read",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const database = yield* Effect.context<DatabaseServices>();
        const texts = Effect.map(sandboxLaunch(userId, frozen), (launched) => launched.texts);
        const readAtReport: (readonly string[])[] = [];

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          writeFiles: (place, files) =>
            texts.pipe(
              Effect.provide(database),
              Effect.orDie,
              Effect.tap((read) =>
                Effect.sync(() => {
                  if (files.some((file) => file.path.endsWith("report.pdf"))) {
                    readAtReport.push(read);
                  }
                }),
              ),
              Effect.andThen(api.writeFiles(place, files)),
            ),
        }));

        yield* sessions.send(sessionId, yield* reportLine(agent));
        yield* queuedTurnStarted(agent);
        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
        const read = (yield* texts).join("\n");

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.deepEqual(readAtReport, [[]]);
        assert.ok(read.includes("Read the report."));
        assert.ok(read.indexOf("Read the report.") < read.indexOf("Now the emails."));
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode),
          [null],
        );
      }),
  );

  it.effect(
    "a frozen runner whose plan changed during a started turn is kept, and reads the turn's next message",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        const sessions = yield* sessionsOver((api) => api);
        yield* sessions.send(sessionId, yield* writtenLine(agent, "Read the checks."));
        yield* queuedTurnStarted(agent);
        yield* savePlanSealedWith(userId, RING, "renewed-plan-token");
        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        const read = (yield* sandboxLaunch(userId, frozen)).texts.join("\n");

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.notEqual(routing.runnerTokenHash, null);
        assert.ok(read.includes("Now the emails."));
        assert.deepEqual(
          placed.commands.map((command) => command.exitCode),
          [null],
        );
        assert.deepEqual(
          placed.sandboxes.map((each) => each.status),
          [SANDBOX_STATUS.RUNNING],
        );
      }),
  );

  it.effect(
    "a frozen runner that comes back after a started turn's wake was given up still reads the message",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          resume: () =>
            Effect.fail(new SandboxUnavailable({ retryable: true, detail: "no answer" })),
        }));

        yield* sessions.send(sessionId, yield* writtenLine(agent, "Read the checks."));
        yield* queuedTurnStarted(agent);
        const sent = yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the emails."));

        for (const { name } of placed.sandboxes) yield* placed.memory.service.resume(name);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        const read = (yield* sandboxLaunch(userId, frozen)).texts.join("\n");

        assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        assert.notEqual(routing.runnerTokenHash, null);
        assert.ok(read.includes("Now the emails."));
      }),
  );

  it.effect(
    "a woken runner whose waiting files are not written is ended at once, and another launch takes its message",
    () =>
      Effect.gen(function* () {
        const { placed, userId, agent, sessionId, sessionsOver, frozen } = yield* frozenIdle;
        let refused = 0;

        const sessions = yield* sessionsOver((api) => ({
          ...api,
          writeFiles: (place, files) =>
            Effect.suspend(() => {
              if (refused > 0 || !files.some((file) => file.path.endsWith("report.pdf"))) {
                return api.writeFiles(place, files);
              }

              refused += 1;

              return Effect.fail(new SandboxUnavailable({ retryable: true, detail: "no answer" }));
            }),
        }));

        yield* sessions.send(sessionId, yield* reportLine(agent));

        const failed = yield* Effect.exit(sessions.deliverTurn(sessionId, agent.conversationId));
        const readByWoken = (yield* sandboxLaunch(userId, frozen)).texts;
        const endedAtFailure = frozen.exitCode !== null;
        yield* sessions.deliverTurn(sessionId, agent.conversationId);
        const living = placed.commands.filter((command) => command.exitCode === null);
        const [taking] = living;
        assert.ok(taking !== undefined);

        assert.ok(Exit.isFailure(failed));
        assert.equal(refused, 1);
        assert.deepEqual(readByWoken, []);
        assert.equal(endedAtFailure, true);
        assert.equal(living.length, 1);
        assert.notEqual(taking, frozen);
        assert.match((yield* sandboxLaunch(userId, taking)).texts.join("\n"), /Read the report\./);
      }),
  );

  it.effect(
    "a turn lost while its sandbox was paused in place leaves no runner beside the one its next turn launches",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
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

        const attempt = yield* runnerLaunchOf(agent.id);
        const startedAt = new Date(yield* Clock.currentTimeMillis);
        yield* Database.use((db) =>
          db
            .update(turns)
            .set({ status: TURN_STATUS.RUNNING, attempt, startedAt })
            .where(eq(turns.conversationId, agent.conversationId)),
        );

        for (const { name } of api.sandboxes) yield* api.memory.service.pause(name);

        yield* TestClock.adjust(Duration.hours(1));
        const lost = yield* reconciledBeforeWrite(agent).pipe(Effect.provide(services(api)));
        expect(lost.length).toBe(1);
        expect(yield* newestFailureDetail(agent)).toBe(
          "the agent's runner stopped before its turn ended: its sandbox was paused or stopped",
        );

        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Carry on."));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(api.commands.map((command) => command.exitCode === null)).toEqual([false, true]);
      }),
  );
});
