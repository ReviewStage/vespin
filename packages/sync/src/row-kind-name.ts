export const STORED_ROW_KINDS = [
  "taskRecord",
  "message",
  "page",
  "commentThread",
  "revision",
  "plan",
  "agent",
  "turn",
  "managerThread",
  "transcriptHead",
  "inboxThread",
  "inboxMessage",
] as const;

export const UNLISTED_ROW_KIND = "unlisted";

export const UNSTORED_ROW_KIND = "unstored";

export type CountedRowKind =
  | (typeof STORED_ROW_KINDS)[number]
  | typeof UNLISTED_ROW_KIND
  | typeof UNSTORED_ROW_KIND;

export function countedRowKind(stored: { readonly name: string } | undefined): CountedRowKind {
  if (stored === undefined) return UNSTORED_ROW_KIND;

  return STORED_ROW_KINDS.find((listed) => listed === stored.name) ?? UNLISTED_ROW_KIND;
}
