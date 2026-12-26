import { AGENT_KIND } from "@repo/features/agent-wire";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { agentTable } from "../schemas/agent.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { githubRepository } from "../schemas/github-repository.js";
import { task } from "../schemas/task.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import { PRIMARY_HEAD_BRANCH, PRIMARY_REPOSITORY } from "./primary-repository.js";
import { workspaceReachableBy } from "./workspace-store.js";

function onlyRepositoryOf(organizationId: SQLWrapper): SQL<string | null> {
  return sql<
    string | null
  >`(select case when count(distinct lower(connected.name)) = 1 then min(connected.name) end from (select ${githubRepository.fullName} as name from ${workspaceRepository} inner join ${githubRepository} on ${githubRepository.id} = ${workspaceRepository.githubRepositoryId} where ${workspaceRepository.organizationId} = ${organizationId} and ${workspaceRepository.appCheckedAt} is not null union all select ${workspaceTokenRepository.repository} from ${workspaceTokenRepository} where ${workspaceTokenRepository.organizationId} = ${organizationId} and ${workspaceReachableBy(workspaceTokenRepository.addedByUserId, workspaceTokenRepository.organizationId)}) connected)`;
}

function ofFirst(column: PgColumn): SQL<string | null> {
  return sql<
    string | null
  >`(select ${column} from ${agentRepository} where ${agentRepository.agentId} = ${agentTable.id} order by ${agentRepository.position} limit 1)`;
}

const IS_MANAGER = sql`${agentTable.kind} = ${sql.raw(`'${AGENT_KIND.MANAGER}'`)}`;

export const AGENT_HOME_REPOSITORY = /* @__PURE__ */ sql<
  string | null
>`(case when ${IS_MANAGER} then ${PRIMARY_REPOSITORY} else coalesce(${ofFirst(agentRepository.repository)}, ${onlyRepositoryOf(agentTable.organizationId)}) end)`;

export const AGENT_HOME_BRANCH = /* @__PURE__ */ sql<
  string | null
>`(case when ${IS_MANAGER} then ${PRIMARY_HEAD_BRANCH} else ${ofFirst(agentRepository.headBranch)} end)`;

export const TASK_HOME_REPOSITORY = /* @__PURE__ */ sql<
  string | null
>`(coalesce(${sql`${task.repository}`}, ${onlyRepositoryOf(task.organizationId)}))`;
