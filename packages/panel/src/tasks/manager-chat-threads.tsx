import type { ChatThreadReplier } from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import {
  fresherThreadSummary,
  newestReaderThread,
  type PendingThreadReply,
} from "@repo/features/manager-chat-thread-summary";
import {
  CHAT_RUN_ALONE,
  CHAT_THREAD_RESOLVE_WORDS,
  CHAT_THREAD_WORDS,
  type ManagerChatLine,
} from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { chatMessageOfRow } from "@repo/features/messages-live";
import type { NewLineMark } from "@repo/features/new-line-model";
import type { AppHostRead, AppStateSnapshot } from "@repo/host/app-state";
import { selectHeldChat, selectHeldChatThread } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { type POOL_KIND, type PoolKindRows, type PoolRow, UNSEQUENCED } from "@repo/host/pool-rows";
import { IconButton, STATUS_TONE, Tooltip } from "@repo/ui";
import type { ConversationPlace } from "@repo/ui/conversation";
import { GLYPH } from "@repo/ui/icons";
import { createContext, type ReactNode, use, useMemo } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useThreadDrafted } from "../composer-drafts.js";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";
import { usePerson } from "../member-directory.js";
import { SlackThreadMark } from "../slack-thread.js";
import { selectPoolThread, useAppStateSlice } from "../use-app-state.js";
import { ThreadReplies, ThreadRule } from "./channel-message.js";
import {
  asksReader,
  useChatAsks,
  useThreadMark,
  useThreadReplies,
  withThreadAsks,
} from "./manager-chat-ask.js";
import { useReaderThreads } from "./reader-threads.js";
import { threadStandingOf, useResolvedThreads } from "./resolved-threads.js";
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

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

function poolThreadRowsOf(
  held: AppHostRead<readonly PoolRow[]> | undefined,
): readonly PooledMessage[] | undefined {
  if (held?.rows === undefined) return undefined;

  // SAFETY: LIVE_READ.POOL_THREAD holds pooled message rows for that agent and thread root.
  return held.rows as readonly PooledMessage[];
}

interface FresherSummary {
  readonly summary: ManagerChatThreadSummary | undefined;
  readonly unread: boolean;
}

function useFresherSummary(
  agentId: string,
  root: string,
  summary: ManagerChatThreadSummary | undefined,
  live: boolean,
  poolOpenSummary: ManagerChatThreadSummary | undefined,
): FresherSummary {
  const readerId = useChatAsks()?.readerId;
  const threadsRead = useReaderThreads(readerId);

  const thread = useMemo(
    () =>
      threadsRead.standing === HELD_STANDING.LIVE
        ? newestReaderThread(heldValue(threadsRead)?.threads ?? [], agentId, root)
        : undefined,
    [threadsRead, agentId, root],
  );

  const fresh = useMemo(() => {
    if (summary === undefined) return summary;

    return fresherThreadSummary(summary, {
      live,
      thread,
      open: poolOpenSummary,
    });
  }, [summary, live, thread, poolOpenSummary]);

  return { summary: fresh, unread: thread?.unread === true };
}

