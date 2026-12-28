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

export function reactionNamed(name: string): SlackEmoji | undefined {
  index ??= slackEmojiIndex(SLACK_EMOJI_NAMES, EMOJI_DATA);

  return reactionOfName(index, emojiNameOf(name));
}
