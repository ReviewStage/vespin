import {
  MESSAGE_PART,
  type Message,
  THREAD_AUTHOR,
  THREAD_EXTERNAL_SOURCE,
  THREAD_KIND,
  type Thread,
} from "@repo/wire/thread";

function betweenPeople(message: Message, kind: Thread["subject"]["kind"]): boolean {
  switch (message.author.kind) {
    case THREAD_AUTHOR.MEMBER:
      return true;
    case THREAD_AUTHOR.AGENT:
      return (
        kind !== THREAD_KIND.TRANSCRIPT ||
        message.addressedTo !== undefined ||
        message.parts.some((part) => part.type === MESSAGE_PART.ASK)
      );
    case THREAD_AUTHOR.EXTERNAL:
      return (
        message.author.source === undefined ||
        message.author.source === THREAD_EXTERNAL_SOURCE.SLACK
      );
  }
}

export function saidToPerson(
  message: Message,
  kind: Thread["subject"]["kind"],
): Message | undefined {
  if (!betweenPeople(message, kind)) return undefined;

  const parts = message.parts.filter((part) => part.type !== MESSAGE_PART.STORED);

  if (parts.length === 0) return undefined;

  return parts.length === message.parts.length ? message : { ...message, parts };
}
