/**
 * chat-place.ts -- where a chat's message stands, the sets `@repo/ui`'s and `@repo/ui-native`'s chat bubbles both shape a bubble by: which side sent it, and where it stands in its sender's run.
 */

/** Which side of the chat sent the message: the reader, at the column's trailing side, or anyone else, at its leading side. */
export const CHAT_SIDE = {
  SENT: "sent",
  RECEIVED: "received",
} as const;

export type ChatSide = (typeof CHAT_SIDE)[keyof typeof CHAT_SIDE];

/** Where a message stands in its sender's run: alone, or its first, a middle one, or its last. */
export const CHAT_RUN = {
  ALONE: "alone",
  FIRST: "first",
  MIDDLE: "middle",
  LAST: "last",
} as const;

export type ChatRun = (typeof CHAT_RUN)[keyof typeof CHAT_RUN];
