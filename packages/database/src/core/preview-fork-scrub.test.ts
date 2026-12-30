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
import { eq, inArray } from "drizzle-orm";
import { Effect, Option, Result } from "effect";
import { expect } from "vitest";
import { createAutomation, recordAutomationRun } from "../models/automation-store.js";
import { agentTable } from "../schemas/agent.js";
import { agentQueue, queuedMessage } from "../schemas/agent-queue.js";
import { agentRunnerLeaseTable } from "../schemas/agent-runner-lease.js";
import { agentWakeupTable } from "../schemas/agent-wakeup.js";
import { automation, automationRun } from "../schemas/automation.js";
import { claudeSessionBlob, SESSION_FILE_PREFIX } from "../schemas/claude-session-entry.js";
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
  PREVIEW_FORK_SCRUB_OUTCOME,
  PREVIEW_FORK_SCRUB_REFUSAL,
  previewForkScrubHost,
  recordProductionDatabase,
  scrubForkedPreviewDatabase,
} from "./preview-fork-scrub.js";
import { Database } from "./query.js";
import { memberDb } from "./scoped-db.js";

const FORK_URL = "postgresql://fixture@ep-fork-123.example.test/neondb";

const PRODUCTION_URL = "postgresql://fixture@ep-production-789.example.test/neondb";

const PRODUCTION_POOLED_URL = "postgresql://fixture@ep-production-789-pooler.example.test/neondb";

const recordedProduction = recordProductionDatabase({ VERCEL_ENV: "production" }, PRODUCTION_URL);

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
  yield* db.insert(claudeSessionBlob).values({
    key: `${SESSION_FILE_PREFIX}/${agent.conversationId}/${randomUUID()}.jsonl.gz`,
    conversationId: agent.conversationId,
  });
  yield* db
    .insert(queuedMessage)
    .values({ id: queuedMessageId, agentId, userId, position: 0, text: "Next step" });
  yield* db
    .insert(agentQueue)
    .values({ agentId, revision: 1, pausedBecause: QUEUE_PAUSE.TURN_FAILED });
  yield* db.insert(agentWakeupTable).values({ agentId, prompt: "Check CI", dueAt: HELD_UNTIL });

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

    const files = yield* db
      .select()
      .from(claudeSessionBlob)
      .where(eq(claudeSessionBlob.conversationId, state.conversationId));

    const queued = yield* db
      .select()
      .from(queuedMessage)
      .where(eq(queuedMessage.id, state.queuedMessageId));

    const wakeups = yield* db
      .select()
      .from(agentWakeupTable)
      .where(eq(agentWakeupTable.agentId, state.agentId));

    const [queue] = yield* db
      .select({ pausedBecause: agentQueue.pausedBecause })
      .from(agentQueue)
      .where(eq(agentQueue.agentId, state.agentId));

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
      files: files.length,
      queued: queued.length,
      wakeups: wakeups.length,
      paused: queue?.pausedBecause ?? null,
      enabled: made?.enabled,
      run: run?.status,
    };
  });

const UNTOUCHED = {
  turn: TURN_STATUS.RUNNING,
  leases: 1,
  claims: 1,
  files: 1,
  queued: 1,
  wakeups: 1,
  paused: QUEUE_PAUSE.TURN_FAILED,
  enabled: true,
  run: AUTOMATION_RUN_STATUS.QUEUED,
};

const SCRUBBED = {
  turn: TURN_STATUS.CANCELED,
  leases: 0,
  claims: 0,
  files: 0,
  queued: 0,
  wakeups: 0,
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
  const host = previewForkScrubHost(environment, FORK_URL);

  expect(Result.isFailure(host) && host.failure.reason).toBe(
    PREVIEW_FORK_SCRUB_REFUSAL.NOT_PREVIEW,
  );
});

