export const LATER_SUBJECT = {
  MESSAGE: "message",
} as const;

export type LaterSubjectKind = (typeof LATER_SUBJECT)[keyof typeof LATER_SUBJECT];
