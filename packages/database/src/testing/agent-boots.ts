import type { BootPhase } from "@repo/features/agent-boot";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";

export const setAgentBoot = (
  agentId: string,
  boot: { readonly phase: BootPhase; readonly phaseAt: Date; readonly deadlineAt: Date },
) =>
  Effect.asVoid(
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          bootState: {
            attempt: 1,
            phase: boot.phase,
            phaseAt: boot.phaseAt.getTime(),
            deadlineAt: boot.deadlineAt.getTime(),
            failure: null,
            step: null,
            createdAt: boot.phaseAt.getTime(),
          },
        })
        .where(eq(agentTable.id, agentId)),
    ),
  );
