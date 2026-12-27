import { and, asc, eq, isNull } from "drizzle-orm";
import { Database } from "../core/query.js";
import { agentApproval } from "../schemas/agent-approval.js";

export const pendingApprovalsOf = (agentId: string) =>
  Database.use((db) =>
    db
      .select()
      .from(agentApproval)
      .where(and(eq(agentApproval.agentId, agentId), isNull(agentApproval.settledAt)))
      .orderBy(asc(agentApproval.createdAt), asc(agentApproval.id)),
  );
