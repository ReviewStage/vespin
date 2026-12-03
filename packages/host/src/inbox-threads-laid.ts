/**
 * inbox-threads-laid.ts -- an Inbox thread read by its messages (`INBOX_THREAD_READ`): the threads of an answer that carries each moved item's messages that moved alone, laid over those held, each left short read whole, and the page of a thread older than one of its messages.
 *
 * Behind Instant surfaces the account's items are read with their threads
 * paged (`INBOX_THREADS`): past a sync id each moved item carries only its
 * messages that moved, which are joined by id onto the thread held of it and
 * cut to what a whole read carries (`inboxOfLiveRowsLaid`), so a reply sends
 * the new message alone and a thread stands as a whole read would answer it.
 * A thread the follow never held, or held short, as one of an item the
 * reader newly reaches, holds fewer messages than its stamp counts
 * (`inboxThreadShort`), and is read whole by itself. Where that read is not
 * answered the answer is laid as it came, and the follow reads whole next.
 */

import {
  type AccountInboxItemsLiveRows,
  INBOX_THREAD_READ,
  type InboxThreadLiveAnswer,
  inboxOfLiveRows,
  inboxOfLiveRowsLaid,
  inboxThreadShort,
} from "@repo/features/inbox-live";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import { Effect, Option, Schema } from "effect";
import type { LiveFailure, SyncStanding } from "./live-follow.js";

/** How many threads left short are read at once. */
const SHORT_READS = 4;

/** One inbox thread's newest messages read by itself, as the items read carries them. */
export type InboxThreadRead = (
  itemId: string,
) => Effect.Effect<InboxThreadLiveAnswer | LiveFailure>;

/** A page of a thread as read: its item, with the page's messages as its thread, and whether older ones stand below them, where it was read below a message. */
export interface InboxThreadPage {
  readonly item: InboxItem;
  readonly older?: boolean;
}

const decodeThread = Schema.decodeUnknownOption(INBOX_THREAD_READ.rows);

/** The page a thread read answered; none where it was not answered, or carried no item. */
export function threadPageOf(
  answer: InboxThreadLiveAnswer | LiveFailure,
): InboxThreadPage | undefined {
  if ("failure" in answer) return undefined;
  const { items, messages, files } = answer.queries;
  const rows = decodeThread({ items: items.rows, messages: messages.rows, files: files.rows });

  if (Option.isNone(rows)) return undefined;
  const [item] = inboxOfLiveRows(rows.value);

  if (item === undefined) return undefined;

  return answer.older === undefined ? { item } : { item, older: answer.older };
}

/** An answer's items as laid: each with its thread, and whether every thread stands whole, none left short that could not be read. */
export interface ThreadsLaid {
  readonly items: readonly InboxItem[];
  readonly whole: boolean;
}

/**
 * The items an answer carries, each with its thread: as it carries them,
 * unless it was asked with threads paged (`paged`) and answers past a sync
 * id, where each thread is laid over the one held (`held`), and each left
 * short is read by itself (`read`). Note that a thread whose read is not
 * answered is laid as it came, and the answer said not whole.
 */
export function threadsLaid(
  rows: AccountInboxItemsLiveRows,
  standing: SyncStanding | undefined,
  paged: boolean,
  held: (itemId: string) => readonly InboxMessage[] | undefined,
  read: InboxThreadRead,
): Effect.Effect<ThreadsLaid> {
  if (!paged || standing?.past === undefined) {
    return Effect.succeed({ items: inboxOfLiveRows(rows), whole: true });
  }

  const laid = inboxOfLiveRowsLaid(rows, held);
  const counts = new Map(rows.stamps.map((stamp) => [stamp.id, stamp.messages]));

  const short = laid.filter((item) => inboxThreadShort(item, counts.get(item.id) ?? 0));

  if (short.length === 0) return Effect.succeed({ items: laid, whole: true });

  return Effect.map(
    Effect.forEach(
      short,
      (item) => Effect.map(read(item.id), (answer) => [item.id, threadPageOf(answer)] as const),
      { concurrency: SHORT_READS },
    ),
    (pages) => {
      const read = new Map(pages);

      const items = laid.map((item) => {
        const page = read.get(item.id);
        const thread = page?.item.thread;

        return thread === undefined ? item : { ...item, thread };
      });

      return { items, whole: pages.every(([, page]) => page !== undefined) };
    },
  );
}
