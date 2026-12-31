import { Effect } from "effect";
import { Database } from "../core/query.js";
import { agentSandboxTaken, identifyAgentSandbox, sandboxIdNamed } from "../models/sandboxes.js";
import { agentSandboxTable } from "../schemas/agent-sandbox.js";
import { agentSessionSandboxTable } from "../schemas/agent-session-sandbox.js";

const identified = (identity: Parameters<typeof identifyAgentSandbox>[0]) =>
  Effect.andThen(identifyAgentSandbox(identity), agentSandboxTaken(identity));

export const insertAgentSandbox = (row: Omit<typeof agentSandboxTable.$inferInsert, "sandboxId">) =>
  Effect.andThen(
    identified({
      name: row.sandboxName,
      agentId: row.agentId,
      provider: null,
      at: row.usedAt,
    }),
    Database.use((db) =>
      db.insert(agentSandboxTable).values({ ...row, sandboxId: sandboxIdNamed(row.sandboxName) }),
    ),
  );

export const insertSessionSandbox = (
  row: Omit<typeof agentSessionSandboxTable.$inferInsert, "sandboxId">,
) =>
  Effect.andThen(
    identified({
      name: row.instanceId,
      agentId: row.agentId,
      provider: row.provider,
      at: row.recordedAt,
    }),
    Database.use((db) =>
      db
        .insert(agentSessionSandboxTable)
        .values({ ...row, sandboxId: sandboxIdNamed(row.instanceId) }),
    ),
  );