export function ThreadSummary({
  agentId,
  root,
  replies,
  sending,
  summary,
  live = false,
  face,
  open,
  onOpen,
}: {
  root: string;
  agentId: string;
  replies: readonly ManagerChatLine[] | undefined;
  sending?: readonly PendingThreadReply[] | undefined;
  summary?: ManagerChatThreadSummary | undefined;
  live?: boolean | undefined;
  face: ManagerFaceValue | undefined;
  open: boolean;
  onOpen: () => void;
}): ReactNode {
  const poolSelect = useMemo(() => selectPoolThread(agentId, root), [agentId, root]);
  const poolHeld = useAppStateSlice(poolSelect);

  const { poolReplies, poolPending, poolOpenSummary } = useMemo(() => {
    const rows = poolThreadRowsOf(poolHeld);

    if (rows === undefined) {
      return {
        poolReplies: NO_REPLIES,
        poolPending: undefined,
        poolOpenSummary: undefined,
      };
    }

    const sequenced: ManagerChatLine[] = [];
    const pending: PendingThreadReply[] = [];
    let rootSummary: ManagerChatThreadSummary | undefined;

    for (const row of rows) {
      if (row.agentId === null) continue;

      if (row.seq === UNSEQUENCED) {
        if (row.threadRoot !== root || row.refused !== undefined) continue;
        pending.push({
          clientKey: row.clientKey ?? row.id,
          sentAt: row.createdAt,
          ...(row.userId === null ? undefined : { sentBy: row.userId }),
          ...(row.name === null ? undefined : { authorName: row.name }),
        });
        continue;
      }

      if (row.chatId === root && open && poolHeld?.kept !== true) {
        rootSummary = chatMessageOfRow(row).thread;
      }

      if (row.threadRoot === root) {
        sequenced.push({ message: chatMessageOfRow(row), place: CHAT_RUN_ALONE });
      }
    }

    return {
      poolReplies: sequenced.toSorted((one, other) => one.message.seq - other.message.seq),
      poolPending: pending.length === 0 ? undefined : pending,
      poolOpenSummary: rootSummary,
    };
  }, [poolHeld, root, open]);

  const answered = useMemo(() => {
    const base = replies ?? NO_REPLIES;

    if (poolReplies.length === 0) return base;

    if (base.length === 0) return poolReplies;
    const seen = new Set(base.map(({ message }) => message.id));

    return [...base, ...poolReplies.filter(({ message }) => !seen.has(message.id))];
  }, [replies, poolReplies]);

  const pending = useMemo(() => {
    if (poolPending === undefined) return sending;

    if (sending === undefined || sending.length === 0) return poolPending;

    return [...sending, ...poolPending];
  }, [sending, poolPending]);

  const { summary: fresh, unread } = useFresherSummary(
    agentId,
    root,
    summary,
    live,
    poolOpenSummary,
  );

  const ids = [...new Set([...answered.map(({ message }) => message.id), ...(fresh?.asked ?? [])])];

  const messages = [root, ...ids];
  const mark = useThreadMark(agentId, messages);
  const { count, repliers } = useThreadReplies(root, answered, fresh, pending);
  const drafted = useThreadDrafted(agentId, root) && !open;

  if (count === 0 && !drafted && mark?.tone !== STATUS_TONE.ATTENTION) return null;

  return (
    <ThreadReplies
      count={count}
      faces={replierFaces(repliers, face)}
      open={open}
      mark={mark}
      drafted={drafted}
      unread={unread}
      onOpen={onOpen}
    />
  );
}

type SlackMarked = Pick<ManagerChatLiveMessage, "slackMirrored" | "slackThreadUrl">;

function useSlackRoot(agentId: string, root: string): SlackMarked | undefined {
  const select = useMemo(() => {
    const chat = selectHeldChat(agentId);
    const thread = selectHeldChatThread(agentId, root);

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

export function ThreadResolveButton({
  agentId,
  root,
  onResolved,
}: {
  agentId: string;
  root: string;
  onResolved: () => void;
}): ReactNode {
  const select = useMemo(() => selectHeldChatThread(agentId, root), [agentId, root]);
  const thread = useAppStateSlice(select)?.rows;
  const threads = useResolvedThreads(agentId);
  const replies = thread?.messages ?? [];

  const waiting = asksReader(withThreadAsks(useChatAsks(), thread?.asks, agentId), [
    root,
    ...(thread?.root?.thread?.asked ?? []),
    ...replies.map((message) => message.id),
  ]);

  if (threads === undefined || thread?.root === undefined) return null;

  const standing = threadStandingOf(
    thread.root,
    replies.map((message) => ({ message })),
  );

  if (standing.count === 0) return null;
  const resolved = threads.holds(root, standing);

  if (waiting && !resolved) return null;
  const label = resolved ? CHAT_THREAD_RESOLVE_WORDS.REOPEN : CHAT_THREAD_RESOLVE_WORDS.RESOLVE;

  return (
    <Tooltip label={label} fixedCopy>
      <IconButton
        icon={<GLYPH.RESOLVED />}
        label={label}
        pressed={resolved}
        onClick={() => {
          if (resolved) {
            threads.reopen(root);

            return;
          }

          threads.resolve(root, standing);
          onResolved();
        }}
      />
    </Tooltip>
  );
}
