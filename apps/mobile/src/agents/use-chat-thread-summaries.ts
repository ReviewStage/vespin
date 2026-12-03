/**
 * use-chat-thread-summaries.ts -- each thread's summary in a Manager's chat as fresh as the reads following it now say, which its row counts by where the chat is read by its own messages.
 *
 * Where the host reads a chat by its own messages (`ReadsThreadsApart`),
 * each of its rows carries its thread's summary in place of the replies,
 * as the chat's page was read. A row the newest page holds is answered anew
 * by the chat's live read; an older page's row is freshened from the
 * reader's threads where their live answer's newest page holds the thread
 * (`fresherThreadSummary`), as the panel's chat does. Note that a thread's
 * own read never stands for it here, as it does in the panel while the
 * thread stands open beside the chat: the app opens a thread on a page of
 * its own over the chat, so the chat is never drawn while its thread is
 * open. Where the chat is read with its replies, no row carries a summary,
 * and none is handed.
 */

import type {
  ManagerChatLiveMessage,
  ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import {
  fresherThreadSummary,
  newestChatPage,
  newestReaderThread,
} from "@repo/features/manager-chat-thread-summary";
import { HELD_STANDING } from "@repo/host/held-read";
import { useMemo } from "react";
import { useManagerThreads } from "../inbox/use-manager-threads.js";

/** No summary fresher than its row's; the same map each time, so the chat's items memoized on it hold still. */
const NO_SUMMARIES: ReadonlyMap<string, ManagerChatThreadSummary> = new Map();

/** The summaries of the Manager `agentId`'s chat `messages` held, newest first, that the reads following their threads say anew, by the root's id; a row missing stands as its page was read. */
export function useChatThreadSummaries(
  agentId: string,
  messages: readonly ManagerChatLiveMessage[] | undefined,
): ReadonlyMap<string, ManagerChatThreadSummary> {
  const { page, standing } = useManagerThreads(messages !== undefined);

  return useMemo(() => {
    const live = newestChatPage(messages);
    // Note that what a launch kept of the reader's threads says nothing, since it may count fewer than a row read since.
    const threads = standing === HELD_STANDING.LIVE ? (page?.threads ?? []) : [];
    const summaries = new Map<string, ManagerChatThreadSummary>();

    for (const message of messages ?? []) {
      if (message.threadRoot !== null || message.thread === undefined) continue;

      const fresh = fresherThreadSummary(message.thread, {
        live: live.has(message.id),
        thread: newestReaderThread(threads, agentId, message.id),
      });

      if (fresh !== message.thread) summaries.set(message.id, fresh);
    }

    return summaries.size === 0 ? NO_SUMMARIES : summaries;
  }, [agentId, messages, page, standing]);
}
