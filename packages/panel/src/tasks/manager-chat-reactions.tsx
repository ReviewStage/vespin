import { emojiToneOf } from "@repo/features/emoji-model";
import {
  MANAGER_CHAT_REACTION,
  type ManagerChatLiveMessage,
  type ManagerChatReaction,
  type ManagerChatReactionCount,
  type ManagerChatReactionPress,
  reactionOfEmoji,
} from "@repo/features/manager-chat-live";
import {
  CHAT_ADD_REACTION_WORDS,
  CHAT_QUICK_REACTIONS,
  CHAT_REACTION_PICKER_WORDS,
  CHAT_REACTION_REFUSED_WORDS,
  CHAT_REACTION_UNNAMED_WORDS,
  chatQuickReaction,
  chatReactionCard,
  chatReactionEmoji,
  chatReactionOthers,
  chatReactionWords,
} from "@repo/features/manager-chat-view";
import type { ManagerFace } from "@repo/features/manager-face";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_SIZE,
  IconPicker,
  IconPickerMenuPanel,
  POPOVER_WIDTH,
  PopoverIconButton,
  ReactionChip,
  ReactionRow,
  STATUS_TONE,
} from "@repo/ui";
import { SmilePlusIcon } from "@repo/ui/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useCallback, useMemo, useRef, useState } from "react";
import { pressMutation } from "../act-mutations.js";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  personActor,
  SOMEONE_REASON,
} from "../actor-model.js";
import { ActorRef } from "../actor-ref.js";
import { MessageAction, MessageActionButton } from "../ai-elements/message.js";
import type { MenuEntry } from "../desktop/action-menu.js";
import { useToneMemory } from "../desktop/emoji-tones.js";
import { IconPickerEmoji, useEmojiGroups } from "../icon-picker/icon-picker-emoji.js";
import { useMemberDirectory } from "../member-directory.js";
import { showToast } from "../toast.js";
import { MESSAGE_MENU_CHORD } from "./message-menu-chords.js";
import { slackEmojiQuery } from "./slack-emoji-read.js";

export type ReactedMessage = Pick<ManagerChatLiveMessage, "id" | "reactions">;

export type ChatReact = (press: ManagerChatReactionPress) => void;

function reactedTo(message: ReactedMessage, kind: string): boolean {
  return message.reactions?.some((each) => each.kind === kind && each.reacted) ?? false;
}

export function useChatReact(agentId: string): ChatReact {
  const { mutate: react } = useMutation(
    pressMutation(ACT_KIND.AGENTS_CHAT_REACT, { words: () => CHAT_REACTION_REFUSED_WORDS }),
  );

  return useCallback(
    (press: ManagerChatReactionPress) => {
      const { emoji, ...reaction } = press;

      react(emoji === undefined ? { agentId, ...reaction } : { agentId, ...reaction, emoji });
    },
    [agentId, react],
  );
}

export function usePickedReaction(
  message: ReactedMessage | undefined,
  react: ChatReact | undefined,
) {
  const client = useQueryClient();

  return (emoji: string) => {
    if (message === undefined || react === undefined) return;

    void client.fetchQuery(slackEmojiQuery).then(
      (index) => {
        const reaction = reactionOfEmoji(index, emoji);

        if (reaction === undefined) {
          showToast({ words: CHAT_REACTION_UNNAMED_WORDS, tone: STATUS_TONE.ATTENTION });

          return;
        }

        react({
          messageId: message.id,
          kind: reaction.name,
          reacted: !reactedTo(message, reaction.name),
          emoji: reaction.emoji,
        });
      },
      () => showToast({ words: CHAT_REACTION_REFUSED_WORDS, tone: STATUS_TONE.ATTENTION }),
    );
  };
}

function useEmojiTones() {
  const { kept, keep } = useToneMemory();
  const tones = useMemo(() => emojiToneOf(kept), [kept]);

  return { tones, keep };
}

interface OpenedEmoji {
  readonly emoji: string;
  readonly group: string | undefined;
}

function ReactionEmojiPicker({
  search,
  onEmoji,
}: {
  search?: RefObject<HTMLInputElement | null> | undefined;
  onEmoji: (emoji: string) => void;
}): ReactNode {
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<OpenedEmoji | undefined>(undefined);
  const emoji = useEmojiGroups();
  const { tones, keep } = useEmojiTones();

  return (
    <IconPicker
      searchLabel={CHAT_REACTION_PICKER_WORDS.SEARCH}
      search={search}
      query={query}
      onQuery={(next) => {
        setOpened(undefined);
        setQuery(next);
      }}
      legend={CHAT_REACTION_PICKER_WORDS.LEGEND}
    >
      <IconPickerEmoji
        groups={emoji.data}
        failed={emoji.isError}
        query={query}
        chosen={undefined}
        onEmoji={(pressed, opens, group) => {
          if (!opens) {
            onEmoji(pressed);

            return;
          }

          setOpened((was) =>
            was?.emoji === pressed && was.group === group ? undefined : { emoji: pressed, group },
          );
        }}
        flyouts={{
          onVariant: (toned, variant) => {
            keep({ emoji: toned, tone: variant.tone });
            onEmoji(variant.emoji);
          },
          onClose: () => setOpened(undefined),
        }}
        opened={opened?.emoji}
        openedIn={opened?.group}
        tones={tones}
        lead={CHAT_QUICK_REACTIONS}
      />
    </IconPicker>
  );
}

