import { EMOJI_DATA } from "@repo/features/emoji-data";
import { type SlackEmojiIndex, slackEmojiIndex } from "@repo/features/slack-emoji";
import { SLACK_EMOJI_NAMES } from "@repo/features/slack-emoji-names";

let index: SlackEmojiIndex | undefined;

export function emojiIndex(): SlackEmojiIndex {
  index ??= slackEmojiIndex(SLACK_EMOJI_NAMES, EMOJI_DATA);

  return index;
}
