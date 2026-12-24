import { liveKeysIn } from "@repo/database/core/live-statement";
import { taskReachableBy, workspacesWithTasks } from "@repo/database/models/workspace-store";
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
import { ORDER } from "@repo/features/live-read";
import { TASK_LIST_READ, TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import { and, isNull, or, sql } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { instantParam } from "../../sync/live-param.js";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { movedAgents, movedPlans, withheldAgents, withheldTasks } from "./task-list-moves.js";
import {
  agentsStatement,
  issuesStatement,
  listedAgentOf,
  liveTaskOf,
  TASK_LIST_TABLES,
  tasksStatement,
} from "./task-list-statements.js";
import { lostReach, TASK_ADMISSION_TABLES } from "./task-reach.js";

const TASKS_A_PAGE = 80;

export const tasksRead = bindLiveRead(TASK_LIST_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  serve: () =>
    Effect.map(Clock.currentTimeMillis, (now) => ({
      liveSince: String(now - TASK_LIVE_WINDOW_MILLIS),
    })),
  statements: ({ userId, liveSince }) => {
    const since = instantParam(liveSince);

    return {
      tasks: tasksStatement(userId, liveTaskOf(userId, since)),
      agents: agentsStatement(userId, listedAgentOf(userId, since)),
      issues: issuesStatement(),
    };
  },
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [messagesSync, conversationsSync],
    own: {
      tasks: [taskSync, { table: taskPinSync, column: taskPin.taskId }],
      agents: [agentSync, { table: agentPinSync, column: agentPin.agentId }],
    },
    withheld: ({ userId }, moved) => ({
      tasks: withheldTasks(userId, moved),
      agents: withheldAgents(userId, moved),
    }),
    lost: ({ userId }, moved) => lostReach(userId, moved),
    statements: ({ userId, liveSince }, moved) => {
      const since = instantParam(liveSince);

      return {
        tasks: tasksStatement(
          userId,
          and(liveTaskOf(userId, since), movedPlans(moved)) ?? sql`false`,
        ),
        agents: agentsStatement(
          userId,
          and(listedAgentOf(userId, since), movedAgents(moved)) ?? sql`false`,
        ),
        issues: issuesStatement(),
      };
    },
    page: {
      size: TASKS_A_PAGE,
      order: [
        [task.createdAt, ORDER.DESC],
        [task.id, ORDER.DESC],
      ],
      parents: ({ userId, liveSince }) => ({
        table: task,
        where:
          and(taskReachableBy(userId), liveTaskOf(userId, instantParam(liveSince))) ?? sql`false`,
      }),
      statements: (params, { keys, first }) => {
        const { userId } = params;
        const since = instantParam(params.liveSince);

        const ofPage = or(
          liveKeysIn(agentTable.taskId, keys),
          first ? isNull(agentTable.taskId) : undefined,
        );

        return {
          tasks: tasksStatement(
            userId,
            and(liveTaskOf(userId, since), liveKeysIn(task.id, keys)) ?? sql`false`,
          ),
          agents: agentsStatement(userId, and(listedAgentOf(userId, since), ofPage) ?? sql`false`),
          issues: issuesStatement(),
        };
      },
    },
  },
  beside: ({ params }) =>
    Effect.map(hostedStoreOrUnavailable(workspacesWithTasks(params.userId)), (taskWorkspaces) => ({
      taskWorkspaces,
      liveSince: instantParam(params.liveSince).getTime(),
    })),
});
