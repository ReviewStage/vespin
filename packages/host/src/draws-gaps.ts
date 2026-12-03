/**
 * draws-gaps.ts -- whether the client the host serves draws a log's gaps, so a newest page standing past what a log holds may be laid after it with the messages between as a gap rather than in its place, and whether it reads a Manager chat's threads on their own.
 */

import { Context } from "effect";

/**
 * Whether the windows the host serves draw a chat's and a transcript's gaps
 * (`AppManagerChat.gaps`, `AppTranscript.gaps`) where they stand and read
 * them as the reader reaches them: the panel's do, so the desktop and the
 * web say so. Where none says so, a newest page standing past what a log
 * holds replaces it whole, as before gaps, so a client that draws none
 * never leaves messages unread between those it draws.
 */
export const DrawsGaps = Context.Reference<boolean>("@repo/host/DrawsGaps", {
  defaultValue: () => false,
});

/**
 * Whether the windows the host serves read a Manager chat's threads on their
 * own (`MANAGER_CHAT_THREAD_READ`), so its chat is read paged by its own
 * messages, each carrying its thread's summary, and none of the replies
 * (`MANAGER_CHAT_PAGING`): the panel's do, so the desktop and the web say
 * so. Where none says so, the chat is read 50 messages a page, replies
 * among them, as before, which a client drawing its threads from the chat's
 * own messages reads them from.
 */
export const ReadsThreadsApart = Context.Reference<boolean>("@repo/host/ReadsThreadsApart", {
  defaultValue: () => false,
});
