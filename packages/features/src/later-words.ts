import { LATER_SUBJECT, type LaterRow, type LaterSubject } from "@repo/wire/later";

export const LATER_WORDS = {
  LATER: "Later",
  SET_ASIDE: "Just set aside",
  PICK: "Pick a time…",
  PAST: "Pick a time after now",
  REMOVE: "Remove from Later",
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
