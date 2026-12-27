import {
  isRecord,
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  USER_MESSAGE_METADATA,
  type UserMessageMetadata,
} from "@repo/wire";
import {
  MESSAGE_PART,
  type Message,
  THREAD_AUTHOR,
  THREAD_EXTERNAL_SOURCE,
  THREAD_KIND,
  type Thread,
} from "@repo/wire/thread";
import { Option, Schema } from "effect";
import { isPersonChatMetadata } from "../transcript-lines.js";

type ThreadKind = Thread["subject"]["kind"];

const readUserMetadata = Schema.decodeUnknownOption(USER_MESSAGE_METADATA);

function answersInbox(metadata: UserMessageMetadata): boolean {
  return "channel" in metadata && metadata.channel === MESSAGE_CHANNEL.THREAD;
}

function personsOwnWords({ metadata, parentMessageId }: Message): boolean {
  if (metadata === undefined) return true;

  return Option.match(readUserMetadata(metadata), {
    onNone: () => true,
    onSome: (read) =>
      answersInbox(read) ? parentMessageId !== undefined : isPersonChatMetadata(read),
  });
}

function recordedAs(author: string, { metadata }: Message): boolean {
  return isRecord(metadata) && metadata.author === author;
}

function agentSaid(message: Message, kind: ThreadKind): boolean {
  const { role, addressedTo, parts } = message;

  if (role === MESSAGE_ROLE.USER) return false;

  if (addressedTo !== undefined || parts.some((part) => part.type === MESSAGE_PART.ASK)) {
    return true;
  }

  if (recordedAs(MESSAGE_AUTHOR.VOICE_MODEL, message)) return true;

  return (
    kind !== THREAD_KIND.TRANSCRIPT &&
    !recordedAs(MESSAGE_AUTHOR.MODEL, message) &&
    parts.every((part) => part.type !== MESSAGE_PART.STORED)
  );
}

function betweenPeople(message: Message, kind: ThreadKind): boolean {
  const { author } = message;

  switch (author.kind) {
    case THREAD_AUTHOR.MEMBER:
      return personsOwnWords(message);
    case THREAD_AUTHOR.AGENT:
      return agentSaid(message, kind);
    case THREAD_AUTHOR.EXTERNAL:
      return (
        (author.source === undefined || author.source === THREAD_EXTERNAL_SOURCE.SLACK) &&
        personsOwnWords(message)
      );
  }
}

function saidParts(message: Message): Message | undefined {
  const parts = message.parts.filter((part) => part.type !== MESSAGE_PART.STORED);

  if (parts.length === 0) return undefined;

  return parts.length === message.parts.length ? message : { ...message, parts };
}

function twinsOnce(messages: readonly Message[]): readonly Message[] {
  const held = new Set<string>();

  return messages.filter(({ id, clientKey = id }) => {
    if (held.has(id) || held.has(clientKey)) return false;
    held.add(id).add(clientKey);

    return true;
  });
}

export function saidToPerson(messages: readonly Message[], kind: ThreadKind): readonly Message[] {
  return twinsOnce(
    messages.flatMap((message) => (betweenPeople(message, kind) ? (saidParts(message) ?? []) : [])),
  );
}
