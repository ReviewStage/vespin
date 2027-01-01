import { expect, it } from "@effect/vitest";
import type { PullRequestState } from "@repo/features/agent-wire";
import { CHECK_SUMMARY, type CheckSummary, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { Redis } from "../../core/redis.js";
import { agentTable } from "../../schemas/agent.js";
import { turns } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import {
  createTask,
  getTestDB,
  openAccount,
  openedPullRequest,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { bookAgentWakeup } from "../agent-wakeups.js";
import {
  claimedRedPullRequestNotice,
  openManagedPullRequestCandidates,
  redPullRequestCandidates,
  releasedRedPullRequestNotice,
} from "../red-pull-requests.js";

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
      yield* db
        .update(agentTable)
        .set({ archivedAt: new Date() })
        .where(eq(agentTable.id, archived));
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
      yield* bookAgentWakeup(waiting, { at: new Date(), prompt: "Read the checks" });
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

      yield* db.update(task).set({ status: TASK_STATUS.DONE }).where(eq(task.id, opened.taskId));

      expect(yield* redIn(opened.organizationId)).toEqual([]);

      yield* db
        .update(task)
        .set({ status: TASK_STATUS.IN_PROGRESS })
        .where(eq(task.id, opened.taskId));
      yield* db
        .update(agentTable)
        .set({ archivedAt: new Date() })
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
          at: new Date("2026-12-15T09:00:00Z"),
        });

        expect(yield* redIn(opened.organizationId)).toEqual([]);
      }),
  );

  it.effect("fill the limit past the pull requests already claimed that day", () =>
    Effect.gen(function* () {
      const opened = yield* openManagedTask;
      const agent = yield* opened.agentOnTask();
      const at = new Date("2026-12-17T14:00:00Z");

      for (const number of [11, 12, 13, 14]) {
        yield* openedPullRequest(opened.owner, agent, pullRequest(number));
      }

      const everyone = yield* redPullRequestCandidates(at, 1_000);
      const [last, ...claimed] = everyone.toReversed();
      yield* Effect.forEach(claimed, (candidate) =>
        claimedRedPullRequestNotice({ ...candidate, at }),
      );

      expect(claimed.length).toBeGreaterThanOrEqual(3);
      expect(yield* redPullRequestCandidates(at, 1)).toEqual([last]);
    }),
  );
});

const notice = {
  organizationId: "workspace-a",
  repository: "acme/api",
  number: 9,
  at: new Date("2026-12-15T14:00:00Z"),
};

it.layer(getTestDB())("a red pull request notice", (it) => {
  it.effect("is claimed once a pull request a day, whatever the repository's case", () =>
    Effect.gen(function* () {
      const later = { ...notice, repository: "ACME/api", at: new Date("2026-12-15T22:00:00Z") };

      const claims = yield* Effect.all(
        [notice, later, notice, later].map(claimedRedPullRequestNotice),
        { concurrency: "unbounded" },
      );

      expect(claims.filter((claimed) => claimed)).toHaveLength(1);
      expect(yield* claimedRedPullRequestNotice(notice)).toBe(false);
    }),
  );

  it.effect("holds back no other workspace, repository, pull request or day", () =>
    Effect.gen(function* () {
      const first = { ...notice, organizationId: "workspace-b" };

      const others = [
        { ...first, organizationId: "workspace-c" },
        { ...first, repository: "acme/web" },
        { ...first, number: 10 },
        { ...first, at: new Date("2026-12-16T00:00:00Z") },
      ];

      expect(yield* claimedRedPullRequestNotice(first)).toBe(true);
      expect(yield* Effect.forEach(others, claimedRedPullRequestNotice)).toEqual([
        true,
        true,
        true,
        true,
      ]);

      yield* releasedRedPullRequestNotice(first);
      expect(yield* claimedRedPullRequestNotice(first)).toBe(true);
      expect(yield* Effect.forEach(others, claimedRedPullRequestNotice)).toEqual([
        false,
        false,
        false,
        false,
      ]);
    }),
  );

  it.effect("is kept for 48 hours, then can be claimed again", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      const kept = { ...notice, organizationId: "workspace-kept" };
      expect(yield* claimedRedPullRequestNotice(kept)).toBe(true);
      const [key = "", ...rest] = yield* use((client) => client.keys("*workspace-kept*"));
      expect(rest).toEqual([]);
      const seconds = yield* use((client) => client.ttl(key));
      expect(seconds).toBeGreaterThan(172_700);
      expect(seconds).toBeLessThanOrEqual(172_800);

      yield* use((client) => client.pexpireat(key, 1));
      expect(yield* claimedRedPullRequestNotice(kept)).toBe(true);
    }),
  );
});
