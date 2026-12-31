import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { TURN_STATUS, TURN_UNFINISHED } from "@repo/wire";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { Effect, Option, Result } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { expect } from "vitest";
import { bookAgentWakeup } from "../models/agent-wakeups.js";
import { createAutomation, recordAutomationRun } from "../models/automation-store.js";
import { appendSessionSegment } from "../models/claude-session-segments.js";
import { agentTable } from "../schemas/agent.js";
import { queuedMessage } from "../schemas/agent-queue.js";
import { agentRunnerLeaseTable } from "../schemas/agent-runner-lease.js";
import { attachmentBlobTombstone } from "../schemas/attachment-blob-tombstone.js";
import { automation, automationRun } from "../schemas/automation.js";
import { claudeSessionBlob, claudeSessionSegment } from "../schemas/claude-session-segment.js";
import { sessionClaimTable } from "../schemas/session-claim.js";
import { turns } from "../schemas/storage.js";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openRunningTurn,
  openWorkspace,
} from "../testing/index.js";
import {
  confirmProductionBranch,
  PREVIEW_FORK_SCRUB_OUTCOME,
  PREVIEW_FORK_SCRUB_REFUSAL,
  PRODUCTION_NEON_BRANCH,
  previewForkBranch,
  scrubForkedPreviewDatabase,
} from "./preview-fork-scrub.js";
import { Database } from "./query.js";
import { memberDb } from "./scoped-db.js";

const FORK_BRANCH = "br-fixture-fork-123";

const connectedTo = (branch: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`select set_config('neon.branch_id', ${branch}, false)`;
  });

const PREVIEW = { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "fix/flaky-tests" };

const HELD_UNTIL = new Date("2100-01-01T00:00:00Z");

const openClonedState = Effect.gen(function* () {
  const db = yield* Database;
  const userId = yield* openAccount;
  const organizationId = yield* openWorkspace(userId);
  const agentId = yield* openAgentOnOwnTask(userId, organizationId);

  const [agent] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  if (agent === undefined) return yield* Effect.die("the agent just written is gone");

  const turnId = yield* openRunningTurn({ userId, conversationId: agent.conversationId }, []);
  const sessionId = `session_${randomUUID()}`;
  const queuedMessageId = randomUUID();

  yield* db
    .insert(agentRunnerLeaseTable)
    .values({ agentId, holder: randomUUID(), heldUntil: HELD_UNTIL });
  yield* db
    .insert(sessionClaimTable)
    .values({ sessionId, holder: randomUUID(), heldUntil: HELD_UNTIL });
  yield* db
    .insert(queuedMessage)
    .values({ id: queuedMessageId, agentId, userId, position: 0, text: "Next step" });
  yield* db
    .update(agentTable)
    .set({ queueRevision: 1, queuePausedBecause: QUEUE_PAUSE.TURN_FAILED })
    .where(eq(agentTable.id, agentId));
  yield* appendSessionSegment(
    { userId, conversationId: agent.conversationId },
    { projectKey: "-workspace-repository", sessionId },
    {
      blobKey: `session-segments/${randomUUID()}`,
      byteCount: 1,
      asideByteCount: 0,
      mcpPrefixes: [],
      entries: [],
    },
  );
  yield* db.insert(attachmentBlobTombstone).values({ key: `attachments/${agentId}` });
  yield* bookAgentWakeup(agentId, { at: HELD_UNTIL, prompt: "Check CI" });

  const made = Option.getOrThrow(
    yield* createAutomation(yield* memberDb(userId), {
      organizationId,
      name: "Nightly check",
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check status." },
      guards: AUTOMATION_DEFAULT_GUARDS,
      nextRunAt: null,
      webhookSecretHash: null,
    }),
  );

  const run = Option.getOrThrow(
    yield* recordAutomationRun(made, {
      dedupeKey: randomUUID(),
      firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
      firedAt: new Date(1_000),
    }),
  );

  return {
    userId,
    agentId,
    conversationId: agent.conversationId,
    turnId,
    sessionId,
    queuedMessageId,
    automationId: made.id,
    automationRunId: run.id,
  };
});

type ClonedState = Effect.Success<typeof openClonedState>;

