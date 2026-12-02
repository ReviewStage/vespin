import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { SENTRY_TRIGGER_EVENT, TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { member, organization, user } from "../../schemas/auth.js";
import { getTestDB, joinWorkspace, leaveWorkspace } from "../../testing/index.js";
import {
  automationRunToAct,
  createAutomation,
  deleteAutomation,
  integrationAutomationsOn,
  listAutomationRuns,
  listAutomations,
  type NewAutomation,
  readAutomation,
  readWebhookAutomation,
  recordAutomationRun,
  settleAutomationRun,
  takeOverAutomationCommitted,
  updateAutomation,
} from "../automation-store.js";

/**
 * An account's automations and their runs, over a real dialect: made only
 * on a task the account reaches, read and changed by that account alone
 * while it still reaches the task, one run per firing however often it is
 * recorded, and a run settled once.
 *
 * Synthetic accounts, workspaces, and tasks throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** A workspace the account owns, as the organization plugin would leave the rows. */
const openWorkspace = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const organizationId = randomUUID();
    const now = yield* DateTime.nowAsDate;
    yield* db.insert(organization).values({
      id: organizationId,
      name: "Test Workspace",
      slug: `workspace-${organizationId}`,
      createdAt: now,
    });
    yield* db
      .insert(member)
      .values({ id: randomUUID(), organizationId, userId, role: "owner", createdAt: now });

    return organizationId;
  });

const nightly = (organizationId: string): NewAutomation => ({
  organizationId,
  repositories: ["acme/api"],
  name: "Nightly flaky-test sweep",
  trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "Europe/London" },
  action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Find and fix one flaky test." },
  guards: AUTOMATION_DEFAULT_GUARDS,
  nextRunAt: new Date("2026-10-15T01:00:00Z"),
  webhookSecretHash: null,
});

