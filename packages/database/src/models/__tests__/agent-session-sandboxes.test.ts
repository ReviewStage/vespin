import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { BOOT_PHASE, type BootPhase } from "@repo/features/agent-boot";
import {
  DEFAULT_SANDBOX_PROVIDER,
  SANDBOX_PROVIDER as PROVIDER,
  TURN_ORIGIN,
  TURN_STATUS,
  type TurnStatus,
} from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Exit, Fiber, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { agentBootTable } from "../../schemas/agent-boot.js";
import { agentRunnerRecord } from "../../schemas/agent-runner-record.js";
import { sessionClaimTable } from "../../schemas/session-claim.js";
import { turns } from "../../schemas/storage.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import {
  agentSandboxRelease,
  agentSandboxStillDeletePending,
  deletePendingAgentSandboxes,
  idleAgentSandboxes,
  pausedAgentSandboxesUnused,
  recordAgentSandboxBooting,
  recordAgentSandboxDeleted,
  recordAgentSandboxOpen,
  recordAgentSandboxPutAway,
  recordAgentSandboxUse,
} from "../agent-sandboxes.js";
import {
  forgetSessionSnapshot,
  instanceSnapshotOf,
  markSessionSnapshotTaking,
  openedSessionSandbox,
  recordSessionInstanceDeleted,
  recordSessionSandboxPaused,
  recordSessionSnapshot,
  sessionSandboxOf,
  sessionSnapshotTakingOf,
  settledSessionSandbox,
  takingSessionSandboxes,
} from "../agent-session-sandboxes.js";
import { IDLE_RUNNER_TOKEN, retireIdleRunner } from "../runner-line-store.js";
import { SESSION_CLAIM } from "../session-claims.js";

const FIXTURE_PROVIDER = "fixture-provider";

const OTHER_PROVIDER = "other-provider";

const FIXTURE_HOME = { provider: FIXTURE_PROVIDER, namespace: "" };

const PREVIEW_HOME = { provider: FIXTURE_PROVIDER, namespace: "pv000000-" };

const MIGRATION = "20261212030220_agent_session_sandbox";

const RECORDED_AT = new Date("2026-12-04T12:00:00Z");

const openSession = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

  return { userId, ask: { agentId, sessionId: `wrun_${randomUUID()}`, recordedAt: RECORDED_AT } };
});

const minting = (made: string[]) =>
  Effect.gen(function* () {
    const instanceId = `m_${randomUUID()}`;
    yield* Effect.yieldNow;
    made.push(instanceId);

    return { ...FIXTURE_HOME, instanceId };
  });

const openedOrMinted = (made: string[]) => (recorded: string | undefined) =>
  recorded === undefined
    ? Effect.map(minting(made), ({ instanceId }) => ({ instanceId, created: true }))
    : Effect.succeed({ instanceId: recorded, created: false });

const onTestClock = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const running = yield* Effect.forkChild(effect);

    while (running.pollUnsafe() === undefined) yield* TestClock.adjust(SESSION_CLAIM.POLL);

    return yield* Fiber.join(running);
  });

const opened = (at: string, home = FIXTURE_HOME) =>
  Effect.gen(function* () {
    const { userId, ask } = yield* openSession;

    const { instanceId } = yield* settledSessionSandbox(
      ask,
      home,
      Effect.map(minting([]), (made) => ({ ...made, ...home })),
    );

    yield* recordAgentSandboxOpen(ask.agentId, {
      sandboxName: instanceId,
      at: new Date(at),
      writtenBefore: new Date(at),
    });

    return {
      sandboxName: instanceId,
      agentId: ask.agentId,
      userId,
      sessionId: ask.sessionId,
    };
  });

