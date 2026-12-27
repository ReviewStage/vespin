import { type SlackEmojiIndex, slackEmojiIndex } from "@repo/features/slack-emoji";
import { SLACK_EMOJI_NAMES } from "@repo/features/slack-emoji-names";

let index: SlackEmojiIndex | undefined;

export function emojiIndex(): SlackEmojiIndex {
  index ??= slackEmojiIndex(SLACK_EMOJI_NAMES);

  return index;
}
