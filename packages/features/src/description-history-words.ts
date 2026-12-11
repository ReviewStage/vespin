import { VERSION_CHANGE } from "./description-version-change.js";
import type { VersionUnit } from "./description-version-diff.js";
import {
  DESCRIPTION_ACTOR,
  type DescriptionLastEdit,
  type DescriptionRevisionLine,
} from "./task-wire.js";
import { dayAndTimeText } from "./time-format.js";
import { countWords } from "./words.js";

export const VERSION_HISTORY_WORDS = {
  TITLE: "Version history",
  NONE: "No versions yet.",
  CURRENT: "Current",
  ORIGINAL: "Original",
  CHANGES: "Changes from previous",
  DIFF: "Diff",
  CLEAN: "Clean",
  VIEW: "Version view",
  COPY: "version",
  RESTORE: "Restore this version",
  ALREADY_CURRENT: "This version is already current",
  RESTORED: "Version restored",
  RESTORE_REFUSED: "The version could not be restored. Try again.",
  UNDO_REFUSED: "The restore could not be undone. Try again.",
  UNREAD: "The history could not be read.",
  OLDER_UNREAD: "Could not read older versions.",
  VERSION_UNREAD: "Could not read this version.",
  NO_CHANGE: "This version changed nothing from the one before it.",
} as const;

export const VERSION_CHANGE_HEARD = {
  [VERSION_CHANGE.ADDED]: "Added section",
  [VERSION_CHANGE.CHANGED]: "Changed section",
  [VERSION_CHANGE.REMOVED]: "Removed section",
} as const satisfies Record<Exclude<VersionUnit["change"], typeof VERSION_CHANGE.SAME>, string>;

const UNNAMED_WRITER = {
  YOU: "You",
  SOMEONE: "Someone",
  EARLIER: "Earlier",
  AGENT: "Agent",
} as const;

export function revisionSummary(line: DescriptionRevisionLine): string {
  if (line.restoredFrom !== undefined) {
    return `Restored the version from ${dayAndTimeText(line.restoredFrom.at)}`;
  }

  if (line.lastEdit.actor === DESCRIPTION_ACTOR.EARLIER)
    return "The description before its history began";

  return countWords(line.changes, { one: "change", many: "changes" });
}

export function revisionWriterName(
  lastEdit: Pick<DescriptionLastEdit, "actor" | "by" | "label">,
  readerId: string | undefined,
): string {
  switch (lastEdit.actor) {
    case DESCRIPTION_ACTOR.DEVELOPER:
      if (lastEdit.by === undefined) return UNNAMED_WRITER.SOMEONE;

      return readerId !== undefined && lastEdit.by.userId === readerId
        ? UNNAMED_WRITER.YOU
        : lastEdit.by.name;
    case DESCRIPTION_ACTOR.AGENT:
      return lastEdit.label ?? UNNAMED_WRITER.AGENT;
    case DESCRIPTION_ACTOR.EARLIER:
      return UNNAMED_WRITER.EARLIER;
  }
}
