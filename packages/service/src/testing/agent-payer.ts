import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import type { AgentPayer } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

export const agentPaidBy = (agentId: string, payer: AgentPayer, subscriptionId: string | null) =>
  Effect.flatMap(Database, (db) =>
    db.update(agentTable).set({ payer, subscriptionId }).where(eq(agentTable.id, agentId)),
  );
