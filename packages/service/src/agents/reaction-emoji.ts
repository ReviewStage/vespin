import { reactionOfName } from "@repo/features/manager-chat-live";
import { type SlackEmoji, type SlackEmojiIndex, slackEmojiIndex } from "@repo/features/slack-emoji";
import { SLACK_EMOJI_NAMES } from "@repo/features/slack-emoji-names";

const COLONS = /^:|:$/gu;

let index: SlackEmojiIndex | undefined;

export function reactionNamed(name: string): SlackEmoji | undefined {
  index ??= slackEmojiIndex(SLACK_EMOJI_NAMES);

  return reactionOfName(index, name.trim().replace(COLONS, ""));
}
