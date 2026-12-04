import type { EmojiGroup } from "@repo/features/emoji-model";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MANAGER_CHAT_REACTION,
  type ManagerChatLiveMessage,
  type ManagerChatReaction,
  type ManagerChatReactionCount,
  type ManagerChatReactionPress,
  reactionOfEmoji,
  withReactionPress,
} from "@repo/features/manager-chat-live";
import {
  CHAT_ADD_REACTION_WORDS,
  CHAT_REACTION_PICKER_WORDS,
  CHAT_REACTION_REFUSED_WORDS,
  CHAT_REACTION_UNNAMED_WORDS,
  chatReactionCard,
  chatReactionEmoji,
  chatReactionOthers,
  chatReactionWords,
  MANAGER_CHAT_REACTION_FACES,
} from "@repo/features/manager-chat-view";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { slackEmojiIndex } from "@repo/features/slack-emoji";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  BUTTON_SIZE,
  HeldMessageAction,
  IconPicker,
  IconPickerEmoji,
  IconPickerMenuPanel,
  POPOVER_WIDTH,
  PopoverIconButton,
  type ReactionCardReactor,
  ReactionChip,
  ReactionRow,
  STATUS_TONE,
  useEmojiGroups,
} from "@repo/ui";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  personActor,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { SmilePlusIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useCallback, useRef, useState } from "react";
import { pressMutation } from "../act-mutations.js";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { MessageAction } from "../ai-elements/message.js";
import type { MenuEntry } from "../desktop/action-menu.js";
import { useMemberDirectory } from "../member-directory.js";
import { QUERY_ROOT } from "../query-keys.js";
import { showToast } from "../toast.js";
import { drawAhead } from "../use-app-state.js";

const OFFERED: readonly ManagerChatReaction[] = Object.values(MANAGER_CHAT_REACTION);

export type ChatReact = (press: ManagerChatReactionPress) => void;

const slackEmojiQuery = queryOptions({
  queryKey: [QUERY_ROOT.SLACK_EMOJI],
  queryFn: () =>
    import("@repo/features/slack-emoji-names").then((module) =>
      slackEmojiIndex(module.SLACK_EMOJI_NAMES),
    ),
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  retry: false,
});

function withChatPress(
  state: AppStateSnapshot,
  agentId: string,
  press: ManagerChatReactionPress,
): AppStateSnapshot {
  const chats = state[LIVE_READ.MANAGER_CHAT];
  const held = chats[agentId];
  const chat = held?.rows;

  if (held === undefined || chat === undefined) return state;
  const messages = withReactionPress(chat.messages, press);

  if (messages === chat.messages) return state;

  return {
    ...state,
    [LIVE_READ.MANAGER_CHAT]: { ...chats, [agentId]: { ...held, rows: { ...chat, messages } } },
  };
}

function threadWithPress(
  thread: ManagerThreadView,
  agentId: string,
  press: ManagerChatReactionPress,
): ManagerThreadView {
  if (thread.agentId !== agentId) return thread;
  const [root] = withReactionPress([thread.root], press);
  const replies = withReactionPress(thread.replies, press);

  return root === thread.root && replies === thread.replies
    ? thread
    : { ...thread, root: root ?? thread.root, replies };
}

function withThreadsPress(
  state: AppStateSnapshot,
  agentId: string,
  press: ManagerChatReactionPress,
): AppStateSnapshot {
  const held = state[LIVE_READ.MANAGER_THREADS];
  let changed = false;

  const drawn = Object.fromEntries(
    Object.entries(held).map(([account, read]) => {
      const page = read.rows;

      if (page === undefined) return [account, read];
      const threads = page.threads.map((thread) => threadWithPress(thread, agentId, press));

      if (threads.every((thread, at) => thread === page.threads[at])) return [account, read];
      changed = true;

      return [account, { ...read, rows: { ...page, threads } }];
    }),
  );

  return changed ? { ...state, [LIVE_READ.MANAGER_THREADS]: drawn } : state;
}

function reactedTo(message: ManagerChatLiveMessage, kind: string): boolean {
  return message.reactions?.some((each) => each.kind === kind && each.reacted) ?? false;
}

