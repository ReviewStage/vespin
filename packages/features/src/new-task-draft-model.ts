/**
 * new-task-draft-model.ts -- what the iOS app keeps of a New task left unstarted, one draft per workspace: its words and the repository picked for it, read from what any build kept.
 *
 * The app keeps the drafts in its `NSUserDefaults` (`apps/mobile`'s
 * `new-task-draft.ts`), which this model reads and writes as plain values.
 * Builds before the repository was kept saved each workspace's words alone,
 * a string, so a draft reads either shape, and is written as the record.
 */

import { Schema, SchemaTransformation } from "effect";

/** One workspace's draft as kept: its words, and the repository picked for it where one was. */
const draftSchema = Schema.Struct({
  words: Schema.String,
  repository: Schema.optionalKey(Schema.String),
});

/** A released build's draft, its words alone, read as a draft with no repository. */
const wordsOnlySchema = Schema.String.pipe(
  Schema.decodeTo(
    Schema.toType(draftSchema),
    SchemaTransformation.transform({
      decode: (words) => ({ words }),
      encode: ({ words }) => words,
    }),
  ),
);

/** The drafts as the defaults keep them, by the workspace each would start a task in, each today's record or a released build's words. */
export const newTaskDraftsSchema = Schema.Record(
  Schema.String,
  Schema.Union([draftSchema, wordsOnlySchema]),
);

/** A New task's draft: its words, and the repository picked for it, none where none was. */
export type NewTaskDraft = typeof draftSchema.Type;

/** Every workspace's draft, by the workspace each would start a task in. */
export type NewTaskDrafts = typeof newTaskDraftsSchema.Type;

/** `drafts` with `workspaceId`'s draft made `draft`; the same drafts where it already was. */
export function withNewTaskDraft(
  drafts: NewTaskDrafts,
  workspaceId: string,
  draft: NewTaskDraft,
): NewTaskDrafts {
  const was = drafts[workspaceId];

  if (was?.words === draft.words && was.repository === draft.repository) return drafts;

  return { ...drafts, [workspaceId]: draft };
}

/** `drafts` with `workspaceId`'s draft let go; the same drafts where it held none. */
export function withoutNewTaskDraft(drafts: NewTaskDrafts, workspaceId: string): NewTaskDrafts {
  if (drafts[workspaceId] === undefined) return drafts;

  const { [workspaceId]: _, ...rest } = drafts;

  return rest;
}
