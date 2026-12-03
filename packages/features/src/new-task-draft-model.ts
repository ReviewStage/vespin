import { Schema, SchemaTransformation } from "effect";

const draftSchema = Schema.Struct({
  words: Schema.String,
  repository: Schema.optionalKey(Schema.String),
});

const wordsOnlySchema = Schema.String.pipe(
  Schema.decodeTo(
    Schema.toType(draftSchema),
    SchemaTransformation.transform({
      decode: (words) => ({ words }),
      encode: ({ words }) => words,
    }),
  ),
);

export const newTaskDraftsSchema = Schema.Record(
  Schema.String,
  Schema.Union([draftSchema, wordsOnlySchema]),
);

export type NewTaskDraft = typeof draftSchema.Type;

export type NewTaskDrafts = typeof newTaskDraftsSchema.Type;

export function withNewTaskDraft(
  drafts: NewTaskDrafts,
  workspaceId: string,
  draft: NewTaskDraft,
): NewTaskDrafts {
  const was = drafts[workspaceId];

  if (was?.words === draft.words && was.repository === draft.repository) return drafts;

  return { ...drafts, [workspaceId]: draft };
}

export function withoutNewTaskDraft(drafts: NewTaskDrafts, workspaceId: string): NewTaskDrafts {
  if (drafts[workspaceId] === undefined) return drafts;

  const { [workspaceId]: _, ...rest } = drafts;

  return rest;
}
