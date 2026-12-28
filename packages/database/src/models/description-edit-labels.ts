import { type DescriptionEdits, UNKNOWN_AGENT_LABEL } from "@repo/features/task-wire";
import { inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";

const findAgentsSeen = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, agentIds }) =>
    db.selectAgents({ id: agentTable.id }, inArray(agentTable.id, agentIds)),
});

interface AgentLabeled {
  readonly agentId?: string | undefined;
  readonly label?: string | undefined;
}

export function descriptionEditsSeenBy(
  db: MemberDatabase,
  edits: DescriptionEdits,
): Effect.Effect<DescriptionEdits, StoreFailure, DatabaseServices> {
  const { agentEdits, lastEdit, sectionEdits } = edits;

  const named = [
    ...(agentEdits ?? []),
    ...(sectionEdits ?? []),
    ...(lastEdit === undefined ? [] : [lastEdit]),
  ].flatMap(({ agentId }) => (agentId === undefined ? [] : [agentId]));

  if (named.length === 0) return Effect.succeed(edits);

  return Effect.map(findAgentsSeen({ db, agentIds: [...new Set(named)] }), (agents) => {
    const visible = new Set(agents.map(({ id }) => id));

    const seen = <Edit extends AgentLabeled>(edit: Edit): Edit =>
      edit.agentId === undefined || visible.has(edit.agentId)
        ? edit
        : { ...edit, label: UNKNOWN_AGENT_LABEL };

    return {
      ...edits,
      ...(agentEdits === undefined ? undefined : { agentEdits: agentEdits.map(seen) }),
      ...(lastEdit === undefined ? undefined : { lastEdit: seen(lastEdit) }),
      ...(sectionEdits === undefined ? undefined : { sectionEdits: sectionEdits.map(seen) }),
    };
  });
}
