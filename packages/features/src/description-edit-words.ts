import { revisionWriterName } from "./description-history-words.js";
import { DESCRIPTION_ACTOR, type DescriptionLastEdit } from "./task-wire.js";

export interface ConflictWords {
  readonly note: string;
  readonly take: string;
}

export const KEEP_MINE = "Keep mine";

export const UNNAMED_CONFLICT: ConflictWords = {
  note: "This section changed while you were editing.",
  take: "Use theirs",
};

export const OWN_CONFLICT: ConflictWords = {
  note: "You changed this section elsewhere while you were editing.",
  take: "Use the other",
};

export function namedConflict(name: string): ConflictWords {
  return {
    note: `${name} changed this section while you were editing.`,
    take: `Use ${name}’s`,
  };
}

export function lastEditConflict(
  edit: DescriptionLastEdit | undefined,
  readerId: string | undefined,
): ConflictWords {
  if (edit === undefined || edit.actor === DESCRIPTION_ACTOR.EARLIER) return UNNAMED_CONFLICT;

  const own =
    edit.actor === DESCRIPTION_ACTOR.DEVELOPER &&
    readerId !== undefined &&
    edit.by?.userId === readerId;

  return own ? OWN_CONFLICT : namedConflict(revisionWriterName(edit, undefined));
}
