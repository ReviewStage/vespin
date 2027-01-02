import { and, eq, inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { sectionEntry } from "../schemas/task-section.js";
import { SECTION_ENTRY_TARGET } from "../storage-vocabulary.js";

const deleteEntriesOf = SqlSchema.void({
  Request: Schema.Struct({
    targetKind: Schema.Literals(Object.values(SECTION_ENTRY_TARGET)),
    targetIds: Schema.Array(Schema.String),
  }),
  execute: ({ targetKind, targetIds }) =>
    Database.use((db) =>
      db
        .delete(sectionEntry)
        .where(
          and(eq(sectionEntry.targetKind, targetKind), inArray(sectionEntry.targetId, targetIds)),
        ),
    ),
});

export function deleteSectionEntries(gone: {
  readonly taskIds?: readonly string[];
  readonly agentIds?: readonly string[];
}): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.forEach(
    [
      { targetKind: SECTION_ENTRY_TARGET.TASK, targetIds: gone.taskIds ?? [] },
      { targetKind: SECTION_ENTRY_TARGET.AGENT, targetIds: gone.agentIds ?? [] },
    ].filter(({ targetIds }) => targetIds.length > 0),
    deleteEntriesOf,
    { discard: true },
  );
}
