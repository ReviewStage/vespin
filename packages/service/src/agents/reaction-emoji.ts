import { EMOJI_DATA } from "@repo/features/emoji-data";
import { reactionOfName } from "@repo/features/manager-chat-live";
import {
  emojiNameOf,
  type SlackEmoji,
  type SlackEmojiIndex,
  slackEmojiIndex,
} from "@repo/features/slack-emoji";
import { SLACK_EMOJI_NAMES } from "@repo/features/slack-emoji-names";

let index: SlackEmojiIndex | undefined;

function emojiIndex(): SlackEmojiIndex {
  index ??= slackEmojiIndex(SLACK_EMOJI_NAMES, EMOJI_DATA);

  return index;
}

export function reactionNamed(name: string): SlackEmoji | undefined {
  return reactionOfName(emojiIndex(), emojiNameOf(name));
}

export function slackEmojiOf(emoji: string): SlackEmoji | undefined {
  return emojiIndex().byEmoji(emoji);
}
