import { MESSAGES_PAGE } from "./messages-live.js";

export const MANAGER_CHAT_WINDOW = MESSAGES_PAGE;

export const CHAT_WINDOW_WHOLE = Number.NEGATIVE_INFINITY;

interface WindowedMessage {
  readonly id: string;
  readonly seq: number;
}

interface WindowedGap {
  readonly above: number;
  readonly below: number;
}

interface WindowedChat {
  readonly messages: readonly WindowedMessage[];
  readonly before?: number;
  readonly gaps?: readonly WindowedGap[];
}

export function chatWindowFloor(
  messages: readonly WindowedMessage[],
  floor: number | undefined,
): number {
  const below = floor === undefined ? messages : messages.filter((message) => message.seq < floor);

  return below.length > MANAGER_CHAT_WINDOW
    ? (below[MANAGER_CHAT_WINDOW - 1]?.seq ?? CHAT_WINDOW_WHOLE)
    : CHAT_WINDOW_WHOLE;
}

export function chatWindowCovering(
  messages: readonly WindowedMessage[],
  floor: number,
  ids: readonly (string | undefined)[],
): number {
  const reached = messages.find((message) => ids.includes(message.id))?.seq;

  return reached === undefined ? floor : Math.min(floor, reached);
}

export interface ChatWindowed<Chat> {
  readonly chat: Chat;
  readonly more: boolean;
}

export function chatWindowOf<Chat extends WindowedChat>(
  chat: Chat,
  floor: number,
): ChatWindowed<Chat> {
  const messages = chat.messages.filter((message) => message.seq >= floor);
  const oldest = messages.at(-1);

  if (messages.length === chat.messages.length || oldest === undefined) {
    return { chat, more: false };
  }

  const gaps = chat.gaps?.filter((gap) => gap.above > oldest.seq);

  return {
    chat: { ...chat, messages, before: oldest.seq, ...(gaps === undefined ? undefined : { gaps }) },
    more: true,
  };
}
