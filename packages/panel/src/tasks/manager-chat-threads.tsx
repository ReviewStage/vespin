import type { ChatThreadReplier } from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import {
  fresherThreadSummary,
  newestReaderThread,
} from "@repo/features/manager-chat-thread-summary";
import { CHAT_THREAD_WORDS, type ManagerChatLine } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { NewLineMark } from "@repo/features/new-line-model";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { SlackThreadMark, STATUS_TONE, ThreadReplies, ThreadRule } from "@repo/ui";
import type { ConversationPlace } from "@repo/ui/conversation";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";

import { createContext, type ReactNode, use, useMemo } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useThreadDrafted } from "../composer-drafts.js";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { usePerson } from "../member-directory.js";
import { selectManagerChat, selectManagerChatThread, useAppStateSlice } from "../use-app-state.js";
import { useChatAsks, useThreadMark, useThreadReplies } from "./manager-chat-ask.js";
import { useOpenLink } from "./use-open-link.js";

export const THREAD_WORDS = CHAT_THREAD_WORDS;

function PersonFace({
  userId,
  name,
  picture,
}: {
  userId: string | null;
  name: string;
  picture: string | undefined;
}): ReactNode {
  const actor = usePerson(
    userId === null ? undefined : { userId, name },
    userId === null && picture !== undefined ? { name, picture } : undefined,
  );

  return <ActorMark actor={actor} size={ACTOR_SIZE.ROW} />;
}

const NO_REPLIES: readonly ManagerChatLine[] = [];

function replierFaces(
  repliers: readonly ChatThreadReplier[],
  face: ManagerFaceValue | undefined,
): readonly ReactNode[] {
  return repliers.map((replier) =>
    replier.kind === MANAGER_CHAT_AUTHOR.AGENT ? (
      face === undefined ? null : (
        <ManagerFace face={face} size={MANAGER_FACE_SIZE.ROW} />
      )
    ) : (
      <PersonFace userId={replier.userId} name={replier.name} picture={replier.picture} />
    ),
  );
}

function useFresherSummary(
  agentId: string,
  root: string,
  summary: ManagerChatThreadSummary | undefined,
  live: boolean,
  open: boolean,
): ManagerChatThreadSummary | undefined {
  const select = useMemo(() => selectManagerChatThread(agentId, root), [agentId, root]);
  const held = useAppStateSlice(select);
  const readerId = useChatAsks()?.readerId;
  const threadsRead = useHeld(managerThreadsQuery(readerId));

  const thread = useMemo(
    () =>
      threadsRead.standing === HELD_STANDING.LIVE
        ? newestReaderThread(heldValue(threadsRead)?.threads ?? [], agentId, root)
        : undefined,
    [threadsRead, agentId, root],
  );

  return useMemo(() => {
    if (summary === undefined) return summary;
    const following = open && held?.kept !== true ? held?.rows : undefined;

    return fresherThreadSummary(summary, { live, thread, open: following?.root?.thread });
  }, [summary, live, held, thread, open]);
}

export function ThreadSummary({
  agentId,
  root,
  replies,
  summary,
  live = false,
  face,
  open,
  onOpen,
}: {
  root: string;
  agentId: string;
  replies: readonly ManagerChatLine[] | undefined;
  summary?: ManagerChatThreadSummary | undefined;
  live?: boolean | undefined;
  face: ManagerFaceValue | undefined;
  open: boolean;
  onOpen: () => void;
}): ReactNode {
  const answered = replies ?? NO_REPLIES;
  const fresh = useFresherSummary(agentId, root, summary, live, open);

  const ids =
    answered.length === 0 && fresh !== undefined
      ? fresh.asked
      : answered.map(({ message }) => message.id);

  const messages = [root, ...ids];
  const mark = useThreadMark(agentId, messages);
  const { count, lastAt, repliers } = useThreadReplies(root, answered, fresh);
  const drafted = useThreadDrafted(agentId, root) && !open;

  if (count === 0 && !drafted && mark?.tone !== STATUS_TONE.ATTENTION) return null;

  return (
    <ThreadReplies
      count={count}
      lastAt={lastAt}
      faces={replierFaces(repliers, face)}
      open={open}
      mark={mark}
      drafted={drafted}
      onOpen={onOpen}
    />
  );
}

type SlackMarked = Pick<ManagerChatLiveMessage, "slackMirrored" | "slackThreadUrl">;

function useSlackRoot(agentId: string, root: string): SlackMarked | undefined {
  const select = useMemo(() => {
    const chat = selectManagerChat(agentId);
    const thread = selectManagerChatThread(agentId, root);

    return (state: AppStateSnapshot): SlackMarked | undefined => {
      const held = thread(state)?.rows?.root;

      if (held?.id === root) return held;

      return chat(state)?.rows?.messages.find((message) => message.id === root);
    };
  }, [agentId, root]);

  return useAppStateSlice(select);
}

export function ChatSlackMark({ message }: { message: SlackMarked | undefined }): ReactNode {
  const openLink = useOpenLink();

  if (message?.slackMirrored !== true) return null;

  return <SlackThreadMark href={message.slackThreadUrl} onOpen={openLink} />;
}

export function MessageSlackMark({ href }: { href: string }): ReactNode {
  const openLink = useOpenLink();

  return <SlackThreadMark href={href} onOpen={openLink} />;
}

export function ThreadSlackMark({ agentId, root }: { agentId: string; root: string }): ReactNode {
  return <ChatSlackMark message={useSlackRoot(agentId, root)} />;
}

export function ThreadAskRule({
  agentId,
  count,
  messages,
}: {
  agentId: string;
  count: number;
  messages: readonly string[];
}): ReactNode {
  return <ThreadRule count={count} mark={useThreadMark(agentId, messages)} />;
}

export interface OpenedThread {
  readonly agentId: string;
  readonly root: string;
  readonly mark?: NewLineMark | undefined;
}

export interface ThreadDoors {
  readonly open: string | undefined;
  readonly onOpen: (opened: OpenedThread) => void;
}

const ThreadDoorsContext = createContext<ThreadDoors | undefined>(undefined);

export const ThreadDoorsProvider = ThreadDoorsContext.Provider;

export function useThreadDoors(): ThreadDoors | undefined {
  return use(ThreadDoorsContext);
}

const ChatPlaceContext = createContext<ConversationPlace | undefined>(undefined);

export const ChatPlaceProvider = ChatPlaceContext.Provider;

export function useChatPlace(): ConversationPlace | undefined {
  return use(ChatPlaceContext);
}
