import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentWorkingBoard } from "../schemas/agent-working-board.js";

const OwnManagerSchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

function ownManager({ userId, agentId }: typeof OwnManagerSchema.Type): SQL | undefined {
  return and(
    eq(agentTable.id, agentId),
    eq(agentTable.userId, userId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
  );
}

export const readWorkingBoard = SqlSchema.findOneOption({
  Request: OwnManagerSchema,
  Result: Schema.Struct({ body: Schema.String, updatedAt: Schema.Date }),
  execute: (manager) =>
    Database.use((db) =>
      db
        .select({ body: agentWorkingBoard.body, updatedAt: agentWorkingBoard.updatedAt })
        .from(agentWorkingBoard)
        .innerJoin(agentTable, eq(agentTable.id, agentWorkingBoard.agentId))
        .where(ownManager(manager)),
    ),
});

export const writeWorkingBoard = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...OwnManagerSchema.fields, body: Schema.String }),
  Result: Schema.Struct({ updatedAt: Schema.Date }),
  execute: ({ body, ...manager }) =>
    Database.use((db) =>
      db
        .insert(agentWorkingBoard)
        .select((qb) =>
          qb
            .select({
              agentId: sql<string>`${agentTable.id}`.as("agent_id"),
              body: sql<string>`${body}::text`.as("body"),
              updatedAt: sql<Date>`now()`.as("updated_at"),
            })
            .from(agentTable)
            .where(ownManager(manager)),
        )
        .onConflictDoUpdate({
          target: agentWorkingBoard.agentId,
          set: { body: sql`excluded.body`, updatedAt: sql`excluded.updated_at` },
        })
        .returning({ updatedAt: agentWorkingBoard.updatedAt }),
    ),
});
