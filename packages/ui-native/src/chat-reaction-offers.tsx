import { reactionOfEmoji } from "@repo/features/manager-chat-live";
import {
  CHAT_ADD_REACTION_WORDS,
  CHAT_QUICK_REACTIONS,
  chatReactionEmoji,
} from "@repo/features/manager-chat-view";
import {
  type ChatReact,
  type ChatReactionPicking,
  reactedWith,
} from "./chat-reaction-offers-model.js";
import { emojiIndex } from "./emoji-index.js";
import { IconPickerEmojiSheet } from "./icon-picker-emoji.js";

export function ChatReactionPickSheet({
  picking,
  react,
  onDone,
}: {
  readonly picking: ChatReactionPicking | undefined;
  readonly react: ChatReact;
  readonly onDone: () => void;
}) {
  const reactions = picking?.reactions ?? [];

  return (
    <IconPickerEmojiSheet
      title={CHAT_ADD_REACTION_WORDS}
      presented={picking !== undefined}
      lead={CHAT_QUICK_REACTIONS}
      chosen={
        new Set(reactions.filter((each) => each.reacted).map((each) => chatReactionEmoji(each)))
      }
      onPick={(emoji) => {
        onDone();
        const kept = reactionOfEmoji(emojiIndex(), emoji);

        if (picking === undefined || kept === undefined) return;
        const given = reactedWith(reactions, kept.name);
        react({
          messageId: picking.messageId,
          kind: kept.name,
          reacted: !given,
          emoji: kept.emoji,
        });
      }}
      onDismiss={onDone}
    />
  );
}
