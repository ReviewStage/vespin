import type { EmojiGroup } from "@repo/features/emoji-model";
import {
  MANAGER_CHAT_REACTION,
  type ManagerChatReactionCount,
  type ManagerChatReactionPress,
  reactionOfEmoji,
} from "@repo/features/manager-chat-live";
import {
  CHAT_ADD_REACTION_WORDS,
  CHAT_REACTION_PICKER_WORDS,
  chatReactionEmoji,
  chatReactionWords,
  MANAGER_CHAT_REACTION_FACES,
} from "@repo/features/manager-chat-view";
import type { ReactionPill } from "./button.js";
import { emojiIndex } from "./emoji-index.js";
import { GLYPH } from "./glyph.js";
import { IconPickerEmojiSheet } from "./icon-picker-emoji.js";
import { ROW_ACTION_TONE } from "./list-row.js";
import { CHOICE_MARK, type LongPressGroup, SUBMENU_LOOK } from "./row-menu-model.js";

const MORE_EMOJI = "More emoji…";

const REMOVE_REACTION_WORDS = "Remove reaction";

const OFFERED_REACTIONS = Object.values(MANAGER_CHAT_REACTION);

const QUICK_REACTIONS: EmojiGroup = {
  name: CHAT_REACTION_PICKER_WORDS.QUICK,
  emojis: OFFERED_REACTIONS.map((kind) => ({
    emoji: MANAGER_CHAT_REACTION_FACES[kind].emoji,
    name: MANAGER_CHAT_REACTION_FACES[kind].name,
    terms: [],
    words: [],
  })),
};

export type ChatReact = (press: ManagerChatReactionPress) => void;

export interface ChatReactionPicking {
  readonly messageId: string;
  readonly reactions: readonly ManagerChatReactionCount[];
}

function reactedWith(reactions: readonly ManagerChatReactionCount[], kind: string): boolean {
  return reactions.some((reaction) => reaction.kind === kind && reaction.reacted);
}

export function chatReactionGroups(
  picking: ChatReactionPicking,
  react: ChatReact,
  pick: (messageId: string) => void,
): readonly LongPressGroup[] {
  const { messageId, reactions } = picking;

  return [
    [
      {
        label: CHAT_ADD_REACTION_WORDS,
        symbol: GLYPH.REACT,
        look: SUBMENU_LOOK.QUICK_ROW,
        choices: OFFERED_REACTIONS.map((kind) => {
          const reacted = reactedWith(reactions, kind);
          const face = MANAGER_CHAT_REACTION_FACES[kind];

          return {
            label: face.press,
            mark: { kind: CHOICE_MARK.EMOJI, emoji: face.emoji },
            on: reacted,
            onPress: () => react({ messageId, kind, reacted: !reacted }),
          };
        }),
        actions: [
          {
            label: MORE_EMOJI,
            symbol: GLYPH.REACT,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => pick(messageId),
          },
        ],
      },
    ],
  ];
}

export function chatReactionPills(
  picking: ChatReactionPicking,
  react: ChatReact,
): readonly ReactionPill[] {
  const { messageId, reactions } = picking;

  return reactions.map((reaction) => {
    const emoji = chatReactionEmoji(reaction);

    return {
      key: reaction.kind,
      emoji,
      count: reaction.count,
      mine: reaction.reacted,
      who: chatReactionWords(reaction),
      press: {
        label: reaction.reacted ? REMOVE_REACTION_WORDS : `${CHAT_ADD_REACTION_WORDS}: ${emoji}`,
        onPress: () =>
          react({
            messageId,
            kind: reaction.kind,
            reacted: !reaction.reacted,
            emoji: reaction.emoji,
          }),
      },
    };
  });
}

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
      lead={QUICK_REACTIONS}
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
