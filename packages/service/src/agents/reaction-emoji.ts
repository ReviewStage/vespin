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
  index ??= slackEmojiIndex(SLACK_EMOJI_NAMES);

  return reactionOfName(index, emojiNameOf(name));
}
