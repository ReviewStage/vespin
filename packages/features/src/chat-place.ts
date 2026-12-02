export const CHAT_SIDE = {
  SENT: "sent",
  RECEIVED: "received",
} as const;

export type ChatSide = (typeof CHAT_SIDE)[keyof typeof CHAT_SIDE];

export const CHAT_RUN = {
  ALONE: "alone",
  FIRST: "first",
  MIDDLE: "middle",
  LAST: "last",
} as const;

export type ChatRun = (typeof CHAT_RUN)[keyof typeof CHAT_RUN];
