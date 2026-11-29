/**
 * manager-assignee.ts -- who a Manager's agent works for, read for its pull request: its task's assignee, where that is another member than the Manager's owner.
 *
 * An agent a Manager started, or one an agent under a Manager started, such
 * as an orchestrator's worker, opens its pull request as the person its task
 * is for, its assignee (`packages/service/src/agents/coder-host/pull-request.ts`).
 * Nothing is read for an agent with no Manager of its own account among its
 * starters, for a task with no assignee, for an assignee who is the
 * Manager's owner, whose pull requests open as they always did, or for an
 * assignee no longer a member of the agent's workspace, so taking someone
 * out of the workspace stops their account being used at once.
 *
 * Note that this is read only where no member stands behind the agent
 * (`actingMember`, `turn-asker.ts`): an agent acts for the member whose ask
 * reached it, relayed down its chain of agents, ahead of its task's
 * assignee, so the assignee is read for an agent whose chain no member
 * asked for, or one started before agents relayed who asked.
 */

import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, eq, ne, sql } from "drizzle-orm";
import { type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { member, user } from "../schemas/auth.js";
import { task } from "../schemas/task.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { agentReachableBy } from "./workspace-store.js";

/**
 * The condition that a Manager of the agent's own account stands among its
 * starters: the agent that started it, that agent's starter, and so on up
 * to the agent a member, an automation, or the brain started. Note that the
 * walk keeps to the agent's own account, as `started_by_agent_id` always
 * does, and that `union` drops a starter already walked, so a walk ends.
 */
const startedUnderManager = sql`exists (
  with recursive starters(id, started_by_agent_id, kind) as (
    select starter.id, starter.started_by_agent_id, starter.kind from agent starter
      where starter.id = ${agentTable.startedByAgentId} and starter.user_id = ${agentTable.userId}
    union
    select starter.id, starter.started_by_agent_id, starter.kind from agent starter
      join starters on starter.id = starters.started_by_agent_id
      where starter.user_id = ${agentTable.userId}
  )
  select 1 from starters where kind = ${AGENT_KIND.MANAGER}
)`;

const findManagerAssignee = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String, name: Schema.String }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ userId: user.id, name: user.name })
        .from(agentTable)
        .innerJoin(task, eq(task.id, agentTable.taskId))
        .innerJoin(user, eq(user.id, task.assigneeId))
        .innerJoin(
          member,
          and(
            eq(member.organizationId, agentTable.organizationId),
            eq(member.userId, task.assigneeId),
          ),
        )
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.userId, userId),
            startedUnderManager,
            agentReachableBy(userId),
            ne(task.assigneeId, agentTable.userId),
          ),
        )
        .limit(1),
    ),
});

/** The member a Manager's agent works for, by id and name. */
export interface ManagerAssignee {
  readonly userId: string;
  readonly name: string;
}

/**
 * The assignee of the account's agent's task, where a Manager of the
 * account's stands among the agent's starters and the task is assigned to another member of
 * its workspace; nothing otherwise, and nothing for an agent the account
 * does not own.
 */
export function managerAssigneeOf(
  userId: string,
  agentId: string,
): AgentStoreEffect<Option.Option<ManagerAssignee>> {
  return findManagerAssignee({ userId, agentId });
}
