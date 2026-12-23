import { expect, it } from "@effect/vitest";
import type { PullRequestState } from "@repo/features/agent-wire";
import { CHECK_SUMMARY, type CheckSummary, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { agentWakeupTable } from "../../schemas/agent-wakeup.js";
import { turns } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import {
  archivedOn,
  doneOn,
  getTestDB,
  openAccount,
  openedPullRequest,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import {
  claimedRedPullRequestNotice,
  openManagedPullRequestCandidates,
  redPullRequestCandidates,
} from "../red-pull-requests.js";
import { createTask } from "../task-store.js";

const pullRequest = (
  number: number,
  state: PullRequestState = PULL_REQUEST_STATE.OPEN,
  checks: CheckSummary = CHECK_SUMMARY.FAILING,
) => ({
  number,
  title: `Fix ${number}`,
  url: `https://github.com/acme/api/pull/${number}`,
  state,
  checks,
  additions: 1,
  deletions: 1,
  changedFiles: 1,
});

const openManagedTask = Effect.gen(function* () {
  const db = yield* Database;
  const owner = yield* openAccount;
  const organizationId = yield* openWorkspace(owner);
  const manager = yield* openManagerAgent(owner, organizationId);
  const { id: taskId } = yield* createTask(owner, { organizationId, name: "Flaky tests" });
  yield* db.update(task).set({ managerAgentId: manager.id }).where(eq(task.id, taskId));

  const agentOnTask = () => openTaskAgent(owner, organizationId, taskId);

  return { owner, organizationId, taskId, managerId: manager.id, agentOnTask };
});

const redIn = (organizationId: string) =>
  Effect.map(redPullRequestCandidates(new Date("2026-12-15T14:00:00Z"), 1_000), (rows) =>
    rows
      .filter((row) => row.organizationId === organizationId)
      .map((row) => row.number)
      .toSorted((one, other) => one - other),
  );

const openIn = (organizationId: string) =>
  Effect.map(openManagedPullRequestCandidates(new Date("2026-12-15T14:00:00Z"), 1_000), (rows) =>
    rows
      .filter((row) => row.organizationId === organizationId)
      .map((row) => row.number)
      .toSorted((one, other) => one - other),
  );

it.layer(getTestDB())("red pull request candidates", (it) => {
  it.effect("are the open, failing pull requests on a Manager's tasks no agent is at work on", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const opened = yield* openManagedTask;
      const { owner } = opened;

      const idle = yield* opened.agentOnTask();
      yield* openedPullRequest(owner, idle, pullRequest(1));
      yield* openedPullRequest(owner, idle, pullRequest(2, PULL_REQUEST_STATE.DRAFT));
      yield* openedPullRequest(owner, idle, pullRequest(3, PULL_REQUEST_STATE.CLOSED));
      yield* openedPullRequest(
        owner,
        idle,
        pullRequest(4, PULL_REQUEST_STATE.OPEN, CHECK_SUMMARY.PASSING),
      );

      const archived = yield* opened.agentOnTask();
      yield* db.update(agentTable).set(archivedOn(new Date())).where(eq(agentTable.id, archived));
      yield* openedPullRequest(owner, archived, pullRequest(5));

      const running = yield* opened.agentOnTask();

      const [runningAgent] = yield* db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, running));

      if (runningAgent === undefined) return yield* Effect.die("the agent just written is gone");
      yield* db.insert(turns).values({
        userId: owner,
        conversationId: runningAgent.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.RUNNING,
        queuedAt: new Date(),
        startedAt: new Date(),
      });
      yield* openedPullRequest(owner, running, pullRequest(6));
      yield* openedPullRequest(owner, idle, pullRequest(6));

      const waiting = yield* opened.agentOnTask();
      yield* db
        .insert(agentWakeupTable)
        .values({ agentId: waiting, prompt: "Read the checks", dueAt: new Date() });
      yield* openedPullRequest(owner, waiting, pullRequest(7));

      expect(yield* redIn(opened.organizationId)).toEqual([1, 5]);
      expect(yield* openIn(opened.organizationId)).toEqual([1, 4, 5]);
    }),
  );

  it.effect("leave out tasks with no live Manager and settled tasks", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const opened = yield* openManagedTask;
      const agent = yield* opened.agentOnTask();
      yield* openedPullRequest(opened.owner, agent, pullRequest(8));

      expect(yield* redIn(opened.organizationId)).toEqual([8]);

      yield* db.update(task).set(doneOn(new Date())).where(eq(task.id, opened.taskId));

      expect(yield* redIn(opened.organizationId)).toEqual([]);

      yield* db
        .update(task)
        .set({ status: TASK_STATUS.IN_PROGRESS, completedAt: null, doneBy: null })
        .where(eq(task.id, opened.taskId));
      yield* db
        .update(agentTable)
        .set(archivedOn(new Date()))
        .where(eq(agentTable.id, opened.managerId));

      expect(yield* redIn(opened.organizationId)).toEqual([]);
    }),
  );

  it.effect(
    "never name a Manager from another workspace, and drop a pull request once it is claimed that day",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const opened = yield* openManagedTask;
        const agent = yield* opened.agentOnTask();
        yield* openedPullRequest(opened.owner, agent, pullRequest(10));
        const outsider = yield* openAccount;
        const outsidersManager = yield* openManagerAgent(outsider);

        yield* db
          .update(task)
          .set({ managerAgentId: outsidersManager.id })
          .where(eq(task.id, opened.taskId));

        expect(yield* redIn(opened.organizationId)).toEqual([]);

        yield* db
          .update(task)
          .set({ managerAgentId: opened.managerId })
          .where(eq(task.id, opened.taskId));
        yield* claimedRedPullRequestNotice({
          organizationId: opened.organizationId,
          repository: "ACME/api",
          number: 10,
          managerAgentId: opened.managerId,
          at: new Date("2026-12-15T09:00:00Z"),
        });

        expect(yield* redIn(opened.organizationId)).toEqual([]);
      }),
  );

  it.effect("are claimed once a pull request a day, whatever the repository's case", () =>
    Effect.gen(function* () {
      const opened = yield* openManagedTask;

      const claim = (repository: string, at: string) =>
        claimedRedPullRequestNotice({
          organizationId: opened.organizationId,
          repository,
          number: 9,
          managerAgentId: opened.managerId,
          at: new Date(at),
        });

      expect(yield* claim("acme/api", "2026-12-15T14:00:00Z")).toBe(true);
      expect(yield* claim("ACME/api", "2026-12-15T22:00:00Z")).toBe(false);
      expect(yield* claim("acme/api", "2026-12-16T14:00:00Z")).toBe(true);
    }),
  );
});
