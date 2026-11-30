/**
 * reaction-emoji.ts -- the reaction a name given a Manager's chat message is kept as, over Slack's table of emoji, read once per process.
 *
 * A member's reaction and the Manager's (`chat_react`) both name their
 * emoji by any name Slack gives it, with or without its colons, and are
 * kept under one name per emoji (`reactionOfName`), with the emoji beside
 * it; a name Slack gives no emoji is none.
 *
 * A build before `HOSTED_API_VERSION` 10 reads a reaction of 👍 or 👎
 * alone, and drops a whole message whose row carries any other kind, so a
 * Manager's chat is read to it with those two alone (`readsAnyReaction`).
 * A request that names no version, a build from before the headers, is one
 * of those.
 */

import { presentedClient } from "@repo/features/client-identity";
import { reactionOfName } from "@repo/features/manager-chat-live";
import { type SlackEmoji, type SlackEmojiIndex, slackEmojiIndex } from "@repo/features/slack-emoji";
import { SLACK_EMOJI_NAMES } from "@repo/features/slack-emoji-names";

/** The first hosted API version whose builds read a reaction of any kind (`client-identity.ts`'s `HOSTED_API_VERSION`). */
const ANY_REACTION_API_VERSION = 10;

/** Which reactions a Manager's chat carries to the build asking, as the live read's param binds it, since a param is text. */
export const REACTIONS_LIVE = {
  EVERY: "every",
  OFFERED: "offered",
} as const;

/** A name's colons, which Slack writes it between. */
const COLONS = /^:|:$/gu;

/** The index, built the first time a reaction is named. */
let index: SlackEmojiIndex | undefined;

/** The reaction `name` is kept as, its colons and ends trimmed; none where Slack gives no emoji the name. */
export function reactionNamed(name: string): SlackEmoji | undefined {
  index ??= slackEmojiIndex(SLACK_EMOJI_NAMES);

  return reactionOfName(index, name.trim().replace(COLONS, ""));
}

/** Which reactions the build asking reads: every kind from `ANY_REACTION_API_VERSION` on, 👍 and 👎 alone before it. */
export function reactionsLiveParam(
  request: Request,
): (typeof REACTIONS_LIVE)[keyof typeof REACTIONS_LIVE] {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= ANY_REACTION_API_VERSION
    ? REACTIONS_LIVE.EVERY
    : REACTIONS_LIVE.OFFERED;
}
