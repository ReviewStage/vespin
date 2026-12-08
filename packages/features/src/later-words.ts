import { LATER_SUBJECT, type LaterRow, type LaterSubject } from "./later-wire.js";

export const LATER_WORDS = {
  SAVE: "Save for later",
  UNSAVE: "Remove from Later",
  SAVED: "Saved for later",
} as const;

function onSubject(row: Pick<LaterRow, "subject">, subject: LaterSubject): boolean {
  const on = row.subject;

  if (on.kind !== LATER_SUBJECT.MESSAGE) return false;

  return "chatId" in subject
    ? on.agentId === subject.agentId && on.chatId === subject.chatId
    : on.itemId === subject.itemId && on.messageId === subject.messageId;
}

export function laterRowOn<Row extends Pick<LaterRow, "subject">>(
  rows: readonly Row[],
  subject: LaterSubject,
): Row | undefined {
  return rows.find((row) => onSubject(row, subject));
}