it.layer(getTestDB())("the automation store", (it) => {
  it.effect(
    "a webhook automation reads for a call while its owner is a member of its workspace, and its run keeps the body for its delivery alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        // Never due, so no other test's claim finds it.
        const existing = Option.getOrThrow(
          yield* createAutomation(owner, { ...nightly(workspaceId), nextRunAt: null }),
        );

        const workspace = existing.organizationId;

        const hooked = Option.getOrThrow(
          yield* createAutomation(owner, {
            ...nightly(workspaceId),
            organizationId: workspace,
            repositories: ["acme/api"],
            trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
            nextRunAt: null,
            webhookSecretHash: "ab".repeat(32),
          }),
        );

        const read = yield* readWebhookAutomation(hooked.id);
        const scheduled = yield* readWebhookAutomation(existing.id);
        const key = randomUUID();
        yield* recordAutomationRun(hooked, {
          dedupeKey: key,
          firing: { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 5 },
          payload: "hello",
          firedAt: new Date(),
        });
        const queued = yield* automationRunToAct(hooked.id, key);
        const db = yield* Database;
        yield* db.delete(member).where(eq(member.userId, owner));
        const departed = yield* readWebhookAutomation(hooked.id);

        assert.deepEqual(
          Option.map(read, (row) => row.webhookSecretHash),
          Option.some("ab".repeat(32)),
        );
        assert.ok(Option.isNone(scheduled), "an automation that is no webhook reads as none");
        assert.deepEqual(
          Option.map(queued, (run) => run.payload),
          Option.some("hello"),
        );
        assert.ok(Option.isNone(departed), "a departed owner's webhook reads as none");
      }),
  );

  it.effect(
    "an automation is made only on a workspace the account is a member of, and read, changed, and deleted by its own account alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        assert.deepEqual(
          yield* createAutomation(other, nightly(workspaceId)),
          Option.none(),
          "an account outside the workspace makes nothing on it",
        );
        const made = Option.getOrThrow(yield* createAutomation(owner, nightly(workspaceId)));
        assert.equal(made.enabled, true);
        assert.deepEqual(made.trigger, nightly(workspaceId).trigger);

        assert.deepEqual(
          (yield* listAutomations(owner)).map((each) => each.id),
          [made.id],
        );
        assert.deepEqual(yield* listAutomations(other), []);
        assert.deepEqual(yield* readAutomation(other, made.id), Option.none());
        assert.deepEqual(
          yield* updateAutomation(other, made.id, { enabled: false }),
          Option.none(),
        );
        assert.equal(yield* deleteAutomation(other, made.id), false);

        const paused = Option.getOrThrow(
          yield* updateAutomation(owner, made.id, {
            enabled: false,
            trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
          }),
        );

        assert.equal(paused.enabled, false);
        assert.equal(paused.nextRunAt, null, "a trigger that is no schedule keeps no due instant");
        assert.deepEqual(paused.trigger, { kind: AUTOMATION_TRIGGER.WEBHOOK });
        assert.equal(paused.name, made.name, "a field the change leaves out stands");

        assert.equal(yield* deleteAutomation(owner, made.id), true);
        assert.deepEqual(yield* readAutomation(owner, made.id), Option.none());
      }),
  );

  it.effect(
    "a firing records one run however often it is claimed, settles once, and is read by its own account alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;

        const made = Option.getOrThrow(
          yield* createAutomation(owner, nightly(yield* openWorkspace(owner))),
        );

        const firing = {
          dedupeKey: "2026-10-15T01:00:00.000Z",
          firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: Date.parse("2026-10-15T01:00:00Z") },
          firedAt: new Date("2026-10-15T01:00:20Z"),
        };

        const first = Option.getOrThrow(yield* recordAutomationRun(made, firing));
        const again = yield* recordAutomationRun(made, { ...firing, firedAt: new Date() });
        assert.equal(first.status, AUTOMATION_RUN_STATUS.QUEUED);
        assert.deepEqual(again, Option.none(), "the same firing claimed again records nothing");

        const skipped = yield* settleAutomationRun(first.id, {
          status: AUTOMATION_RUN_STATUS.SKIPPED,
          reason: AUTOMATION_RUN_REASON.CONCURRENCY,
        });

        const failedAfter = yield* settleAutomationRun(first.id, {
          status: AUTOMATION_RUN_STATUS.FAILED,
          reason: AUTOMATION_RUN_REASON.UNAVAILABLE,
        });

        assert.equal(skipped, true);
        assert.equal(failedAfter, false, "a run settles once");

        const history = yield* listAutomationRuns(owner, made.id);
        assert.deepEqual(
          history.map((run) => [run.status, run.reason]),
          [[AUTOMATION_RUN_STATUS.SKIPPED, AUTOMATION_RUN_REASON.CONCURRENCY]],
        );
        assert.deepEqual(yield* listAutomationRuns(other, made.id), []);
      }),
  );

  it.effect(
    "an account that leaves the workspace no longer reads, changes, or deletes its automations there, nor their runs",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;

        const made = Option.getOrThrow(
          yield* createAutomation(owner, nightly(yield* openWorkspace(owner))),
        );

        yield* recordAutomationRun(made, {
          dedupeKey: "manual-1",
          firing: { kind: AUTOMATION_FIRING.MANUAL },
          firedAt: new Date(),
        });
        yield* Database.use((db) => db.delete(member).where(eq(member.userId, owner)));

        assert.deepEqual(yield* listAutomations(owner), []);
        assert.deepEqual(yield* readAutomation(owner, made.id), Option.none());
        assert.deepEqual(
          yield* updateAutomation(owner, made.id, { enabled: false }),
          Option.none(),
        );
        assert.equal(yield* deleteAutomation(owner, made.id), false);
        assert.deepEqual(yield* listAutomationRuns(owner, made.id), []);
      }),
  );

  it.effect(
    "a Sentry delivery to one workspace finds that workspace's enabled automations on its event alone, never another's, and none of a departed creator",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const ours = yield* openWorkspace(owner);
        const theirs = yield* openWorkspace(other);

        const alert = {
          kind: AUTOMATION_TRIGGER.INTEGRATION,
          provider: TRIGGER_PROVIDER.SENTRY,
          event: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
          filters: { environment: ["production"] },
        } as const;

        const onWorkspace = (organizationId: string): NewAutomation => ({
          ...nightly(""),
          organizationId,
          repositories: ["acme/api"],
          trigger: alert,
          nextRunAt: null,
        });

        const listening = Option.getOrThrow(yield* createAutomation(owner, onWorkspace(ours)));
        yield* createAutomation(owner, {
          ...onWorkspace(ours),
          trigger: { ...alert, event: SENTRY_TRIGGER_EVENT.ISSUE_CREATED },
        });
        const paused = Option.getOrThrow(yield* createAutomation(owner, onWorkspace(ours)));
        yield* updateAutomation(owner, paused.id, { enabled: false });
        const elsewhere = Option.getOrThrow(yield* createAutomation(other, onWorkspace(theirs)));

        const found = yield* integrationAutomationsOn(
          ours,
          TRIGGER_PROVIDER.SENTRY,
          SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
          10,
        );

        const foundThere = yield* integrationAutomationsOn(
          theirs,
          TRIGGER_PROVIDER.SENTRY,
          SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
          10,
        );

        const db = yield* Database;
        yield* db.delete(member).where(eq(member.userId, owner));

        const departed = yield* integrationAutomationsOn(
          ours,
          TRIGGER_PROVIDER.SENTRY,
          SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
          10,
        );

        assert.deepEqual(
          found.map((each) => [each.id, each.trigger]),
          [[listening.id, alert]],
        );
        assert.deepEqual(
          foundThere.map((each) => each.id),
          [elsewhere.id],
        );
        assert.deepEqual(departed, []);
      }),
  );
});

it.layer(getTestDB())("the automation store's failed runs", (it) => {
  it.effect(
    "an owner or an admin takes over an automation whose creator left, which becomes theirs and stays off; nobody takes one whose creator is still here, and a member takes none",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const creator = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, creator);
        yield* joinWorkspace(workspaceId, teammate);
        const made = Option.getOrThrow(yield* createAutomation(creator, nightly(workspaceId)));

        const whileHere = yield* takeOverAutomationCommitted(owner, made.id);
        yield* leaveWorkspace(workspaceId, creator);
        const byMember = yield* takeOverAutomationCommitted(teammate, made.id);
        const byOwner = yield* takeOverAutomationCommitted(owner, made.id);

        assert.equal(Option.isNone(whileHere), true);
        assert.equal(Option.isNone(byMember), true);
        assert.deepEqual(
          Option.map(byOwner, ({ automation }) => ({
            userId: automation.userId,
            enabled: automation.enabled,
          })),
          Option.some({ userId: owner, enabled: false }),
        );
      }),
  );
});
