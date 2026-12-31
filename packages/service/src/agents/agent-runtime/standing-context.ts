import type { LabeledAgentEdit, StoredTask } from "@repo/database/models/task-store";
import { dateLabel } from "@repo/features/date-mention";
import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import { type DescriptionAgentEdit, NOTE_KIND } from "@repo/features/description-notes";
import { MENTION_KIND, type MentionPlace, mentionMarkdown } from "@repo/features/mention-link";
import { DateTime, Option } from "effect";
import { openThreadsText } from "../../tasks/comment-tools.js";

const DOCUMENT_MARKER = "[saved document]";
const AGENT_EDITS_MARKER = "[recent edits by agents]";
const BRIEF_MARKER = "[the developer's brief for the task]";

const RECENT_AGENT_EDITS = 5;

const AGENT_NOTE_CHARS = 300;

function noteWords(words: string): string {
  return JSON.stringify(
    words.length > AGENT_NOTE_CHARS ? `${words.slice(0, AGENT_NOTE_CHARS)}…` : words,
  );
}

function agentNoteLine(note: DescriptionAgentEdit["notes"][number]): string {
  switch (note.kind) {
    case NOTE_KIND.ADD:
      return `add under ${noteWords(note.section)}: ${noteWords(note.text)}`;
    case NOTE_KIND.REPLACE:
      return `replace ${noteWords(note.find)} → ${noteWords(note.text)}`;
    case NOTE_KIND.REMOVE:
      return `remove ${noteWords(note.find)}`;
  }
}

function agentEditsText(edits: readonly LabeledAgentEdit[]): readonly string[] {
  if (edits.length === 0) return [];
  const recent = edits.slice(-RECENT_AGENT_EDITS).reverse();

  return [
    AGENT_EDITS_MARKER,
    ...recent.map(
      (edit) =>
        `- ${edit.label}, ${new Date(edit.at).toISOString()}: ${edit.notes.map((note) => agentNoteLine(note)).join("; ")}`,
    ),
  ];
}

function briefText(stored: StoredTask): readonly string[] {
  if (stored.brief === undefined) return [];

  return [BRIEF_MARKER, JSON.stringify(stored.brief)];
}

const UTC_ZONE = "UTC";

const NO_PLACE: MentionPlace = { workspace: "", repository: null };

function staleText(
  stored: StoredTask,
  datedFrom: number | undefined,
  timeZone: string | undefined,
): readonly string[] {
  const edited = stored.task.lastEdit?.at;

  if (datedFrom === undefined || edited === undefined || edited >= datedFrom) {
    return [];
  }

  return [
    `Last edited ${dayMention(edited, timeZone)}, before the most recent work; check it against the code before relying on it.`,
  ];
}

function dayMention(at: number, timeZone: string | undefined): string {
  const zoned = timeZone === undefined ? Option.none() : DateTime.makeZoned(at, { timeZone });

  const day = DateTime.formatIsoDate(
    Option.getOrElse(zoned, () => DateTime.makeZonedUnsafe(at, { timeZone: UTC_ZONE })),
  );

  return mentionMarkdown(
    { kind: MENTION_KIND.DATE, start: day },
    dateLabel({ start: day }),
    NO_PLACE,
  );
}

export interface TurnClock {
  readonly now: number;
  readonly timeZone: string | undefined;
}

export function taskContext(
  stored: StoredTask,
  timeZone: string | undefined,
  comments: readonly DescriptionCommentThread[] = [],
  datedFrom: number | undefined = undefined,
): string {
  const { task } = stored;

  return [
    `Name: ${task.name}`,
    ...briefText(stored),
    DOCUMENT_MARKER,
    JSON.stringify(task.description),
    ...staleText(stored, datedFrom, timeZone),
    ...agentEditsText(stored.agentEdits),
    ...openThreadsText(comments),
  ].join("\n");
}
