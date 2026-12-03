/**
 * manager-chat-threads.tsx -- a Manager's chat's threads: Reply in thread on a message, the summary of its replies under it, and the door that opens the thread in a tab of the page's side panel.
 *
 * A Manager's chat is a team channel (`@repo/features/manager-chat-view`):
 * anyone may answer a message in its thread, the Manager with
 * `chat_send`'s `thread_ts` and a person from the thread's tab. Each
 * message of the chat offers Reply in thread among its actions
 * (`chat-message-actions.tsx`), and one others
 * answered says so under its words in Slack's thread bar, with the faces
 * of who answered and when the last did (`ThreadSummary`), then why the thread needs the reader in the attention
 * ink ("2 replies · Asked you", "Mentioned you", "Reminder"), by the rule
 * the Inbox counts it by, so a thread asking them is not missed, else where
 * its ask stands, muted ("Answered", "Waiting on Grace Hopper"); a root
 * asking before anyone answered says it beside Reply in thread. Either opens its thread in a Thread tab of the page's
 * side panel (`ThreadDoorsProvider`), the panel every page opens beside it,
 * resized and kept as it is, whose box, the chat's own composer, sends the
 * reader's words and files to the chat as a reply in that thread
 * (`threadRoot`). A reply also posted to the chat stands at its top too,
 * where both open the thread it stands in.
 */

import type { ChatThreadReplier } from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import { CHAT_THREAD_WORDS, type ManagerChatLine } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { MANAGER_THREADS_PAGE } from "@repo/features/manager-threads-live";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { ThreadReplies, ThreadRule } from "@repo/ui";
import type { ConversationPlace } from "@repo/ui/conversation";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, use, useMemo } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { usePerson } from "../member-directory.js";
import { appStateQuery, selectManagerChatThread } from "../use-app-state.js";
import { useChatAsks, useThreadMark, useThreadReplies } from "./manager-chat-ask.js";

/** The words of a thread's presses and its box, as every client says them. */
export const THREAD_WORDS = CHAT_THREAD_WORDS;

/** A person's face beside a thread's summary, as their account stands. */
function PersonFace({ userId, name }: { userId: string | null; name: string }): ReactNode {
  const actor = usePerson(userId === null ? undefined : { userId, name });

  return <ActorMark actor={actor} size={ACTOR_SIZE.ROW} />;
}

const NO_REPLIES: readonly ManagerChatLine[] = [];

/** One face to each replier, in the order they first replied: the Manager's, or each person's. */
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
      <PersonFace userId={replier.userId} name={replier.name} />
    ),
  );
}

/**
 * `summary` as fresh as the reads following its thread now say. A row the
 * chat's newest page holds (`live`) is the service's word now; an older
 * page's row stands as that page was read, so the reader's threads stand
 * for it where their live answer's newest page holds the thread, and else
 * the thread's own read while it stands open: whole, its replies; in part,
 * the replies it holds written since the row's page was read.
 * Note that a read is weighed by when it answered, never by its replies'
 * times, which a rewind moves back, and that what a launch kept, or a page
 * of the reader's threads read earlier, says nothing.
 */
function useFresherSummary(
  agentId: string,
  root: string,
  summary: ManagerChatThreadSummary | undefined,
  live: boolean,
  open: boolean,
): ManagerChatThreadSummary | undefined {
  const select = useMemo(() => selectManagerChatThread(agentId, root), [agentId, root]);
  const held = useQuery({ ...appStateQuery, select }).data;
  const readerId = useChatAsks()?.readerId;
  const threadsRead = useHeld(managerThreadsQuery(readerId));

  const thread = useMemo(() => {
    if (threadsRead.standing !== HELD_STANDING.LIVE) return undefined;

    const newest = (heldValue(threadsRead)?.threads ?? [])
      .toSorted((one, other) => other.latestSeq - one.latestSeq)
      .slice(0, MANAGER_THREADS_PAGE);

    return newest.find((each) => each.agentId === agentId && each.rootId === root);
  }, [threadsRead, agentId, root]);

  return useMemo(() => {
    if (summary === undefined || live) return summary;

    const following =
      open && held?.rows !== undefined && held.kept !== true ? held.rows : undefined;

    const whole = following?.before === undefined && (following?.gaps?.length ?? 0) === 0;
    const newestAt = following?.messages[0]?.createdAt;

    // Note that an open thread read only in part still says its newest replies, so those written since the row's page was read count on it and its time is theirs.
    const newer =
      following === undefined
        ? 0
        : following.messages.filter((message) => message.createdAt > (summary.lastAt ?? 0)).length;

    const fresh =
      thread !== undefined
        ? { count: thread.replyCount, lastAt: thread.lastActivityAt }
        : following !== undefined && whole
          ? { count: following.messages.length, lastAt: newestAt ?? null }
          : following !== undefined && newestAt !== undefined && newestAt > (summary.lastAt ?? 0)
            ? { count: summary.count + newer, lastAt: newestAt }
            : summary;

    return fresh.count === summary.count && fresh.lastAt === summary.lastAt
      ? summary
      : { ...summary, count: fresh.count, lastAt: fresh.lastAt };
  }, [summary, live, held, thread, open]);
}