export function useChatReact(agentId: string): ChatReact {
  const client = useQueryClient();
  const { mutateAsync: react } = useMutation(pressMutation(ACT_KIND.AGENTS_CHAT_REACT));

  return useCallback(
    (press: ManagerChatReactionPress) => {
      const { promise: settled, resolve } = Promise.withResolvers<void>();
      drawAhead(
        client,
        (state) => withThreadsPress(withChatPress(state, agentId, press), agentId, press),
        settled,
      );
      const { emoji, ...reaction } = press;

      react(emoji === undefined ? { agentId, ...reaction } : { agentId, ...reaction, emoji }).then(
        (answer) => {
          if ("failure" in answer) {
            showToast({
              words: CHAT_REACTION_REFUSED_WORDS,
              tone: STATUS_TONE.DANGER,
              failure: {
                surface: FAILURE_SURFACE.ACT,
                act: ACT_KIND.AGENTS_CHAT_REACT,
                cause: answer,
                about: failureAboutOf({ agentId }),
              },
            });
          }

          resolve();
        },
        () => resolve(),
      );
    },
    [agentId, client, react],
  );
}

function usePickedReaction(message: ManagerChatLiveMessage, react: ChatReact | undefined) {
  const client = useQueryClient();

  return (emoji: string) => {
    if (react === undefined) return;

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

const QUICK: EmojiGroup = {
  name: CHAT_REACTION_PICKER_WORDS.QUICK,
  emojis: OFFERED.map((kind) => ({
    emoji: MANAGER_CHAT_REACTION_FACES[kind].emoji,
    name: MANAGER_CHAT_REACTION_FACES[kind].name,
    terms: [],
    words: [],
  })),
};

function ReactionEmojiPicker({
  search,
  onEmoji,
}: {
  search?: RefObject<HTMLInputElement | null> | undefined;
  onEmoji: (emoji: string) => void;
}): ReactNode {
  const [query, setQuery] = useState("");
  const emoji = useEmojiGroups();

  return (
    <ReplayUnmask>
      <IconPicker
        searchLabel={CHAT_REACTION_PICKER_WORDS.SEARCH}
        search={search}
        query={query}
        onQuery={setQuery}
        legend={CHAT_REACTION_PICKER_WORDS.LEGEND}
      >
        <IconPickerEmoji
          groups={emoji.data}
          failed={emoji.isError}
          query={query}
          chosen={undefined}
          onEmoji={onEmoji}
          lead={QUICK}
        />
      </IconPicker>
    </ReplayUnmask>
  );
}

function AddReactionAction({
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

export function ReactMessageActions({
  message,
  react,
  picking,
  onPicking,
}: {
  message: ManagerChatLiveMessage;
  react: ChatReact;
  picking: boolean;
  onPicking: (picking: boolean) => void;
}): ReactNode {
  const picked = usePickedReaction(message, react);

  return (
    <>
      {OFFERED.map((kind) => {
        const reacted = reactedTo(message, kind);
        const face = MANAGER_CHAT_REACTION_FACES[kind];

        return (
          <MessageAction
            key={kind}
            label={face.press}
            tooltip
            pressed={reacted}
            onClick={() => react({ messageId: message.id, kind, reacted: !reacted })}
          >
            <span aria-hidden="true">{face.emoji}</span>
          </MessageAction>
        );
      })}
      <HeldMessageAction>
        <AddReactionAction open={picking} onOpenChange={onPicking} onEmoji={picked} />
      </HeldMessageAction>
    </>
  );
}

export function useChatReactionMenu(
  message: ManagerChatLiveMessage,
  react: ChatReact | undefined,
): readonly MenuEntry[] {
  const picked = usePickedReaction(message, react);

  if (react === undefined) return [];

  const offered = OFFERED.map((kind) => {
    const reacted = reactedTo(message, kind);
    const face = MANAGER_CHAT_REACTION_FACES[kind];

    return {
      label: face.press,
      icon: <span aria-hidden="true">{face.emoji}</span>,
      onSelect: () => react({ messageId: message.id, kind, reacted: !reacted }),
    };
  });

  return [
    ...offered,
    {
      label: CHAT_ADD_REACTION_WORDS,
      icon: <SmilePlusIcon aria-hidden="true" />,
      width: POPOVER_WIDTH.FIT,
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

  return (reaction: ManagerChatReactionCount): readonly ReactionCardReactor[] => {
    const face = (actor: Actor) => <ActorMark actor={actor} size={ACTOR_SIZE.MARK} />;

    const you = reaction.reacted
      ? [
          {
            face: face(
              personActor(
                { userId: readerId ?? "", name: READER_WORDS },
                members,
                readerId,
                former,
              ),
            ),
            name: READER_WORDS,
          },
        ]
      : [];

    const others = (reaction.by ?? []).map((name, at) => ({
      face: face(actorOf(name, reaction.byUserIds?.[at])),
      name,
    }));

    const rest = chatReactionOthers(reaction);

    return [...you, ...others, ...(rest === undefined ? [] : [{ name: rest }])];
  };
}

export function ChatReactions({
  message,
  react,
  agent,
}: {
  message: ManagerChatLiveMessage;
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
