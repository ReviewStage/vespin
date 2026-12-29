import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_END } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { forkUnder } from "@repo/database/models/agent-forks";
import {
  claimAgentRunnerLease,
  releaseAgentRunnerLease,
} from "@repo/database/models/agent-runner-lease";
import {
  sessionSandboxOf,
  sessionSnapshotTakingOf,
} from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  latestTurnsOfReached,
  readAgent,
  runnerLaunchOf,
} from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { holdQueuedTurns, holdTurn, releaseWaitedTurn } from "@repo/database/models/turn-state";
import { storeWriter } from "@repo/database/models/writer";
import {
  AGENT_SANDBOX_BEAT_KIND,
  AGENT_SANDBOX_STATE,
  agentSandboxTable,
} from "@repo/database/schemas/agent-sandbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages, turns } from "@repo/database/schemas/storage";
import { madeManagerInPlace } from "@repo/database/testing";
import { AGENT_KIND, type AgentKind } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { SANDBOX_REQUEST_KIND, SANDBOX_VM_STATE } from "@repo/features/sandbox-request-wire";
import {
  SANDBOX_LEASE_TTL,
  SANDBOX_STATUS,
  type SandboxRegistry,
  SandboxUnavailable,
  SNAPSHOT_PROGRESS,
} from "@repo/sandbox";
import { MEMORY_SNAPSHOT_STATUS, memorySandboxEntry } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, TURN_ORIGIN, type TurnOpenStatus } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { and, eq } from "drizzle-orm";
import { Clock, Deferred, Duration, Effect, Fiber, Layer, Option, Schema } from "effect";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { TURN_FAILURE, TURN_STATUS } from "../../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_OUTCOME,
  DUE_CHECK_SETTLED,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import { keptAfterResponse } from "../../http/after-response.js";
import {
  deliveredOpen,
  newestTurn,
  onTwoProviders,
  openAgent,
  openedIdle,
  openedIdleOn,
  openTurnsEnded,
  placedOn,
  registrySlowed,
  relayInstallation,
  repositoryAgent,
  SLOW_SNAPSHOT,
  SUITE,
  services,
  sessionsFor,
  snapshotsSlowly,
  writtenLine,
} from "../../testing/claude-code-sessions-rig.js";
import { requestOf } from "../../testing/host-mac-fake.js";
import { launchRead, runnerSandboxApi, runnerTook } from "../../testing/runner-sandbox-fake.js";
import {
  dueSandboxesChecked,
  sandboxChecksDue,
  sandboxChecksRun,
} from "../../testing/sandbox-due-checks.js";
import { sandboxesMovedTo } from "../../workspace-sandbox-size/workspace-sandbox-size.js";
import { withRecordedSandbox } from "../agent-sandbox-open.js";
import { homeOf } from "../sandbox-home.js";
import { SANDBOX_RELEASE } from "../sandbox-release-bounds.js";
import { recordedSandboxBeat, touchAgentSandbox } from "../sandbox-use.js";
import { SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import {
  RUNNER_ENDED,
  runnerEnded,
  runnerIdled,
  sandboxStoppedIfUnheld,
} from "./runner-sessions.js";
import { SANDBOX_DELETE_CHECK } from "./sandbox-put-away.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { readNativeTurnHanded } from "./turn-message.js";

const hearingDueChecks = (armed: DueCheck[]) =>
  Effect.provideService(DueCheckListener, {
    heard: (check) => Effect.sync(() => void armed.push(check)),
  });

const readWarmth = Schema.decodeUnknownSync(
  Schema.Struct({ warmForMs: Schema.optionalKey(Schema.Number) }),
);

const idledAs = (kind: AgentKind, fromMember: boolean, forked = false) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi();
    const { userId, agent: own } = yield* openAgent;

    if (kind === AGENT_KIND.MANAGER) yield* madeManagerInPlace(own.id);
    const agent = forked ? Option.getOrThrow(yield* forkUnder(own, "thread:a")) : own;
    const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(services(api)));
    const sent = yield* writtenLine(agent, "Look over what changed today.");
    const opened = yield* deliveredOpen(sessions, sent);

    assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
    yield* runnerTook(agent.id);
    yield* openTurnsEnded(agent);
    const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(agent.conversationId);
    assert.ok(turn !== undefined);

    const [line] = yield* Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: turn.id })
        .where(eq(messages.conversationId, agent.conversationId))
        .returning({ id: messages.id }),
    );

    assert.ok(line !== undefined);

    if (fromMember) {
      const createdAt = new Date(yield* Clock.currentTimeMillis);
      yield* Database.use((db) =>
        db.insert(inboxMessage).values({
          agentId: agent.id,
          chatId: randomUUID(),
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          userId,
          authorName: "Test User",
          text: sent.message,
          clientKey: randomUUID(),
          turnId: turn.id,
          lineId: line.id,
          createdAt,
        }),
      );
    }

    const runner = api.commands.find((command) => command.command === "node");
    assert.ok(runner !== undefined);
    const { config } = yield* launchRead(runner, readWarmth);
    const target = { userId, conversationId: agent.conversationId };

    const idled = yield* runnerIdled({ target, sessionId: opened.sessionId, sequence: 1 }).pipe(
      Effect.provide(services(api)),
    );

    return { api, target, agent, sessionId: opened.sessionId, idled, warmForMs: config.warmForMs };
  });

