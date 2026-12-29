import { livePageKeysIn } from "@repo/database/core/live-statement";
import { readTasksRunsOn } from "@repo/database/models/task-store";
import { workspacesWithTasks } from "@repo/database/models/workspace-store";
import { agentPin, taskPin } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import {
  agentPinSync,
  agentSync,
  conversationsSync,
  messagesSync,
  taskPinSync,
  taskSync,
} from "@repo/database/sync/tables";
import { hostedOperations } from "@repo/features/contract";
import { ORDER } from "@repo/features/live-read";
import {
  heldTaskListOf,
  TASK_LIST_READ,
  TASK_LIVE_WINDOW_MILLIS,
} from "@repo/features/task-list-live";
import { and, isNotNull, isNull, or, sql } from "drizzle-orm";
import { Effect } from "effect";
import { refreshRepositoryReads } from "../../github/repository-reads.js";
import { hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { instantParam } from "../../sync/live-param.js";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import type { LivePage } from "../live-pages.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { serve } from "../serve.js";
import {
  movedAgents,
  movedAgentsAreFew,
  movedPlans,
  withheldAgents,
  withheldTasks,
} from "./task-list-moves.js";
import {
  agentsStatement,
  HELD_COLUMNS,
  issuesStatement,
  listedAgentOf,
  liveTaskOf,
  TASK_LIST_READS,
  tasksStatement,
} from "./task-list-statements.js";

const TASKS_A_PAGE = 80;

function agentsOfPage({ keys, first }: LivePage) {
  return or(livePageKeysIn(agentTable.taskId, keys), first ? isNull(agentTable.taskId) : undefined);
}

export const tasksServed = serve(
  hostedOperations["tasks.list"],
  TASK_LIST_READ,
  (db, { userId, served, moved, page }) =>
    (ordered) => {
      const liveSince = ordered ? undefined : instantParam(served.liveSince);
      const few = moved !== undefined && movedAgentsAreFew(moved);

      return {
        tasks: tasksStatement(
          db,
          userId,
          and(
            liveSince === undefined ? undefined : liveTaskOf(userId, liveSince),
            moved === undefined ? undefined : movedPlans(moved),
            page === undefined ? undefined : livePageKeysIn(task.id, page.keys),
          ),
        ),
        agents: agentsStatement(
          db,
          userId,
          and(
            liveSince === undefined
              ? isNotNull(agentTable.taskId)
              : listedAgentOf(db, userId, liveSince, few),
            moved === undefined ? undefined : movedAgents(moved, few),
            page === undefined ? undefined : agentsOfPage(page),
          ),
          liveSince === undefined ? HELD_COLUMNS : undefined,
        ),
        issues: issuesStatement(),
      };
    },
  {
    scope: { of: LIVE_SCOPE.TASKS },
    reads: TASK_LIST_READS,
    topics: ({ userId }) => readerAndWorkspaceTopics(userId),
    input: () => ({}),
    serves: (now) => ({ liveSince: String(now - TASK_LIVE_WINDOW_MILLIS) }),
    asked: (input, userId) => Effect.as(refreshRepositoryReads(userId), input),
    answer: (rows, now, db) =>
      Effect.map(readTasksRunsOn(db), (runsOn) => heldTaskListOf(rows, now, runsOn)),
    delta: {
      anyTopic: [messagesSync, conversationsSync],
      own: {
        tasks: [taskSync, { table: taskPinSync, column: taskPin.taskId }],
        agents: [agentSync, { table: agentPinSync, column: agentPin.agentId }],
      },
      withheld: ({ userId }, moved) => ({
        tasks: withheldTasks(userId, moved),
        agents: withheldAgents(userId, moved),
      }),
      page: {
        size: TASKS_A_PAGE,
        order: [
          [task.createdAt, ORDER.DESC],
          [task.id, ORDER.DESC],
        ],
        parents: ({ userId, liveSince }, reached) => ({
          table: task,
          where: and(reached, liveTaskOf(userId, instantParam(liveSince))) ?? sql`false`,
        }),
      },
    },
    beside: ({ params }) =>
      Effect.map(
        hostedStoreOrUnavailable(workspacesWithTasks(params.userId)),
        (taskWorkspaces) => ({
          taskWorkspaces,
          liveSince: instantParam(params.liveSince).getTime(),
        }),
      ),
  },
);

export const tasksRead = tasksServed.live;