const standingOf = (state: ClonedState) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [turn] = yield* db
      .select({ status: turns.status })
      .from(turns)
      .where(eq(turns.id, state.turnId));

    const leases = yield* db
      .select()
      .from(agentRunnerLeaseTable)
      .where(eq(agentRunnerLeaseTable.agentId, state.agentId));

    const claims = yield* db
      .select()
      .from(sessionClaimTable)
      .where(eq(sessionClaimTable.sessionId, state.sessionId));

    const queued = yield* db
      .select()
      .from(queuedMessage)
      .where(eq(queuedMessage.id, state.queuedMessageId));

    const wakeups = yield* db
      .select({ id: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, state.agentId), isNotNull(agentTable.wakeupState)));

    const segments = yield* db
      .select({ blobKey: claudeSessionSegment.blobKey })
      .from(claudeSessionSegment)
      .innerJoin(claudeSessionBlob, eq(claudeSessionBlob.key, claudeSessionSegment.blobKey))
      .where(eq(claudeSessionSegment.conversationId, state.conversationId));

    const tombstones = yield* db
      .select()
      .from(attachmentBlobTombstone)
      .where(eq(attachmentBlobTombstone.key, `attachments/${state.agentId}`));

    const [queue] = yield* db
      .select({ pausedBecause: agentTable.queuePausedBecause })
      .from(agentTable)
      .where(eq(agentTable.id, state.agentId));

    const [made] = yield* db
      .select({ enabled: automation.enabled })
      .from(automation)
      .where(eq(automation.id, state.automationId));

    const [run] = yield* db
      .select({ status: automationRun.status })
      .from(automationRun)
      .where(eq(automationRun.id, state.automationRunId));

    return {
      turn: turn?.status,
      leases: leases.length,
      claims: claims.length,
      queued: queued.length,
      wakeups: wakeups.length,
      segments: segments.length,
      tombstones: tombstones.length,
      paused: queue?.pausedBecause ?? null,
      enabled: made?.enabled,
      run: run?.status,
    };
  });

const UNTOUCHED = {
  turn: TURN_STATUS.RUNNING,
  leases: 1,
  claims: 1,
  queued: 1,
  wakeups: 1,
  segments: 1,
  tombstones: 1,
  paused: QUEUE_PAUSE.TURN_FAILED,
  enabled: true,
  run: AUTOMATION_RUN_STATUS.QUEUED,
};

const SCRUBBED = {
  turn: TURN_STATUS.CANCELED,
  leases: 0,
  claims: 0,
  queued: 0,
  wakeups: 0,
  segments: 0,
  tombstones: 0,
  paused: null,
  enabled: false,
  run: AUTOMATION_RUN_STATUS.SKIPPED,
};

it.each([
  { name: "production", environment: { VERCEL_ENV: "production" } },
  { name: "development", environment: { VERCEL_ENV: "development" } },
  { name: "unset", environment: {} },
  { name: "padded preview", environment: { VERCEL_ENV: " preview " } },
  { name: "uppercase preview", environment: { VERCEL_ENV: "Preview" } },
])("refuses to scrub where VERCEL_ENV is $name", ({ environment }) => {
  const branch = previewForkBranch(environment, FORK_BRANCH);

  expect(Result.isFailure(branch) && branch.failure.reason).toBe(
    PREVIEW_FORK_SCRUB_REFUSAL.NOT_PREVIEW,
  );
});

