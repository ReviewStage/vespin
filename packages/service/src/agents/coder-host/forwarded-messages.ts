import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import {
  LINK_DESTINATION,
  linkOf,
  mentionMarkdownLink,
  readLink,
  readMarkdownLink,
} from "@repo/features/link-grammar";
import {
  type LinkedMessageKey,
  MESSAGE_PREVIEW_BOUNDS,
  messageLinksIn,
} from "@repo/features/message-preview-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import type { UnparsedWireValue } from "../../core.js";
import { featureEnabled } from "../../providers/feature-flags.js";
import { agentViewer } from "../answer-reach.js";
import { type MessageRead, readMessageAs } from "../message-quotes.js";
import { workspaceStepOf } from "../written-mentions.js";

const FORWARDED_LABEL = "Forwarded message";

export const FORWARD_REFUSAL = {
  OFF: "Not sent: forwarding is not on for this account. Send it again without forward, with the message's link in your text.",
  MALFORMED: `Not sent: forward is a list of at most ${MESSAGE_PREVIEW_BOUNDS.MAX_CARDS} message links, or ids of messages in your own chat.`,
  UNREAD: (named: string) =>
    `Not sent: forward names ${named}, which is no message you can read. Pass its link, or its id where it is in your own chat.`,
} as const;

const FORWARDED = Schema.Array(Schema.Trim.check(Schema.isNonEmpty())).check(
  Schema.isMaxLength(MESSAGE_PREVIEW_BOUNDS.MAX_CARDS),
);

export const FORWARD_INPUT = Schema.optionalKey(
  describeWire(
    FORWARDED,
    `Messages to forward below your text, each drawn as a card with its author, place, time, and words: up to ${MESSAGE_PREVIEW_BOUNDS.MAX_CARDS} message links from chats you can read, or ids of messages in your own chat.`,
  ),
);

const readForwarded = Schema.decodeUnknownResult(FORWARDED);

export function forwardAsked(input: UnparsedWireValue): Result.Result<readonly string[], string> {
  return input === undefined
    ? Result.succeed([])
    : Result.mapError(readForwarded(input), () => FORWARD_REFUSAL.MALFORMED);
}

function keyOf(sender: Agent, named: string): LinkedMessageKey {
  const place = readLink(readMarkdownLink(named)?.target ?? named)?.place;

  return place?.kind === LINK_DESTINATION.MESSAGE
    ? { agentId: place.agentId, messageId: place.messageId }
    : { agentId: sender.id, messageId: named };
}

export const readForwards = Effect.fnUntraced(function* (
  sender: Agent,
  forward: readonly string[],
): Effect.fn.Return<Result.Result<readonly MessageRead[], string>, StoreFailure, DatabaseServices> {
  if (forward.length === 0) return Result.succeed([]);

  if (
    !(yield* featureEnabled(FEATURE_FLAG.MESSAGE_FORWARDING, sender.userId, sender.organizationId))
  ) {
    return Result.fail(FORWARD_REFUSAL.OFF);
  }

  const reader = {
    userId: sender.userId,
    workspaceId: sender.organizationId,
    viewer: agentViewer(sender),
  };

  const read = new Map<string, MessageRead>();

  for (const named of forward) {
    const message = yield* readMessageAs(reader, keyOf(sender, named));

    if (Option.isNone(message)) return Result.fail(FORWARD_REFUSAL.UNREAD(named));
    const { agentId, messageId } = message.value.key;
    read.set(`${agentId}/${messageId}`, message.value);
  }

  return Result.succeed([...read.values()]);
});

export const withForwards = Effect.fnUntraced(function* (
  sender: Agent,
  text: string,
  forwards: readonly MessageRead[],
) {
  const linked = messageLinksIn(text, Number.POSITIVE_INFINITY);

  const added = forwards.filter(
    ({ key }) =>
      !linked.some(
        ({ agentId, messageId }) => agentId === key.agentId && messageId === key.messageId,
      ),
  );

  if (added.length === 0) return text;
  const step = yield* workspaceStepOf(sender.userId, sender.organizationId);

  const lines = added.map(({ key }) =>
    mentionMarkdownLink(FORWARDED_LABEL, linkOf({ kind: LINK_DESTINATION.MESSAGE, ...key }, step)),
  );

  return `${text}\n\n${lines.join("\n")}`;
});
