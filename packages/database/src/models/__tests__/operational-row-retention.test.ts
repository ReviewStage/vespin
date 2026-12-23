import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
  type AutomationFiring,
} from "@repo/features/automation-wire";
import { eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "../../origin-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import {
  AGENT_SANDBOX_STATE,
  type AgentSandboxState,
  agentSandboxTable,
} from "../../schemas/agent-sandbox.js";
import { automation, automationRun } from "../../schemas/automation.js";
import { runnerLine } from "../../schemas/runner-line.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  countReleasedAgentSandboxes,
  countRunnerLinesOfArchivedAgents,
  countUnusedAutomationRuns,
  deleteReleasedAgentSandboxes,
  deleteRunnerLinesOfArchivedAgents,
  deleteUnusedAutomationRuns,
} from "../operational-row-retention.js";
import { linkOrigins, readSubjectOrigins, recordOrigin } from "../origins.js";
import { recordSandboxOwner, sandboxOwner } from "../sandbox-owners.js";
import { createTask } from "../task-store.js";

const BEFORE = new Date("2026-06-01T00:00:00Z");

const OLD = new Date("2026-05-01T00:00:00Z");

const RECENT = new Date("2026-06-02T00:00:00Z");

const LIMIT = 100;

const SCHEDULED: AutomationFiring = { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 };

const FROM_WEBHOOK: AutomationFiring = { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 2 };

const openOwner = Effect.gen(function* () {
  const userId = yield* openAccount;

  return { userId, workspaceId: yield* openWorkspace(userId) };
});

type Owner = Effect.Success<typeof openOwner>;

const agentWithLines = (owner: Owner, archivedAt: Date | null, lines: number) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const agentId = yield* openAgentOnOwnTask(owner.userId, owner.workspaceId);

    yield* db.update(agentTable).set({ archivedAt }).where(eq(agentTable.id, agentId));
    yield* db.insert(runnerLine).values(
      Array.from({ length: lines }, () => ({
        agentId,
        userId: owner.userId,
        launch: 1,
        text: "{}",
        createdAt: OLD,
      })),
    );

    return agentId;
  });

const sandboxOf = (
  agentId: string,
  row: {
    readonly state: AgentSandboxState;
    readonly usedAt: Date;
    readonly deletePendingSince?: Date;
    readonly bootingSince?: Date;
  },
) =>
  Effect.gen(function* () {
    const sandboxName = `sandbox-${randomUUID()}`;

    yield* Database.use((db) =>
      db.insert(agentSandboxTable).values({ sandboxName, agentId, ...row }),
    );

    return sandboxName;
  });

const openAutomation = (owner: Owner) =>
  Effect.gen(function* () {
    const id = randomUUID();

    yield* Database.use((db) =>
      db.insert(automation).values({
        id,
        userId: owner.userId,
        organizationId: owner.workspaceId,
        name: "Runway sweep",
        enabled: true,
        triggerKind: AUTOMATION_TRIGGER.SCHEDULE,
        trigger: {
          kind: AUTOMATION_TRIGGER.SCHEDULE,
          cron: "0 2 * * *",
          timezone: "Europe/London",
        },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
        guards: AUTOMATION_DEFAULT_GUARDS,
      }),
    );

    return id;
  });

const runOf = (
  owner: Owner,
  automationId: string,
  settledAt: Date | null,
  row: {
    readonly firing?: AutomationFiring;
    readonly agentId?: string;
    readonly taskId?: string;
  } = {},
) =>
  Effect.gen(function* () {
    const id = randomUUID();

    yield* Database.use((db) =>
      db.insert(automationRun).values({
        id,
        automationId,
        userId: owner.userId,
        dedupeKey: id,
        firing: SCHEDULED,
        status: settledAt === null ? AUTOMATION_RUN_STATUS.QUEUED : AUTOMATION_RUN_STATUS.STARTED,
        firedAt: settledAt ?? OLD,
        settledAt,
        ...row,
      }),
    );

    return id;
  });