/** The summary of a thread under the message it stands on, which opens it, marked with where its asks stand; none where no one answered it and it asks nothing. */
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
  /** The id of the message the thread stands on. */
  root: string;
  /** The Manager whose chat the thread stands in. */
  agentId: string;
  replies: readonly ManagerChatLine[] | undefined;
  /** The thread as the message it stands on summarizes it where the chat is read by its own messages, which stands for the replies where none are read. */
  summary?: ManagerChatThreadSummary | undefined;
  /** Whether the chat's newest page holds the message, so its summary is the service's word now. */
  live?: boolean | undefined;
  /** The Manager's face, beside its replies. */
  face: ManagerFaceValue | undefined;
  open: boolean;
  onOpen: () => void;
}): ReactNode {
  const answered = replies ?? NO_REPLIES;
  const fresh = useFresherSummary(agentId, root, summary, live, open);

  // Note that where no reply is read, the replies an ask stands on are those the summary names, which mark the thread as its asks stand.
  const ids =
    answered.length === 0 && fresh !== undefined
      ? fresh.asked
      : answered.map(({ message }) => message.id);

  const messages = [root, ...ids];
  const mark = useThreadMark(agentId, messages);
  // Note that an answer given in the Inbox stands among the thread's replies, so it counts as one, its writer's face stands among the repliers', and it may be the latest, as the thread's tab lays it.
  const { count, lastAt, repliers } = useThreadReplies(root, answered, fresh);

  if (count === 0 && mark === undefined) return null;

  // Note that a thread asking something before anyone answered offers Reply in thread in the count's place, beside where its ask stands.
  return (
    <ThreadReplies
      count={count}
      lastAt={lastAt}
      faces={replierFaces(repliers, face)}
      open={open}
      mark={mark}
      onOpen={onOpen}
    />
  );
}

/** The rule over a thread's replies in its tab, counting them, marked as its summary is (`useThreadMark`), by the thread's `messages`, its root first. */
export function ThreadAskRule({
  agentId,
  count,
  messages,
}: {
  /** The Manager whose chat the thread stands in. */
  agentId: string;
  count: number;
  messages: readonly string[];
}): ReactNode {
  return <ThreadRule count={count} mark={useThreadMark(agentId, messages)} />;
}

/** Where the chat opens its threads: the one its page's side panel shows, and the press that opens one there. */
export interface ThreadDoors {
  /** The thread the panel shows, by the message it stands on; none while it shows none. */
  readonly open: string | undefined;
  readonly onOpen: (root: string) => void;
}

const ThreadDoorsContext = createContext<ThreadDoors | undefined>(undefined);

/** Hands a Manager's chat the side panel its threads open in: its page's. */
export const ThreadDoorsProvider = ThreadDoorsContext.Provider;

/** Where the chat opens its threads; none where nothing beside it shows one, and its messages offer no thread. */
export function useThreadDoors(): ThreadDoors | undefined {
  return use(ThreadDoorsContext);
}

const ChatPlaceContext = createContext<ConversationPlace | undefined>(undefined);

/** Hands a Manager's chat where its page keeps it scrolled across visits (`manager-page-held.ts`). */
export const ChatPlaceProvider = ChatPlaceContext.Provider;

/** Where the chat's page keeps it scrolled; none where nothing does, and the chat opens at its end each time. */
export function useChatPlace(): ConversationPlace | undefined {
  return use(ChatPlaceContext);
}