const turnOpenBehindEnded = (agent: Agent, status: TurnOpenStatus) =>
  Effect.gen(function* () {
    const at = yield* Clock.currentTimeMillis;

    const turn = {
      userId: agent.userId,
      conversationId: agent.conversationId,
      origin: TURN_ORIGIN.TYPED,
    };

    yield* Database.use((db) =>
      db.insert(turns).values([
        {
          ...turn,
          status,
          queuedAt: new Date(at),
          leaseUntil: new Date(at + Duration.toMillis(Duration.hours(1))),
        },
        {
          ...turn,
          status: TURN_STATUS.FAILED,
          queuedAt: new Date(at + 1),
          settledAt: new Date(at + 1),
        },
      ]),
    );
  });

const PUT_AWAY_BY = {
  SWEEP: "the sweep",
  SWEEP_CLAIMED_FIRST: "a sweep that claimed it before the turn opened",
  LET_GO: "a let-go",
} as const;

it.layer(SUITE)("putting away a coding agent's sandbox on Claude Code", (it) => {
  it.effect(
    "a Manager's runner gone idle after a member's message stays warm for five minutes, and its sandbox stops once the runner ends",
    () =>
      Effect.gen(function* () {
        const { api, target, agent, sessionId, idled, warmForMs } = yield* idledAs(
          AGENT_KIND.MANAGER,
          true,
        );

        yield* TestClock.adjust(Duration.minutes(4));
        const after = keptAfterResponse();
        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(Layer.merge(api.layer, after.layer)),
        );

        const stoppedAtIdle = api.memory.state.stopped.length;

        const ended = yield* runnerEnded({
          target,
          sessionId,
          sequence: 2,
          reason: RUNNER_END.IDLED,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));

        assert.equal(warmForMs, Duration.toMillis(Duration.minutes(5)));
        assert.equal(idled, false);
        assert.equal(stoppedAtIdle, 0);
        assert.equal(ended, RUNNER_ENDED.LEFT);
        assert.equal(api.memory.state.stopped.length, 1);
      }),
  );

  it.effect("a Manager's fork whose sandbox stops before it is idle stays live", () =>
    Effect.gen(function* () {
      const { api, target, agent, sessionId } = yield* idledAs(AGENT_KIND.MANAGER, false, true);
      yield* TestClock.adjust(Duration.minutes(5));

      yield* runnerEnded({
        target,
        sessionId,
        sequence: 2,
        reason: RUNNER_END.IDLED,
        launch: yield* runnerLaunchOf(agent.id),
      }).pipe(Effect.provide(services(api)));

      const read = Option.getOrThrow(yield* readAgent(target.userId, agent.id));
      assert.equal(api.memory.state.stopped.length, 1);
      assert.equal(read.archivedAt, null);
    }),
  );

  it.effect("a Manager's fork stays warm for ten minutes, then retires with its sandbox", () =>
    Effect.gen(function* () {
      const { api, target, agent, sessionId, idled, warmForMs } = yield* idledAs(
        AGENT_KIND.MANAGER,
        false,
        true,
      );

      const archivedAt = Effect.map(
        readAgent(target.userId, agent.id),
        (read) => Option.getOrThrow(read).archivedAt,
      );

      yield* TestClock.adjust(Duration.minutes(9));
      yield* dueSandboxesChecked.pipe(Effect.provide(api.layer));
      const whileWarm = { archivedAt: yield* archivedAt, stopped: api.memory.state.stopped.length };
      yield* TestClock.adjust(Duration.minutes(1));

      yield* runnerEnded({
        target,
        sessionId,
        sequence: 2,
        reason: RUNNER_END.IDLED,
        launch: yield* runnerLaunchOf(agent.id),
      }).pipe(Effect.provide(services(api)));

      const now = yield* Clock.currentTimeMillis;

      const [sandbox] = yield* Database.use((db) =>
        db
          .select({ usedAt: agentSandboxTable.usedAt })
          .from(agentSandboxTable)
          .where(
            and(
              eq(agentSandboxTable.agentId, agent.id),
              eq(agentSandboxTable.state, AGENT_SANDBOX_STATE.LIVE),
            ),
          ),
      );

      assert.equal(warmForMs, Duration.toMillis(Duration.minutes(10)));
      assert.equal(idled, false);
      assert.deepEqual(whileWarm, { archivedAt: null, stopped: 0 });
      assert.equal(api.memory.state.stopped.length, 1);
      assert.notEqual(yield* archivedAt, null);
      assert.equal(sandbox?.usedAt.getTime(), now - Duration.toMillis(SANDBOX_RELEASE.UNUSED_FOR));
    }),
  );

  it.effect.each([
    {
      name: "a Manager's turn no member's message opened",
      kind: AGENT_KIND.MANAGER,
      fromMember: false,
    },
    {
      name: "a coding agent's turn a member's message opened",
      kind: AGENT_KIND.CODER,
      fromMember: true,
    },
  ])("a runner gone idle after $name stops its sandbox at once", (row) =>
    Effect.gen(function* () {
      const { api, idled } = yield* idledAs(row.kind, row.fromMember);

      assert.equal(idled, true);
      assert.equal(api.memory.state.stopped.length, 1);
    }),
  );

  it.effect("a host VM agent's runner gone idle stops its VM at once, with no sweep run", () =>
    Effect.gen(function* () {
      const host = yield* repositoryAgent(runnerSandboxApi(), relayInstallation(), true);

      const opened = yield* host.onHost(
        deliveredOpen(host.sessions, yield* writtenLine(host.agent, "Push a branch.")),
      );

      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* runnerTook(host.agent.id);
      yield* openTurnsEnded(host.agent);
      const target = { userId: host.userId, conversationId: host.agent.conversationId };

      const idled = yield* host.onHost(
        runnerIdled({ target, sessionId: opened.sessionId, sequence: 1 }).pipe(
          Effect.provide(host.github),
        ),
      );

      const stopped = host.mac.seen
        .map(requestOf)
        .filter((request) => request.kind === SANDBOX_REQUEST_KIND.STOP);

      assert.equal(idled, true);
      assert.equal(stopped.length, 1);
    }),
  );

  it.effect(
    "a workspace's new size stops a sandbox whose provider takes sizes and tells its agent, and leaves a plan-sized one alone",
    () =>
      Effect.gen(function* () {
        const { api, agent } = yield* openedIdle;
        const target = { userId: agent.userId, conversationId: agent.conversationId };

        const running = () =>
          api.sandboxes.some((each) => !each.deleted && each.status === "running");

        const moved = (sandboxes: Layer.Layer<SandboxRegistry>) =>
          Effect.gen(function* () {
            const after = keptAfterResponse();

            yield* sandboxesMovedTo(agent.organizationId, 2, 4).pipe(
              Effect.andThen(after.run),
              Effect.provide(Layer.mergeAll(api.layer, sandboxes, after.layer)),
            );
          });

        yield* moved(
          registrySlowed((each) => ({
            ...each,
            capabilities: { ...each.capabilities, sizes: false },
          })).pipe(Layer.provide(api.layer)),
        );

        assert.equal(running(), true);
        assert.equal((yield* readNativeTurnHanded(target)).resized, undefined);

        yield* moved(registrySlowed((each) => each).pipe(Layer.provide(api.layer)));

        assert.equal(running(), false);
        assert.notEqual((yield* readNativeTurnHanded(target)).resized, undefined);
      }),
  );

  it.effect("the sweep puts an idle sandbox away whose snapshot outlasts half a minute", () =>
    Effect.gen(function* () {
      const { api } = yield* openedIdle;
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));

      const reached = yield* Deferred.make<void>();
      const after = keptAfterResponse();

      const swept = yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
        Effect.provide(snapshotsSlowly(reached)),
        Effect.provide(Layer.merge(api.layer, after.layer)),
        Effect.forkChild,
      );

      yield* Deferred.await(reached);
      yield* TestClock.adjust(Duration.sum(SLOW_SNAPSHOT, Duration.seconds(1)));
      yield* Fiber.join(swept);

      assert.equal(api.memory.state.snapshots.length, 1);
      assert.ok(api.sandboxes.every((each) => each.deleted));
    }),
  );

  it.effect.each([
    {
      name: "records and deletes the sandbox once its snapshot is taken",
      status: MEMORY_SNAPSHOT_STATUS.READY,
      saved: true,
      later: Duration.minutes(2),
    },
    {
      name: "forgets and releases once its snapshot failed",
      status: MEMORY_SNAPSHOT_STATUS.FAILED,
      saved: false,
      later: Duration.minutes(2),
    },
    {
      name: "forgets and releases a snapshot still being taken past the limit",
      status: MEMORY_SNAPSHOT_STATUS.PENDING,
      saved: false,
      later: Duration.minutes(30),
    },
    {
      name: "forgets and releases a snapshot past the limit that its provider does not list yet",
      status: MEMORY_SNAPSHOT_STATUS.PENDING,
      unlisted: true,
      saved: false,
      later: Duration.minutes(30),
    },
  ])("a put-away whose snapshot outlives the sweep that started it: a later sweep $name", (row) => {
    const armed: DueCheck[] = [];

    return Effect.gen(function* () {
      const { api, sessionId } = yield* openedIdleOn({ snapshotsPending: true });
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      const after = keptAfterResponse();
      const polled = yield* Deferred.make<void>();

      const polling = registrySlowed((sandbox) => ({
        ...sandbox,
        snapshotProgress: (name, taking) =>
          Effect.andThen(
            Deferred.succeed(polled, undefined),
            sandbox.snapshotProgress(name, taking),
          ).pipe(
            Effect.map((progress) =>
              row.unlisted === true && progress.status === SNAPSHOT_PROGRESS.TAKING
                ? { ...progress, snapshotId: undefined }
                : progress,
            ),
          ),
      }));

      const swept = Effect.andThen(dueSandboxesChecked, after.run).pipe(
        Effect.provide(polling),
        Effect.provide(Layer.merge(api.layer, after.layer)),
      );

      const first = yield* Effect.forkChild(swept);
      yield* Deferred.await(polled);
      yield* TestClock.adjust(Duration.minutes(5));
      yield* Fiber.join(first);

      const taken = api.memory.state.snapshots.at(-1);
      assert.ok(taken !== undefined);

      const takingAfterFirst = Option.isSome(
        yield* sessionSnapshotTakingOf(sessionId, homeOf(api.memory.service)),
      );

      taken.status = row.status;
      yield* TestClock.adjust(row.later);
      armed.length = 0;
      yield* swept;

      assert.deepEqual(
        {
          takingAfterFirst,
          taking: Option.isSome(
            yield* sessionSnapshotTakingOf(sessionId, homeOf(api.memory.service)),
          ),
          savedAs: Option.getOrUndefined(yield* sessionSandboxOf(sessionId))?.snapshotId,
          deleted: api.sandboxes.every((each) => each.deleted),
          released: api.memory.state.goneSnapshots.has(taken.id),
          idleCheckArmed: armed.map(({ kind }) => kind),
        },
        {
          takingAfterFirst: true,
          taking: false,
          savedAs: row.saved ? taken.id : null,
          deleted: row.saved,
          released: !row.saved,
          idleCheckArmed: row.saved ? [] : [DUE_CHECK_KIND.SANDBOX_IDLE],
        },
      );
    }).pipe(hearingDueChecks(armed));
  });

  it.effect(
    "its last use's check puts an idle sandbox away with no reconcile, after a turn ends",
    () => {
      const armed: DueCheck[] = [];

      return Effect.gen(function* () {
        const { api, agent } = yield* openedIdle;
        const check = armed.findLast(({ kind }) => kind === DUE_CHECK_KIND.SANDBOX_IDLE);
        assert.ok(check !== undefined);

        const [row] = yield* Database.use((db) =>
          db
            .select({ usedAt: agentSandboxTable.usedAt })
            .from(agentSandboxTable)
            .where(eq(agentSandboxTable.sandboxName, check.id)),
        );

        const checkedAt = (dueAt: number) =>
          Effect.gen(function* () {
            yield* TestClock.setTime(dueAt);

            return yield* DUE_CHECK_HANDLERS[DUE_CHECK_KIND.SANDBOX_IDLE].handle(check.id, dueAt);
          }).pipe(Effect.provide(Layer.merge(api.layer, noNetwork)));

        const leaseTtl = Duration.toMillis(SANDBOX_LEASE_TTL);
        yield* turnOpenBehindEnded(agent, TURN_STATUS.RUNNING);
        const whileRunning = yield* checkedAt(check.dueAt);
        const upWhileRunning = api.sandboxes.every((each) => !each.deleted);
        yield* openTurnsEnded(agent);
        const afterTurn = yield* checkedAt(check.dueAt + leaseTtl);
        const afterPutAway = yield* checkedAt(check.dueAt + 2 * leaseTtl);

        assert.equal(check.dueAt, (row?.usedAt.getTime() ?? 0) + leaseTtl);
        assert.deepEqual(
          whileRunning,
          dueCheckMoved(Math.ceil((check.dueAt + 1) / leaseTtl) * leaseTtl),
        );
        assert.equal(upWhileRunning, true);
        assert.deepEqual([afterTurn, afterPutAway], [DUE_CHECK_ACTED, DUE_CHECK_SETTLED]);
        assert.ok(api.sandboxes.every((each) => each.deleted));
      }).pipe(hearingDueChecks(armed));
    },
  );

  it.effect(
    "the sweep does not re-claim a natively paused sandbox on the next sweep until it is used again",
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

        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;

        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        const after = keptAfterResponse();

        const sweep = dueSandboxesChecked
          .pipe(Effect.tap(() => after.run))
          .pipe(Effect.provide(Layer.merge(api.layer, after.layer)));

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        expect(yield* sweep).toBe(1);
        expect(api.memory.state.snapshots.length).toBe(0);
        expect(api.sandboxes.every((each) => !each.deleted)).toBe(true);
        expect(api.sandboxes.every((each) => each.status === SANDBOX_STATUS.STOPPED)).toBe(true);

        yield* TestClock.adjust(Duration.minutes(1));
        expect(yield* sweep).toBe(0);

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        expect(yield* sweep).toBe(1);
        expect(api.sandboxes.every((each) => each.status === SANDBOX_STATUS.STOPPED)).toBe(true);

        yield* TestClock.adjust(Duration.minutes(1));
        expect(yield* sweep).toBe(0);
      }),
  );

  it.effect(
    "an idle runner put away on a sandbox that pauses in place is ended first, so it does not wake with the sandbox beside the next launch",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdleOn({ pauses: true });
        const after = keptAfterResponse();
        const running = api.commands.filter((command) => command.exitCode === null);

        const stopped = yield* sandboxStoppedIfUnheld({
          userId: agent.userId,
          agentId: agent.id,
          sessionId,
        }).pipe(
          Effect.tap(() => after.run),
          Effect.provide(Layer.merge(api.layer, after.layer)),
        );

        expect(stopped).toBe(true);
        expect(running.length).toBeGreaterThan(0);
        expect(running.filter((command) => command.exitCode === null)).toEqual([]);
      }),
  );

  it.effect("the sweep stops re-claiming a sandbox that was already paused before the sweep", () =>
    Effect.gen(function* () {
      const { api } = yield* openedIdleOn({ pauses: true });
      api.idleStop();

      const after = keptAfterResponse();

      const sweep = dueSandboxesChecked
        .pipe(Effect.tap(() => after.run))
        .pipe(Effect.provide(Layer.merge(api.layer, after.layer)));

      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      expect(yield* sweep).toBe(1);

      yield* TestClock.adjust(Duration.minutes(1));
      expect(yield* sweep).toBe(0);
    }),
  );

  it.effect(
    "an agent without a repository makes its working folder again when its put-away sandbox comes back for its next turn",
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
        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        const after = keptAfterResponse();

        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(Layer.merge(api.layer, after.layer)),
        );

        expect(api.sandboxes.every((each) => each.deleted)).toBe(true);
        const before = api.runs.length;

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "Now the emails."),
        );

        expect(sent.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(api.commands.length).toBe(2);
        expect(
          api.runs
            .slice(before)
            .some((run) => run.args.join(" ").includes("mkdir -p /workspace/repository")),
        ).toBe(true);
      }),
  );

  it.effect.each([
    { name: "deletes", held: false, deleted: true },
    { name: "leaves, while a terminal holds it,", held: true, deleted: false },
  ])("the sweep $name at its next run a sandbox its put-away saved but could not delete", (row) =>
    Effect.gen(function* () {
      const { api, sessionId } = yield* openedIdle;
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      const after = keptAfterResponse();
      const provided = Layer.merge(api.layer, after.layer);

      const undeleting = registrySlowed((sandbox) => ({
        ...sandbox,
        delete: () =>
          Effect.fail(new SandboxUnavailable({ retryable: true, detail: "the delete timed out" })),
      }));

      const swept = Effect.andThen(dueSandboxesChecked, after.run);

      yield* swept.pipe(Effect.provide(undeleting), Effect.provide(provided));
      const undeleted = api.sandboxes.filter((each) => !each.deleted).length;

      if (row.held) {
        yield* withRecordedSandbox(sessionId, (name) =>
          recordedSandboxBeat(name, { kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL, holder: "terminal" }),
        ).pipe(Effect.provide(provided));
      }

      yield* TestClock.adjust(Duration.minutes(1));
      yield* swept.pipe(Effect.provide(provided));

      assert.deepEqual(
        {
          undeleted,
          snapshots: api.memory.state.snapshots.length,
          deleted: api.sandboxes.every((each) => each.deleted),
        },
        { undeleted: 1, snapshots: 1, deleted: row.deleted },
      );
    }),
  );

  it.effect(
    "a delete that finds the runner busy is checked again and deletes once it is free",
    () =>
      Effect.gen(function* () {
        const { api, agent } = yield* openedIdle;
        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);

        const undeleting = registrySlowed((sandbox) => ({
          ...sandbox,
          delete: () =>
            Effect.fail(
              new SandboxUnavailable({ retryable: true, detail: "the delete timed out" }),
            ),
        }));

        yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
          Effect.provide(undeleting),
          Effect.provide(provided),
        );

        const name = api.sandboxes.find((each) => !each.deleted)?.name;
        assert.ok(name !== undefined);
        const now = yield* Clock.currentTimeMillis;
        const holder = randomUUID();
        const until = new Date(now + Duration.toMillis(Duration.minutes(1)));
        assert.ok(yield* claimAgentRunnerLease(agent.id, holder, new Date(now), until));

        const checked = SANDBOX_DELETE_CHECK.handle(name, now).pipe(
          Effect.provide(provided),
          Effect.provide(noNetwork),
        );

        const busy = yield* checked;
        assert.ok(busy.outcome === DUE_CHECK_OUTCOME.MOVED);
        assert.ok(busy.dueAt > now && busy.dueAt <= until.getTime());

        yield* releaseAgentRunnerLease(agent.id, holder);
        assert.equal((yield* checked).outcome, DUE_CHECK_OUTCOME.ACTED);
        assert.ok(api.sandboxes.every((each) => each.deleted));
      }),
  );

  it.effect("the sweep leaves a sandbox running that was used after the sweep claimed it", () =>
    Effect.gen(function* () {
      const { api, sessionId } = yield* openedIdle;
      yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
      const after = keptAfterResponse();

      const provided = Layer.merge(api.layer, after.layer);
      const due = yield* sandboxChecksDue.pipe(Effect.provide(provided));
      yield* withRecordedSandbox(sessionId, (name) => touchAgentSandbox(name)).pipe(
        Effect.provide(api.layer),
      );
      yield* sandboxChecksRun(due).pipe(Effect.provide(provided));
      yield* after.run;

      assert.equal(api.memory.state.snapshots.length, 0);
      assert.ok(api.sandboxes.some((each) => !each.deleted));
    }),
  );

  it.effect.each(
    [TURN_STATUS.QUEUED, TURN_STATUS.RUNNING].flatMap((status) =>
      Object.values(PUT_AWAY_BY).map((by) => ({ status, by })),
    ),
  )(
    "$by leaves a sandbox up while its agent has a $status turn behind a newer ended one",
    ({ status, by }) =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdle;
        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);

        if (by !== PUT_AWAY_BY.SWEEP_CLAIMED_FIRST) yield* turnOpenBehindEnded(agent, status);

        if (by === PUT_AWAY_BY.LET_GO) {
          yield* sandboxStoppedIfUnheld({
            userId: agent.userId,
            agentId: agent.id,
            sessionId,
          }).pipe(Effect.provide(provided));
        } else {
          const due = yield* sandboxChecksDue.pipe(Effect.provide(provided));

          if (by === PUT_AWAY_BY.SWEEP_CLAIMED_FIRST) yield* turnOpenBehindEnded(agent, status);
          yield* sandboxChecksRun(due).pipe(Effect.provide(provided));
        }

        yield* after.run;

        assert.deepEqual(
          {
            snapshots: api.memory.state.snapshots.length,
            up: api.sandboxes.some((each) => !each.deleted),
          },
          { snapshots: 0, up: true },
        );
      }),
  );

  it.effect.each(
    [true, false].flatMap((pauseKeepsMemory) =>
      [true, false].map((started) => ({
        pauseKeepsMemory,
        started,
        name: `a ${started ? "started" : "queued"} turn, its runner ${pauseKeepsMemory ? "frozen" : "ended"} with the sandbox`,
      })),
    ),
  )(
    "the sweep pauses a sandbox whose agent waits on a usage limit, and its reset brings both back: $name",
    ({ pauseKeepsMemory, started }) =>
      Effect.gen(function* () {
        const placed = runnerSandboxApi({ pauses: true, pauseKeepsMemory });

        const sandboxes = onTwoProviders(runnerSandboxApi(), placed, {
          ...memorySandboxEntry(SANDBOX_PROVIDER.INSTABOX, placed.memory, true),
          sessionOf: (_instance, info) => String(info.createdAt.getTime()),
        });

        const { userId, agent } = yield* openAgent;
        yield* placedOn(agent.id, SANDBOX_PROVIDER.INSTABOX);
        const provided = services(placed, sandboxes);
        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(Effect.provide(provided));
        const line = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* deliveredOpen(sessions, line);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        const target = { userId, conversationId: agent.conversationId };
        const until = new Date((yield* Clock.currentTimeMillis) + 5 * 60 * 60 * 1000);
        const latest = yield* latestTurnsOfReached([agent.conversationId]);
        const turnId = latest.get(agent.conversationId)?.id;
        assert.ok(turnId !== undefined);

        if (started) {
          yield* runnerTook(agent.id);
          const attempt = yield* runnerLaunchOf(agent.id);
          const startedAt = new Date(yield* Clock.currentTimeMillis);
          yield* Database.use((db) =>
            db
              .update(turns)
              .set({ status: TURN_STATUS.RUNNING, attempt, startedAt })
              .where(eq(turns.id, turnId)),
          );
          assert.equal(yield* holdTurn(target, { turnId, until }), true);
        } else {
          assert.deepEqual(yield* holdQueuedTurns(target, until, 60_000, true), [turnId]);
        }

        const swept = Effect.gen(function* () {
          const after = keptAfterResponse();
          yield* Effect.andThen(dueSandboxesChecked, after.run).pipe(
            Effect.provide(Layer.merge(provided, after.layer)),
          );
        });

        const standing = () => placed.sandboxes.map((each) => each.status);
        const alive = () => placed.commands.filter((command) => command.exitCode === null).length;

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.seconds(1)));
        yield* swept;
        assert.deepEqual(
          [standing(), alive()],
          [[SANDBOX_STATUS.STOPPED], pauseKeepsMemory ? 1 : 0],
        );
        assert.equal((yield* newestTurn(agent)).status, TURN_STATUS.PAUSED);

        yield* TestClock.setTime(until.getTime());
        const released = Option.getOrThrow(yield* releaseWaitedTurn(turnId, until, true));
        assert.equal(released.status, started ? TURN_STATUS.RUNNING : TURN_STATUS.QUEUED);

        if (started) {
          const retried = yield* sessions.retry(opened.sessionId, line);
          assert.equal(retried.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        } else {
          yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        }

        yield* TestClock.adjust(Duration.sum(SANDBOX_LEASE_TTL, Duration.minutes(1)));
        yield* swept;
        assert.deepEqual([standing(), alive()], [[SANDBOX_STATUS.RUNNING], 1]);
      }),
  );

  it.effect(
    "a chat beat that lands while the end-of-turn snapshot runs leaves a sandbox its snapshot keeps running put away",
    () =>
      Effect.gen(function* () {
        const { api, agent, sessionId } = yield* openedIdleOn({ snapshotKeepsSource: true });

        const reached = yield* Deferred.make<void>();
        const after = keptAfterResponse();
        const provided = Layer.merge(api.layer, after.layer);
        const beat = { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: "panel" };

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
        yield* withRecordedSandbox(sessionId, (name) => recordedSandboxBeat(name, beat)).pipe(
          Effect.andThen(after.run),
          Effect.provide(provided),
        );
        yield* TestClock.adjust(Duration.sum(SLOW_SNAPSHOT, Duration.seconds(1)));

        assert.equal(yield* Fiber.join(putAway), true);
        assert.equal(api.memory.state.snapshots.length, 1);
        assert.ok(api.sandboxes.every((each) => each.deleted));
      }),
  );

  it.effect("an open chat's fresh beat leaves its cloud sandbox to be put away at turn end", () =>
    Effect.gen(function* () {
      const { api, agent, sessionId } = yield* openedIdle;
      const after = keptAfterResponse();
      const provided = Layer.merge(api.layer, after.layer);
      const beat = { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: "panel" };

      yield* withRecordedSandbox(sessionId, (name) => recordedSandboxBeat(name, beat)).pipe(
        Effect.andThen(after.run),
        Effect.provide(provided),
      );

      const stopped = yield* sandboxStoppedIfUnheld({
        userId: agent.userId,
        agentId: agent.id,
        sessionId,
      }).pipe(
        Effect.tap(() => after.run),
        Effect.provide(provided),
      );

      assert.equal(stopped, true);
      assert.equal(api.memory.state.snapshots.length, 1);
    }),
  );

  it.effect(
    "a host VM put away while the store cannot say whether a chat holds it is not recorded as put away",
    () =>
      Effect.gen(function* () {
        const { agent, sessions, mac, onHost, github } = yield* repositoryAgent(
          runnerSandboxApi(),
          relayInstallation(),
          true,
        );

        const opened = yield* onHost(
          deliveredOpen(sessions, yield* writtenLine(agent, "Check the relay.")),
        );

        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* runnerTook(agent.id);
        yield* openTurnsEnded(agent);
        yield* TestClock.adjust(Duration.seconds(1));
        const db = yield* Database;

        const [vm] = yield* db
          .select()
          .from(agentSandboxTable)
          .where(eq(agentSandboxTable.agentId, agent.id));

        assert.ok(vm !== undefined);
        let unread = 0;

        const down = Effect.fail(
          new SqlError({ reason: new UnknownError({ cause: new Error("down"), message: "down" }) }),
        );

        const holdsUnreadOncePaused: typeof db = Object.setPrototypeOf(
          {
            select: (...fields: Parameters<typeof db.select>) => {
              const readsHold = Object.keys(fields[0] ?? {}).join() === "sandboxName";

              if (!readsHold || mac.vms.get(vm.sandboxName) === SANDBOX_VM_STATE.RUNNING) {
                return db.select(...fields);
              }

              unread += 1;

              return { from: () => ({ where: () => down }) };
            },
          },
          db,
        );

        const stopped = yield* onHost(
          sandboxStoppedIfUnheld({
            userId: agent.userId,
            agentId: agent.id,
            sessionId: opened.sessionId,
          }).pipe(Effect.provideService(Database, holdsUnreadOncePaused), Effect.provide(github)),
        );

        const [after] = yield* db
          .select()
          .from(agentSandboxTable)
          .where(eq(agentSandboxTable.agentId, agent.id));

        expect({ stopped, unread }).toEqual({ stopped: false, unread: 1 });
        expect(after?.usedAt).toEqual(vm.usedAt);
      }),
  );
});