it.layer(getTestDB())("operational row retention", (it) => {
  it.effect(
    "deletes runner lines only of agents archived before the cutoff, a batch at a time",
    () =>
      Effect.gen(function* () {
        const owner = yield* openOwner;
        const archived = yield* agentWithLines(owner, OLD, 3);
        const justArchived = yield* agentWithLines(owner, RECENT, 1);
        const live = yield* agentWithLines(owner, null, 1);

        expect(yield* countRunnerLinesOfArchivedAgents(BEFORE, LIMIT)).toBe(3);
        expect(yield* countRunnerLinesOfArchivedAgents(BEFORE, 2)).toBe(2);
        expect(yield* deleteRunnerLinesOfArchivedAgents(BEFORE, 2)).toBe(2);
        expect(yield* deleteRunnerLinesOfArchivedAgents(BEFORE, 2)).toBe(1);
        expect(yield* deleteRunnerLinesOfArchivedAgents(BEFORE, 2)).toBe(0);

        const kept = yield* Database.use((db) =>
          db
            .select({ agentId: runnerLine.agentId })
            .from(runnerLine)
            .where(inArray(runnerLine.agentId, [archived, justArchived, live])),
        );

        expect(kept.map(({ agentId }) => agentId).toSorted()).toEqual(
          [justArchived, live].toSorted(),
        );
      }),
  );

  it.effect("deletes long-released sandbox rows, keeping any still up and every owner record", () =>
    Effect.gen(function* () {
      const { RELEASED, RELEASING, LIVE } = AGENT_SANDBOX_STATE;
      const owner = yield* openOwner;
      const agentId = yield* openAgentOnOwnTask(owner.userId, owner.workspaceId);
      const released = yield* sandboxOf(agentId, { state: RELEASED, usedAt: OLD });

      yield* recordSandboxOwner({
        sandboxName: released,
        organizationId: owner.workspaceId,
        agentId,
        userId: owner.userId,
        createdAt: OLD,
      });

      const standing = [
        yield* sandboxOf(agentId, { state: LIVE, usedAt: OLD }),
        yield* sandboxOf(agentId, { state: RELEASING, usedAt: OLD }),
        yield* sandboxOf(agentId, { state: RELEASED, usedAt: RECENT }),
        yield* sandboxOf(agentId, { state: RELEASED, usedAt: OLD, bootingSince: RECENT }),
        yield* sandboxOf(agentId, { state: RELEASED, usedAt: OLD, deletePendingSince: OLD }),
      ];

      expect(yield* countReleasedAgentSandboxes(BEFORE, LIMIT)).toBe(1);
      expect(yield* deleteReleasedAgentSandboxes(BEFORE, LIMIT)).toBe(1);

      const kept = yield* Database.use((db) =>
        db
          .select({ name: agentSandboxTable.sandboxName })
          .from(agentSandboxTable)
          .where(eq(agentSandboxTable.agentId, agentId)),
      );

      expect(kept.map(({ name }) => name).toSorted()).toEqual(standing.toSorted());
      expect(Option.isSome(yield* sandboxOwner(released))).toBe(true);
    }),
  );

  it.effect(
    "deletes settled automation runs nothing leans on, keeping each automation's newest",
    () =>
      Effect.gen(function* () {
        const owner = yield* openOwner;
        const automationId = yield* openAutomation(owner);
        const agentId = yield* openAgentOnOwnTask(owner.userId, owner.workspaceId);

        const { id: taskId } = yield* createTask(owner.userId, {
          organizationId: owner.workspaceId,
          name: "Ship it",
        });

        const quiet = yield* openAutomation(owner);
        const unused = yield* runOf(owner, automationId, OLD);
        const reachedAgent = yield* runOf(owner, automationId, OLD, { agentId });
        const startedAgent = yield* runOf(owner, automationId, OLD);
        const namedByTask = yield* runOf(owner, automationId, OLD);

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ automationRunId: startedAgent })
            .where(eq(agentTable.id, agentId)),
        );

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.AUTOMATION_RUN, runId: namedByTask },
          requesterUserId: null,
        });

        yield* recordOrigin({
          source: { kind: ORIGIN_KIND.AUTOMATION_RUN, runId: unused },
          requesterUserId: null,
        });

        const subject = { kind: ORIGIN_SUBJECT.TASK, taskId };

        yield* linkOrigins(subject, [{ originId, how: ORIGIN_LINK_HOW.NAMED }]);

        const standing = [
          startedAgent,
          namedByTask,
          yield* runOf(owner, automationId, OLD, { taskId }),
          yield* runOf(owner, automationId, OLD, { agentId, firing: FROM_WEBHOOK }),
          yield* runOf(owner, automationId, null),
          yield* runOf(owner, automationId, RECENT),
          yield* runOf(owner, quiet, OLD),
        ];

        expect(yield* countUnusedAutomationRuns(BEFORE, LIMIT)).toBe(2);
        expect(yield* deleteUnusedAutomationRuns(BEFORE, LIMIT)).toBe(2);

        const kept = yield* Database.use((db) =>
          db
            .select({ id: automationRun.id })
            .from(automationRun)
            .where(inArray(automationRun.id, [unused, reachedAgent, ...standing])),
        );

        expect(kept.map(({ id }) => id).toSorted()).toEqual(standing.toSorted());
        expect(yield* readSubjectOrigins(owner.userId, subject)).toHaveLength(1);
      }),
  );
});
