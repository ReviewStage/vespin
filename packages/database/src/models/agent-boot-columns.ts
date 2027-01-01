import type { BootFailure, BootPhase, BootStep } from "@repo/features/agent-boot";
import { sql } from "drizzle-orm";
import { agentTable } from "../schemas/agent.js";

export const AGENT_BOOT = {
  ATTEMPT: sql<number | null>`(${agentTable.bootState} ->> 'attempt')::int`,
  PHASE: sql<BootPhase | null>`(${agentTable.bootState} ->> 'phase')`,
  PHASE_AT: sql<number | null>`(${agentTable.bootState} ->> 'phaseAt')::bigint`,
  DEADLINE_AT: sql<number | null>`(${agentTable.bootState} ->> 'deadlineAt')::bigint`,
  FAILURE: sql<BootFailure | null>`(${agentTable.bootState} ->> 'failure')`,
  STEP: sql<BootStep | null>`(${agentTable.bootState} ->> 'step')`,
} as const;