it("refuses to scrub a Preview deployment of main", () => {
  const branch = previewForkBranch(
    { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main" },
    FORK_BRANCH,
  );

  expect(Result.isFailure(branch) && branch.failure.reason).toBe(
    PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_BRANCH,
  );
});

it.layer(getTestDB())("the scrub outside a Preview", (it) => {
  it.effect("leaves every cloned row as it stood", () =>
    Effect.gen(function* () {
      const state = yield* openClonedState;

      yield* connectedTo(FORK_BRANCH);

      for (const environment of [{ VERCEL_ENV: "production" }, { VERCEL_ENV: "development" }, {}]) {
        const refused = yield* Effect.flip(scrubForkedPreviewDatabase(environment));

        expect(refused.reason).toBe(PREVIEW_FORK_SCRUB_REFUSAL.NOT_PREVIEW);
      }

      expect(yield* standingOf(state)).toEqual(UNTOUCHED);
    }),
  );
});

it.layer(getTestDB())("the scrub of a database that is no known fork", (it) => {
  it.effect("refuses where the database names no Neon branch, and leaves every row", () =>
    Effect.gen(function* () {
      const state = yield* openClonedState;

      const unset = yield* Effect.flip(scrubForkedPreviewDatabase(PREVIEW));

      expect(unset.reason).toBe(PREVIEW_FORK_SCRUB_REFUSAL.NO_NEON_BRANCH);

      yield* connectedTo("");

      const empty = yield* Effect.flip(scrubForkedPreviewDatabase(PREVIEW));

      expect(empty.reason).toBe(PREVIEW_FORK_SCRUB_REFUSAL.NO_NEON_BRANCH);
      expect(yield* standingOf(state)).toEqual(UNTOUCHED);
    }),
  );

  it.effect("refuses on production's Neon branch, and leaves every row", () =>
    Effect.gen(function* () {
      const state = yield* openClonedState;

      yield* connectedTo(PRODUCTION_NEON_BRANCH);

      const refused = yield* Effect.flip(scrubForkedPreviewDatabase(PREVIEW));

      expect(refused.reason).toBe(PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_DATABASE);
      expect(yield* standingOf(state)).toEqual(UNTOUCHED);
    }),
  );
});

it.layer(getTestDB())("a production build", (it) => {
  it.effect("fails where production left the Neon branch the scrub refuses", () =>
    Effect.gen(function* () {
      const production = { VERCEL_ENV: "production" };

      expect((yield* Effect.flip(confirmProductionBranch(production)))._tag).toBe(
        "ProductionBranchMoved",
      );

      yield* connectedTo(FORK_BRANCH);

      expect((yield* Effect.flip(confirmProductionBranch(production)))._tag).toBe(
        "ProductionBranchMoved",
      );

      yield* confirmProductionBranch(PREVIEW);
      yield* connectedTo(PRODUCTION_NEON_BRANCH);
      yield* confirmProductionBranch(production);
    }),
  );
});

it.layer(getTestDB())("the scrub of a forked Preview database", (it) => {
  it.effect("settles cloned work once, and leaves what the Preview made after it", () =>
    Effect.gen(function* () {
      const cloned = yield* openClonedState;

      yield* connectedTo(FORK_BRANCH);

      const first = yield* scrubForkedPreviewDatabase(PREVIEW);

      expect(first).toMatchObject({
        outcome: PREVIEW_FORK_SCRUB_OUTCOME.SCRUBBED,
        neonBranch: FORK_BRANCH,
      });
      expect(yield* standingOf(cloned)).toEqual(SCRUBBED);

      const made = yield* openClonedState;

      const second = yield* scrubForkedPreviewDatabase(PREVIEW);

      expect(second).toEqual({
        outcome: PREVIEW_FORK_SCRUB_OUTCOME.ALREADY_SCRUBBED,
        neonBranch: FORK_BRANCH,
      });
      expect(yield* standingOf(made)).toEqual(UNTOUCHED);
      expect(yield* standingOf(cloned)).toEqual(SCRUBBED);
    }),
  );

  it.effect("still scrubs a fork whose marker names another branch, a paused turn included", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const cloned = yield* openClonedState;

      yield* db
        .update(turns)
        .set({ status: TURN_STATUS.PAUSED, waitsUntil: HELD_UNTIL })
        .where(eq(turns.id, cloned.turnId));

      yield* connectedTo("br-fixture-refork-456");

      const scrubbed = yield* scrubForkedPreviewDatabase(PREVIEW);

      expect(scrubbed.outcome).toBe(PREVIEW_FORK_SCRUB_OUTCOME.SCRUBBED);
      expect(yield* standingOf(cloned)).toEqual(SCRUBBED);

      const open = yield* db
        .select({ id: turns.id })
        .from(turns)
        .where(inArray(turns.status, [...TURN_UNFINISHED]));

      expect(open).toEqual([]);
    }),
  );
});