export function AddReactionAction({
  open,
  onOpenChange,
  onEmoji,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEmoji: (emoji: string) => void;
}): ReactNode {
  const search = useRef<HTMLInputElement | null>(null);

  return (
    <PopoverIconButton
      icon={<SmilePlusIcon aria-hidden="true" />}
      label={CHAT_ADD_REACTION_WORDS}
      title={CHAT_ADD_REACTION_WORDS}
      hint={CHAT_ADD_REACTION_WORDS}
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
      size={BUTTON_SIZE.COMPACT}
      initialFocus={search}
    >
      <ReactionEmojiPicker
        search={search}
        onEmoji={(emoji) => {
          onEmoji(emoji);
          onOpenChange(false);
        }}
      />
    </PopoverIconButton>
  );
}

function QuickReactionAction({
  offered,
  message,
  react,
}: {
  offered: ManagerChatReaction;
  message: ReactedMessage;
  react: ChatReact;
}): ReactNode {
  const { kind, emoji, press } = chatQuickReaction(offered, useEmojiTones().tones);
  const reacted = reactedTo(message, kind);

  return (
    <MessageActionButton
      label={press}
      pressed={reacted}
      onClick={() => react({ messageId: message.id, kind, reacted: !reacted, emoji })}
    >
      <span aria-hidden="true">{emoji}</span>
    </MessageActionButton>
  );
}

export function ReactMessageActions({
  message,
  react,
  picking,
  onPicking,
}: {
  message: ReactedMessage;
  react: ChatReact;
  picking: boolean;
  onPicking: (picking: boolean) => void;
}): ReactNode {
  const picked = usePickedReaction(message, react);

  return (
    <>
      {Object.values(MANAGER_CHAT_REACTION).map((offered) => (
        <MessageAction
          key={offered}
          render={<QuickReactionAction offered={offered} message={message} react={react} />}
        />
      ))}
      <MessageAction
        render={<AddReactionAction open={picking} onOpenChange={onPicking} onEmoji={picked} />}
      />
    </>
  );
}

export function useChatReactionMenu(
  message: ReactedMessage | undefined,
  react: ChatReact | undefined,
): readonly MenuEntry[] {
  const picked = usePickedReaction(message, react);

  if (message === undefined || react === undefined) return [];

  return [
    {
      label: CHAT_ADD_REACTION_WORDS,
      icon: <SmilePlusIcon aria-hidden="true" />,
      width: POPOVER_WIDTH.FIT,
      chord: MESSAGE_MENU_CHORD.REACT,
      panel: ({ close }) => (
        <IconPickerMenuPanel>
          <ReactionEmojiPicker
            onEmoji={(emoji) => {
              picked(emoji);
              close();
            }}
          />
        </IconPickerMenuPanel>
      ),
    },
  ];
}

export interface ChatReactingAgent {
  readonly agentId: string;
  readonly face: ManagerFace | undefined;
  readonly onOpen?: (() => void) | undefined;
}

const READER_WORDS = "You";

function useReactorCard(agent: ChatReactingAgent | undefined) {
  const { members, readerId, former } = useMemberDirectory();

  const actorOf = (name: string, userId: string | undefined): Actor => {
    if (userId === undefined) {
      return { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED, name };
    }

    if (userId !== "") return personActor({ userId, name }, members, readerId, former);

    return {
      kind: ACTOR_KIND.AGENT,
      agentId: agent?.agentId,
      name,
      provider: undefined,
      state: ACTOR_STATE.REST,
      face: agent?.face,
    };
  };

  return (reaction: ManagerChatReactionCount): readonly ReactNode[] => {
    const you = reaction.reacted
      ? [personActor({ userId: readerId ?? "", name: READER_WORDS }, members, readerId, former)]
      : [];

    const others = (reaction.by ?? []).map((name, at) => actorOf(name, reaction.byUserIds?.[at]));
    const rest = chatReactionOthers(reaction);

    return [
      ...[...you, ...others].map((actor, at) => (
        <ActorRef
          key={at}
          actor={actor}
          chip
          onOpen={actor.kind === ACTOR_KIND.AGENT ? agent?.onOpen : undefined}
        />
      )),
      ...(rest === undefined ? [] : [rest]),
    ];
  };
}

export function ChatReactions({
  message,
  react,
  agent,
}: {
  message: ReactedMessage;
  react: ChatReact;
  agent?: ChatReactingAgent | undefined;
}): ReactNode {
  const reactions = message.reactions ?? [];
  const reactorsOf = useReactorCard(agent);

  if (reactions.length === 0) return null;

  return (
    <ReactionRow>
      {reactions.map((reaction) => (
        <ReactionChip
          key={reaction.kind}
          emoji={chatReactionEmoji(reaction)}
          count={reaction.count}
          label={chatReactionWords(reaction)}
          card={{ ...chatReactionCard(reaction), reactors: reactorsOf(reaction) }}
          reacted={reaction.reacted}
          onPress={() =>
            react({
              messageId: message.id,
              kind: reaction.kind,
              reacted: !reaction.reacted,
              emoji: reaction.emoji,
            })
          }
        />
      ))}
    </ReactionRow>
  );
}
