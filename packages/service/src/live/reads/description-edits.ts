import { queryBuilder } from "@repo/database/core/query";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { type DescriptionEdits, UNKNOWN_AGENT_LABEL } from "@repo/features/task-wire";
import { and, type SQL, sql } from "drizzle-orm";

export function keptDescriptionEditsSeenBy(userId: string): SQL<DescriptionEdits | null> {
  const kept = task.descriptionEdits;

  const visible = queryBuilder
    .select({ id: sql`${agentTable.id}::text` })
    .from(agentTable)
    .where(
      and(
        sql`${agentTable.id} in (select (named.id #>> '{}')::uuid from jsonb_path_query(${kept}, '$.**.agentId') as named(id))`,
        agentVisibleTo(userId),
      ),
    );

  const seen = (edit: SQL) =>
    sql`case when ${edit} ->> 'agentId' is null or ${edit} ->> 'agentId' = any(visible.ids) then ${edit} else ${edit} || jsonb_build_object('label', ${UNKNOWN_AGENT_LABEL}::text) end`;

  const eachSeen = (edits: SQL) =>
    sql`case when ${edits} is not null then (select coalesce(jsonb_agg(${seen(sql`edit.value`)} order by edit.place), '[]'::jsonb) from jsonb_array_elements(${edits}) with ordinality as edit(value, place)) end`;

  return sql<DescriptionEdits | null>`(
    select ${kept} || jsonb_strip_nulls(jsonb_build_object(
      'agentEdits', ${eachSeen(sql`${kept} -> 'agentEdits'`)},
      'lastEdit', ${seen(sql`(${kept} -> 'lastEdit')`)},
      'sectionEdits', ${eachSeen(sql`${kept} -> 'sectionEdits'`)}
    ))
    from (select array(${visible}) as ids) as visible
  )`;
}