it("refuses to scrub a Preview deployment of main", () => {
  const host = previewForkScrubHost(
    { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main" },
    FORK_URL,
  );

  expect(Result.isFailure(host) && host.failure.reason).toBe(
    PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_BRANCH,
  );
});

it.each([undefined, "", "not a url"])("refuses to scrub without a database host (%s)", (url) => {
  const host = previewForkScrubHost(PREVIEW, url);

  expect(Result.isFailure(host) && host.failure.reason).toBe(
    PREVIEW_FORK_SCRUB_REFUSAL.NO_DATABASE_HOST,
  );
});

it.layer(getTestDB())("the scrub outside a Preview", (it) => {
  it.effect("leaves every cloned row as it stood", () =>
    Effect.gen(function* () {
      const state = yield* openClonedState;

      for (const environment of [{ VERCEL_ENV: "production" }, { VERCEL_ENV: "development" }, {}]) {
        const refused = yield* Effect.flip(scrubForkedPreviewDatabase(environment, FORK_URL));

        expect(refused._tag).toBe("PreviewForkScrubRefused");
      }

      expect(yield* standingOf(state)).toEqual(UNTOUCHED);
    }),
  );
});

it.layer(getTestDB())("the scrub of a database production never recorded", (it) => {
  it.effect("refuses and leaves every row as it stood", () =>
    Effect.gen(function* () {
      const state = yield* openClonedState;

      expect(yield* recordProductionDatabase({ VERCEL_ENV: "preview" }, PRODUCTION_URL)).toBe(
        undefined,
      );

      const refused = yield* Effect.flip(scrubForkedPreviewDatabase(PREVIEW, FORK_URL));

      expect(refused.reason).toBe(PREVIEW_FORK_SCRUB_REFUSAL.NO_PRODUCTION_RECORD);
      expect(yield* standingOf(state)).toEqual(UNTOUCHED);
    }),
  );
});

it.layer(getTestDB())("the scrub pointed at the production database", (it) => {
  it.effect("refuses on production's host, pooled or not, and leaves every row", () =>
    Effect.gen(function* () {
      const state = yield* openClonedState;

      yield* recordedProduction;

      for (const url of [PRODUCTION_URL, PRODUCTION_POOLED_URL]) {
        const refused = yield* Effect.flip(scrubForkedPreviewDatabase(PREVIEW, url));

        expect(refused.reason).toBe(PREVIEW_FORK_SCRUB_REFUSAL.PRODUCTION_DATABASE);
      }

      expect(yield* standingOf(state)).toEqual(UNTOUCHED);
    }),
  );
});

it.layer(getTestDB())("the scrub of a forked Preview database", (it) => {
  it.effect("settles cloned work once, and leaves what the Preview made after it", () =>
    Effect.gen(function* () {
      const cloned = yield* openClonedState;

      yield* recordedProduction;

      const first = yield* scrubForkedPreviewDatabase(PREVIEW, FORK_URL);

      expect(first).toMatchObject({
        outcome: PREVIEW_FORK_SCRUB_OUTCOME.SCRUBBED,
        databaseHost: "ep-fork-123.example.test",
      });
      expect(yield* standingOf(cloned)).toEqual(SCRUBBED);

      const made = yield* openClonedState;

      const second = yield* scrubForkedPreviewDatabase(PREVIEW, FORK_URL);

      expect(second).toEqual({
        outcome: PREVIEW_FORK_SCRUB_OUTCOME.ALREADY_SCRUBBED,
        databaseHost: "ep-fork-123.example.test",
      });
      expect(yield* standingOf(made)).toEqual(UNTOUCHED);
      expect(yield* standingOf(cloned)).toEqual(SCRUBBED);
    }),
  );

  it.effect("still scrubs a fork whose marker names another database, a paused turn included", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const cloned = yield* openClonedState;

      yield* db
        .update(turns)
        .set({ status: TURN_STATUS.PAUSED, waitsUntil: HELD_UNTIL })
        .where(eq(turns.id, cloned.turnId));

      const scrubbed = yield* scrubForkedPreviewDatabase(
        PREVIEW,
        "postgresql://fixture@ep-refork-456.example.test/neondb",
      );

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