it.layer(getTestDB())("a session's sandbox instance", (it) => {
  it.effect(
    "opened by two racing launches is made once, and the second waits for it and finds it made",
    () =>
      Effect.gen(function* () {
        const { ask } = yield* openSession;
        const made: string[] = [];

        const opened = yield* onTestClock(
          Effect.all(
            [
              openedSessionSandbox(ask, FIXTURE_HOME, openedOrMinted(made)),
              openedSessionSandbox(ask, FIXTURE_HOME, openedOrMinted(made)),
            ],
            { concurrency: "unbounded" },
          ),
        );

        assert.equal(made.length, 1);
        assert.deepEqual(
          opened.map((each) => [each.opened.instanceId, each.opened.created]),
          [
            [made[0], true],
            [made[0], false],
          ],
        );
      }),
  );

  it.effect(
    "opened anew moves the record to the new instance, keeps its saved snapshot, and drops the old instance's deleted mark",
    () =>
      Effect.gen(function* () {
        const { ask } = yield* openSession;
        const made: string[] = [];
        const first = yield* openedSessionSandbox(ask, FIXTURE_HOME, openedOrMinted(made));
        const at = new Date("2026-12-04T12:05:00Z");
        const expiresAt = new Date("2027-01-03T12:05:00Z");
        yield* recordSessionSnapshot(ask.sessionId, first.opened.instanceId, {
          id: "snap_saved",
          at,
          expiresAt,
        });
        const deletedAt = new Date("2026-12-04T12:06:00Z");
        yield* recordSessionInstanceDeleted(FIXTURE_HOME, first.opened.instanceId, deletedAt);

        assert.deepEqual(
          Option.map(yield* sessionSandboxOf(ask.sessionId), (stored) => stored.instanceDeletedAt),
          Option.some(deletedAt),
        );

        const moved = yield* openedSessionSandbox(ask, FIXTURE_HOME, () =>
          openedOrMinted(made)(undefined),
        );

        assert.equal(moved.replaced, first.opened.instanceId);
        assert.deepEqual(
          yield* sessionSandboxOf(ask.sessionId),
          Option.some({
            agentId: ask.agentId,
            provider: FIXTURE_PROVIDER,
            namespace: "",
            instanceId: made[1],
            instanceDeletedAt: null,
            snapshotId: "snap_saved",
            snapshotAt: at,
            snapshotExpiresAt: expiresAt,
          }),
        );
      }),
  );

  it.effect(
    "whose agent is deleted while it opens stays deleted, and leaves no claim on its session",
    () =>
      Effect.gen(function* () {
        const { ask } = yield* openSession;

        const ended = yield* Effect.exit(
          openedSessionSandbox(ask, FIXTURE_HOME, () =>
            Effect.as(
              Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, ask.agentId))),
              { instanceId: `m_${randomUUID()}` },
            ),
          ),
        );

        const agents = yield* Database.use((db) =>
          db.select({ id: agentTable.id }).from(agentTable).where(eq(agentTable.id, ask.agentId)),
        );

        const claims = yield* Database.use((db) =>
          db
            .select({ holder: sessionClaimTable.holder })
            .from(sessionClaimTable)
            .where(eq(sessionClaimTable.sessionId, ask.sessionId)),
        );

        assert.deepEqual(
          { failed: Exit.isFailure(ended), agents, claims },
          { failed: true, agents: [], claims: [] },
        );
      }),
  );

  it.effect("settled by two racing launches is made once, and both launches get it", () =>
    Effect.gen(function* () {
      const { ask } = yield* openSession;
      const made: string[] = [];

      const settled = yield* onTestClock(
        Effect.all(
          [
            settledSessionSandbox(ask, FIXTURE_HOME, minting(made)),
            settledSessionSandbox(ask, FIXTURE_HOME, minting(made)),
          ],
          { concurrency: "unbounded" },
        ),
      );

      assert.equal(made.length, 1);
      assert.deepEqual(
        settled.map((each) => each.instanceId),
        [made[0], made[0]],
      );
      assert.deepEqual(
        yield* sessionSandboxOf(ask.sessionId),
        Option.some({
          agentId: ask.agentId,
          provider: FIXTURE_PROVIDER,
          namespace: "",
          instanceId: made[0],
          instanceDeletedAt: null,
          snapshotId: null,
          snapshotAt: null,
          snapshotExpiresAt: null,
        }),
      );
    }),
  );

  it.effect(
    "copied from another deployment reads as foreign, is never handed back, and is replaced when opened",
    () =>
      Effect.gen(function* () {
        const { ask } = yield* openSession;
        yield* Effect.flatMap(
          SqlClient.SqlClient,
          (client) =>
            client`insert into agent_session_sandbox (session_id, agent_id, provider, instance_id, recorded_at) values (${ask.sessionId}, ${ask.agentId}, ${FIXTURE_PROVIDER}, 'agent-sandbox-production', ${ask.recordedAt})`,
        );

        assert.equal(Option.getOrUndefined(yield* sessionSandboxOf(ask.sessionId))?.namespace, "");

        const opened = yield* openedSessionSandbox(ask, PREVIEW_HOME, (recorded) =>
          Effect.succeed({ instanceId: `pv000000-${recorded ?? "minted"}` }),
        );

        assert.deepEqual(opened, {
          opened: { instanceId: "pv000000-minted" },
          replaced: undefined,
        });
        assert.equal(
          Option.getOrUndefined(yield* sessionSandboxOf(ask.sessionId))?.namespace,
          PREVIEW_HOME.namespace,
        );
      }),
  );

  it.effect(
    "of a session that ran before instances were recorded is backfilled under its sandbox's name",
    () =>
      Effect.gen(function* () {
        const {
          userId,
          ask: { agentId, sessionId },
        } = yield* openSession;

        yield* Database.use((db) =>
          db.insert(agentRunnerRecord).values({
            userId,
            sessionId,
            agentId,
            sandboxName: "agent-sandbox-written-by-the-runner",
            firstSequence: 1,
          }),
        );

        const backfill =
          (yield* migrationStatements(MIGRATION)).at(-1) ?? assert.fail("no backfill");

        yield* Effect.flatMap(SqlClient.SqlClient, (client) => client.unsafe(backfill));

        const digest = createHash("sha256").update(sessionId).digest("hex");

        assert.deepEqual(
          yield* sessionSandboxOf(sessionId),
          Option.some({
            agentId,
            provider: "vercel",
            namespace: "",
            instanceId: `agent-sandbox-${digest.slice(0, 32)}`,
            instanceDeletedAt: null,
            snapshotId: null,
            snapshotAt: null,
            snapshotExpiresAt: null,
          }),
        );
      }),
  );

  it.effect(
    "keeps a snapshot only for its instance, answers the one it replaced, and forgets only that",
    () =>
      Effect.gen(function* () {
        const { ask } = yield* openSession;
        const made: string[] = [];

        const { instanceId } = yield* settledSessionSandbox(ask, FIXTURE_HOME, minting(made));

        assert.deepEqual(
          yield* recordSessionSnapshot(ask.sessionId, "m_replaced", {
            id: "snap_stale",
            at: new Date("2026-12-04T12:00:00Z"),
            expiresAt: undefined,
          }),
          { kept: false },
        );
        assert.deepEqual(
          yield* recordSessionSnapshot(ask.sessionId, instanceId, {
            id: "snap_first",
            at: new Date("2026-12-04T12:00:00Z"),
            expiresAt: undefined,
          }),
          { kept: true, replaced: undefined },
        );
        assert.deepEqual(
          yield* recordSessionSnapshot(ask.sessionId, instanceId, {
            id: "snap_second",
            at: new Date("2026-12-04T12:00:00Z"),
            expiresAt: undefined,
          }),
          { kept: true, replaced: "snap_first" },
        );
        yield* forgetSessionSnapshot(ask.sessionId, "snap_first");

        assert.deepEqual(
          yield* instanceSnapshotOf(FIXTURE_HOME, ask.agentId, instanceId),
          Option.some({ sessionId: ask.sessionId, snapshotId: "snap_second" }),
        );
        assert.deepEqual(
          yield* instanceSnapshotOf(PREVIEW_HOME, ask.agentId, instanceId),
          Option.none(),
        );

        yield* forgetSessionSnapshot(ask.sessionId, "snap_second");

        assert.deepEqual(
          yield* instanceSnapshotOf(FIXTURE_HOME, ask.agentId, instanceId),
          Option.none(),
        );
      }),
  );

  it.effect(
    "reads as idle only the deployment's own live sandboxes of a swept agent provider, last used between the bounds, or with no lower bound before the upper, and not put away since nor being put away",
    () =>
      Effect.gen(function* () {
        const putAway = (sandbox: { sandboxName: string; sessionId: string }, at: string) =>
          recordSessionSnapshot(sandbox.sessionId, sandbox.sandboxName, {
            id: "snap_saved",
            at: new Date(at),
            expiresAt: undefined,
          });

        yield* opened("2026-12-04T11:30:00Z", { provider: OTHER_PROVIDER, namespace: "" });
        yield* opened("2026-12-04T11:31:00Z", PREVIEW_HOME);
        const old = yield* opened("2026-12-04T11:40:00Z");
        const idle = yield* opened("2026-12-04T11:52:00Z");
        yield* opened("2026-12-04T11:57:00Z");
        yield* putAway(yield* opened("2026-12-04T11:53:00Z"), "2026-12-04T11:54:00Z");
        const resumed = yield* opened("2026-12-04T11:51:00Z");
        yield* putAway(resumed, "2026-12-04T11:50:00Z");
        const onHost = yield* opened("2026-12-04T11:52:30Z");
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ sandboxProvider: PROVIDER.HOST })
            .where(eq(agentTable.id, onHost.agentId)),
        );
        const taking = yield* opened("2026-12-04T11:52:00Z");

        yield* markSessionSnapshotTaking(
          { sessionId: taking.sessionId, source: randomUUID() },
          taking.sandboxName,
          new Date("2026-12-04T11:54:00Z"),
        );

        const read = yield* idleAgentSandboxes(
          FIXTURE_HOME,
          new Date("2026-12-04T11:55:00Z"),
          new Date("2026-12-04T11:48:00Z"),
          new Date("2026-12-04T11:00:00Z"),
          10,
          [DEFAULT_SANDBOX_PROVIDER],
        );

        assert.deepEqual(read, [resumed, idle]);

        const unbounded = yield* idleAgentSandboxes(
          FIXTURE_HOME,
          new Date("2026-12-04T11:55:00Z"),
          undefined,
          new Date("2026-12-04T11:00:00Z"),
          3,
          [DEFAULT_SANDBOX_PROVIDER],
        );

        assert.deepEqual(unbounded, [old, resumed, idle]);
      }),
  );

  it.effect(
    "a sandbox is read as idle exactly when its runner can be retired, for every boot phase and turn status",
    () =>
      Effect.gen(function* () {
        const at = new Date("2026-12-04T11:50:00Z");
        const phases = [undefined, ...Object.values(BOOT_PHASE)];
        const statuses = [undefined, ...Object.values(TURN_STATUS)];

        const underWay: readonly (BootPhase | undefined)[] = [
          BOOT_PHASE.STARTING,
          BOOT_PHASE.BUILDING,
          BOOT_PHASE.HANDING_OFF,
        ];

        const standing = (phase: BootPhase | undefined, status: TurnStatus | undefined) =>
          Effect.gen(function* () {
            const sandbox = yield* opened(at.toISOString());
            const { agentId, userId, sandboxName } = sandbox;

            if (phase !== undefined) {
              yield* Database.use((db) =>
                db.insert(agentBootTable).values({ agentId, phase, phaseAt: at, deadlineAt: at }),
              );
            }

            if (status !== undefined) {
              const [agent] = yield* Database.use((db) =>
                db
                  .select({ conversationId: agentTable.conversationId })
                  .from(agentTable)
                  .where(eq(agentTable.id, agentId)),
              );

              assert.ok(agent !== undefined);
              yield* Database.use((db) =>
                db.insert(turns).values({
                  userId,
                  conversationId: agent.conversationId,
                  origin: TURN_ORIGIN.TYPED,
                  status,
                  queuedAt: at,
                }),
              );
            }

            const idle = yield* idleAgentSandboxes(
              FIXTURE_HOME,
              at,
              undefined,
              at,
              1,
              [DEFAULT_SANDBOX_PROVIDER],
              sandboxName,
            );

            const { retired } = yield* retireIdleRunner(userId, agentId, IDLE_RUNNER_TOKEN.KEPT);

            const release = yield* agentSandboxRelease(sandboxName);

            return {
              idle: idle.length === 1,
              retired,
              atWork: Option.getOrThrow(release).atWork,
            };
          });

        for (const phase of phases) {
          for (const status of statuses) {
            const atWork =
              status === undefined
                ? underWay.includes(phase)
                : status === TURN_STATUS.QUEUED || status === TURN_STATUS.RUNNING;

            assert.deepEqual(
              yield* standing(phase, status),
              { idle: !atWork, retired: !atWork, atWork },
              `boot ${phase}, turn ${status}`,
            );
          }
        }
      }),
  );

  it.effect(
    "reads as paused and unused only the deployment's own sandboxes paused since their last use and before the bound, each under its own agent's member",
    () =>
      Effect.gen(function* () {
        const usedAt = "2026-12-02T11:00:00Z";
        const pausedAt = new Date("2026-12-02T11:10:00Z");

        const pausedAs = (sandbox: { sandboxName: string; sessionId: string }, at = pausedAt) =>
          Effect.as(
            recordSessionSandboxPaused(sandbox.sessionId, sandbox.sandboxName, at),
            sandbox,
          );

        const unused = yield* opened(usedAt);
        yield* pausedAs(unused);
        const another = yield* opened(usedAt);
        yield* pausedAs(another, new Date("2026-12-02T11:20:00Z"));

        yield* pausedAs(yield* opened(usedAt, PREVIEW_HOME));
        yield* pausedAs(yield* opened(usedAt, { provider: OTHER_PROVIDER, namespace: "" }));
        yield* pausedAs(yield* opened(usedAt), new Date("2026-12-03T12:00:01Z"));
        yield* opened(usedAt);

        const usedSince = yield* opened(usedAt);
        yield* pausedAs(usedSince);
        yield* recordAgentSandboxUse({
          sandboxName: usedSince.sandboxName,
          at: new Date("2026-12-02T11:30:00Z"),
          writtenBefore: new Date("2026-12-02T11:30:00Z"),
        });

        const saving = yield* opened(usedAt);
        yield* pausedAs(saving);
        yield* markSessionSnapshotTaking(
          { sessionId: saving.sessionId, source: randomUUID() },
          saving.sandboxName,
          new Date("2026-12-04T11:59:00Z"),
        );

        const saved = yield* opened(usedAt);
        yield* recordSessionSnapshot(saved.sessionId, saved.sandboxName, {
          id: "snap_saved",
          at: pausedAt,
          expiresAt: undefined,
        });
        yield* recordAgentSandboxDeleted(FIXTURE_HOME, saved.sandboxName, pausedAt);

        const read = (limit: number) =>
          pausedAgentSandboxesUnused(FIXTURE_HOME, new Date("2026-12-03T12:00:00Z"), limit);

        assert.notEqual(unused.userId, another.userId);
        assert.deepEqual(yield* read(10), [unused, another]);
        assert.deepEqual(yield* read(1), [unused]);
      }),
  );

  it.effect(
    "reads as waiting on its delete a put-away sandbox unused since, until its delete is recorded",
    () =>
      Effect.gen(function* () {
        const putAway = (sandbox: { sandboxName: string; sessionId: string }) =>
          Effect.gen(function* () {
            const at = new Date("2026-12-04T11:55:00Z");
            const taking = { sessionId: sandbox.sessionId, source: randomUUID() };
            yield* markSessionSnapshotTaking(taking, sandbox.sandboxName, at);

            yield* recordAgentSandboxPutAway({
              ...taking,
              instanceId: sandbox.sandboxName,
              snapshotId: `snap_${randomUUID()}`,
              at,
              expiresAt: undefined,
            });
          });

        const waiting = yield* opened("2026-12-04T11:50:00Z");
        yield* putAway(waiting);
        const usedSince = yield* opened("2026-12-04T11:50:00Z");
        yield* putAway(usedSince);

        yield* recordAgentSandboxUse({
          sandboxName: usedSince.sandboxName,
          at: new Date("2026-12-04T11:56:00Z"),
          writtenBefore: new Date("2026-12-04T11:56:00Z"),
        });

        const deleted = yield* opened("2026-12-04T11:50:00Z");
        yield* putAway(deleted);
        yield* recordAgentSandboxDeleted(
          FIXTURE_HOME,
          deleted.sandboxName,
          new Date("2026-12-04T11:57:00Z"),
        );

        assert.deepEqual(yield* deletePendingAgentSandboxes(FIXTURE_HOME, 10), [
          { sandboxName: waiting.sandboxName, agentId: waiting.agentId },
        ]);
      }),
  );

  it.effect("marks a deleted instance only in the home that deleted it", () =>
    Effect.gen(function* () {
      const instanceId = `m_${randomUUID()}`;

      const savedIn = (home: typeof FIXTURE_HOME) =>
        Effect.gen(function* () {
          const { ask } = yield* openSession;
          yield* openedSessionSandbox(ask, home, () =>
            Effect.succeed({ instanceId, created: true }),
          );
          yield* recordSessionSnapshot(ask.sessionId, instanceId, {
            id: `snap_${randomUUID()}`,
            at: RECORDED_AT,
            expiresAt: undefined,
          });

          return ask.sessionId;
        });

      const deleting = yield* savedIn(FIXTURE_HOME);
      const standing = yield* savedIn(PREVIEW_HOME);
      const deletedAt = new Date("2026-12-04T12:06:00Z");

      yield* recordSessionInstanceDeleted(FIXTURE_HOME, instanceId, deletedAt);

      const deletedAtOf = (sessionId: string) =>
        Effect.map(sessionSandboxOf(sessionId), (stored) =>
          Option.map(stored, (row) => row.instanceDeletedAt),
        );

      assert.deepEqual(yield* deletedAtOf(deleting), Option.some(deletedAt));
      assert.deepEqual(yield* deletedAtOf(standing), Option.some(null));
    }),
  );

  it.effect(
    "keeps a put-away's delete pending when its session's deleted mark cannot be written",
    () =>
      Effect.gen(function* () {
        const sandbox = yield* opened("2026-12-04T11:50:00Z");
        const at = new Date("2026-12-04T11:55:00Z");
        const taking = { sessionId: sandbox.sessionId, source: randomUUID() };
        yield* markSessionSnapshotTaking(taking, sandbox.sandboxName, at);
        yield* recordAgentSandboxPutAway({
          ...taking,
          instanceId: sandbox.sandboxName,
          snapshotId: `snap_${randomUUID()}`,
          at,
          expiresAt: undefined,
        });
        const client = yield* SqlClient.SqlClient;
        yield* client.unsafe(
          "create function refuse_instance_deleted() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$",
        );
        yield* client.unsafe(
          "create trigger refuse_instance_deleted before update of instance_deleted_at on agent_session_sandbox for each row when (new.instance_deleted_at is not null) execute function refuse_instance_deleted()",
        );

        const recorded = yield* Effect.exit(
          recordAgentSandboxDeleted(FIXTURE_HOME, sandbox.sandboxName, at),
        ).pipe(
          Effect.ensuring(
            Effect.orDie(
              Effect.andThen(
                client.unsafe("drop trigger refuse_instance_deleted on agent_session_sandbox"),
                client.unsafe("drop function refuse_instance_deleted()"),
              ),
            ),
          ),
        );

        assert.equal(Exit.isFailure(recorded), true);
        assert.equal(yield* agentSandboxStillDeletePending(sandbox.sandboxName), true);

        const pendingBooting = (since: string) =>
          Effect.andThen(
            recordAgentSandboxBooting(sandbox.agentId, sandbox.sandboxName, new Date(since)),
            agentSandboxStillDeletePending(sandbox.sandboxName),
          );

        assert.equal(yield* pendingBooting("2026-12-04T11:54:00Z"), true);
        assert.equal(yield* pendingBooting("2026-12-04T11:56:00Z"), false);
      }),
  );
  it.effect(
    "reads as taking a snapshot only the deployment's own sessions marked by the bound and not yet recorded, each by the put-away that marked it first while no one held its session",
    () =>
      Effect.gen(function* () {
        const marked = (at: string, home = FIXTURE_HOME) =>
          Effect.gen(function* () {
            const sandbox = yield* opened("2026-12-04T11:40:00Z", home);
            const taking = { sessionId: sandbox.sessionId, source: randomUUID() };
            yield* markSessionSnapshotTaking(taking, sandbox.sandboxName, new Date(at));

            return { ...sandbox, taking };
          });

        const stale = yield* marked("2026-12-04T11:50:00Z");
        const fresh = yield* marked("2026-12-04T11:58:00Z");
        const elsewhere = yield* marked("2026-12-04T11:50:00Z", PREVIEW_HOME);
        const recorded = yield* marked("2026-12-04T11:50:00Z");
        const remarked = yield* marked("2026-12-04T11:49:00Z");

        const made = new Set(
          [stale, fresh, elsewhere, recorded, remarked].map((each) => each.sessionId),
        );

        yield* markSessionSnapshotTaking(
          { sessionId: remarked.sessionId, source: randomUUID() },
          remarked.sandboxName,
          new Date("2026-12-04T11:58:00Z"),
        );

        yield* recordAgentSandboxPutAway({
          ...recorded.taking,
          instanceId: recorded.sandboxName,
          snapshotId: "snap_recorded",
          at: new Date("2026-12-04T11:51:00Z"),
          expiresAt: undefined,
        });

        const read = yield* takingSessionSandboxes(
          FIXTURE_HOME,
          new Date("2026-12-04T11:55:00Z"),
          100,
        );

        const held = yield* opened("2026-12-04T11:40:00Z");

        yield* Database.use((db) =>
          db.insert(sessionClaimTable).values({
            sessionId: held.sessionId,
            holder: randomUUID(),
            heldUntil: new Date("2100-01-01T00:00:00Z"),
          }),
        );

        assert.equal(
          yield* markSessionSnapshotTaking(
            { sessionId: held.sessionId, source: randomUUID() },
            held.sandboxName,
            new Date("2026-12-04T11:50:00Z"),
          ),
          false,
        );

        assert.deepEqual(
          [
            Option.isSome(yield* sessionSnapshotTakingOf(elsewhere.sessionId, FIXTURE_HOME)),
            Option.isSome(yield* sessionSnapshotTakingOf(elsewhere.sessionId, PREVIEW_HOME)),
          ],
          [false, true],
        );

        assert.deepEqual(
          read.filter((each) => made.has(each.sessionId)),
          [
            {
              sessionId: remarked.sessionId,
              agentId: remarked.agentId,
              instanceId: remarked.sandboxName,
              takingSince: new Date("2026-12-04T11:49:00Z"),
              takingSource: remarked.taking.source,
              takingSnapshotId: null,
              takingKeepsSource: false,
            },
            {
              sessionId: stale.sessionId,
              agentId: stale.agentId,
              instanceId: stale.sandboxName,
              takingSince: new Date("2026-12-04T11:50:00Z"),
              takingSource: stale.taking.source,
              takingSnapshotId: null,
              takingKeepsSource: false,
            },
          ],
        );
      }),
  );
});
