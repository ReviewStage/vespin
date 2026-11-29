/**
 * manager-chat-threads.tsx -- a Manager's chat's threads: Reply in thread on a message, the summary of its replies under it, and the door that opens the thread in a tab of the page's side panel.
 *
 * A Manager's chat is a team channel (`@repo/features/manager-chat-view`):
 * anyone may answer a message in its thread, the Manager with
 * `chat_send`'s `thread_ts` and a person from the thread's tab. Each
 * message of the chat offers Reply in thread among its actions
 * (`chat-message-actions.tsx`), and one others
 * answered says so under its words with the faces of who answered
 * (`ThreadSummary`), and where the thread holds an ask, where it stands:
 * Waiting on you in the needs-you tone while it waits on the reader, by the
 * rule the Inbox counts it by, so a thread asking them is not missed, and
 * quietly once answered or while it waits on another member. Either opens its thread in a Thread tab of the page's
 * side panel (`ThreadDoorsProvider`), the panel every page opens beside it,
 * resized and kept as it is, whose box, the chat's own composer, sends the
 * reader's words and files to the chat as a reply in that thread
 * (`threadRoot`). A reply also posted to the chat stands at its top too,
 * where both open the thread it stands in.
 */

import {
  THREAD_ASK,
  THREAD_ASK_WORDS,
  type ThreadAskStanding,
  waitingOnWords,
} from "@repo/features/inbox-feed-model";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { CHAT_THREAD_WORDS, type ManagerChatLine } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { STATUS_TONE, type ThreadMark, ThreadReplies, ThreadRule } from "@repo/ui";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { createContext, type ReactNode, use } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { usePerson } from "../member-directory.js";
import { useThreadAskStanding } from "./manager-chat-ask.js";

/** The words of a thread's presses and its box, as every client says them. */
export const THREAD_WORDS = CHAT_THREAD_WORDS;

/** A person's face beside a thread's summary, as their account stands. */
function PersonFace({ userId, name }: { userId: string | null; name: string }): ReactNode {
  const actor = usePerson(userId === null ? undefined : { userId, name });

  return <ActorMark actor={actor} size={ACTOR_SIZE.ROW} />;
}

/** One face to each replier, in the order they first answered: the Manager's, or each person's. */
function replierFaces(
  replies: readonly ManagerChatLine[],
  face: ManagerFaceValue | undefined,
): readonly ReactNode[] {
  const seen = new Set<string>();
  const faces: ReactNode[] = [];

  for (const { message } of replies) {
    const manager = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
    const who = manager ? MANAGER_CHAT_AUTHOR.AGENT : (message.authorUserId ?? message.authorName);

    if (seen.has(who)) continue;
    seen.add(who);

    faces.push(
      manager ? (
        face === undefined ? null : (
          <ManagerFace face={face} size={MANAGER_FACE_SIZE.ROW} />
        )
      ) : (
        <PersonFace userId={message.authorUserId} name={message.authorName} />
      ),
    );
  }

  return faces;
}

/** A thread's mark as its summary draws it: where its asks stand, in the needs-you tone while one waits on the reader. */
function askMark(standing: ThreadAskStanding): ThreadMark {
  switch (standing.kind) {
    case THREAD_ASK.NEEDS_YOU:
      return { words: THREAD_ASK_WORDS.NEEDS_YOU, tone: STATUS_TONE.ATTENTION };
    case THREAD_ASK.WAITING_ON:
      return { words: waitingOnWords(standing.waitsOn.name), tone: STATUS_TONE.NEUTRAL };
    case THREAD_ASK.ANSWERED:
      return { words: THREAD_ASK_WORDS.ANSWERED, tone: STATUS_TONE.NEUTRAL };
  }
}

/** The summary of a thread under the message it stands on, which opens it, marked with where its asks stand; none where no one answered it and it asks nothing. */
export function ThreadSummary({
  root,
  replies,
  face,
  open,
  onOpen,
}: {
  /** The id of the message the thread stands on. */
  root: string;
  replies: readonly ManagerChatLine[] | undefined;
  /** The Manager's face, beside its replies. */
  face: ManagerFaceValue | undefined;
  open: boolean;
  onOpen: () => void;
}): ReactNode {
  const answered = replies ?? [];
  const standing = useThreadAskStanding([root, ...answered.map(({ message }) => message.id)]);

  if (answered.length === 0 && standing === undefined) return null;

  // Note that a thread asking something before anyone answered offers Reply in thread in the count's place, beside where its ask stands.
  return (
    <ThreadReplies
      count={answered.length}
      label={answered.length === 0 ? THREAD_WORDS.REPLY : undefined}
      faces={replierFaces(answered, face)}
      open={open}
      mark={standing === undefined ? undefined : askMark(standing)}
      onOpen={onOpen}
    />
  );
}

/** The rule over a thread's replies in its tab, counting them, marked with where the thread's asks stand, those its `messages` carry, its root first. */
export function ThreadAskRule({
  count,
  messages,
}: {
  count: number;
  messages: readonly string[];
}): ReactNode {
  const standing = useThreadAskStanding(messages);

  return <ThreadRule count={count} mark={standing === undefined ? undefined : askMark(standing)} />;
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
