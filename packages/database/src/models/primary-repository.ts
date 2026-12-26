import { and, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { agentTable } from "../schemas/agent.js";
import { agentRepository } from "../schemas/agent-repository.js";

export const PRIMARY_POSITION = 0;

interface AgentRow {
  readonly id: SQLWrapper;
}

function ofPrimary(column: PgColumn, agent: AgentRow): SQL<string | null> {
  return sql<
    string | null
  >`(select ${column} from ${agentRepository} where ${agentRepository.agentId} = ${agent.id} and ${agentRepository.position} = ${sql.raw(String(PRIMARY_POSITION))})`;
}

export function primaryRepositoryOf(agent: AgentRow): SQL<string | null> {
  return ofPrimary(agentRepository.repository, agent);
}

export const PRIMARY_REPOSITORY = /* @__PURE__ */ primaryRepositoryOf(agentTable);

export const PRIMARY_HEAD_BRANCH = /* @__PURE__ */ ofPrimary(
  agentRepository.headBranch,
  agentTable,
);

export const PRIMARY_BASE_BRANCH = /* @__PURE__ */ ofPrimary(
  agentRepository.baseBranch,
  agentTable,
);

export const JOINS_PRIMARY_REPOSITORY = /* @__PURE__ */ and(
  eq(agentRepository.agentId, agentTable.id),
  eq(agentRepository.position, PRIMARY_POSITION),
);
