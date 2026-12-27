import {
  type AccountInboxItemsLiveRows,
  INBOX_THREAD_READ,
  type InboxThreadLiveAnswer,
  inboxOfLiveRows,
  inboxOfLiveRowsInSlices,
  inboxOfLiveRowsLaid,
  inboxThreadShort,
} from "@repo/features/inbox-live";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import { Effect, Option, Schema } from "effect";
import { answersWhole, type LiveFailure, type SyncStanding } from "./live-follow.js";

const SHORT_READS = 4;

export const INBOX_PREP_SLICE = 25;

export type InboxThreadRead = (
  itemId: string,
) => Effect.Effect<InboxThreadLiveAnswer | LiveFailure>;

export interface InboxThreadPage {
  readonly item: InboxItem;
  readonly older?: boolean;
}

const decodeThread = Schema.decodeUnknownOption(INBOX_THREAD_READ.rows);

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

export interface ThreadsLaid {
  readonly items: readonly InboxItem[];
  readonly whole: boolean;
}

export function threadsLaid(
  rows: AccountInboxItemsLiveRows,
  standing: SyncStanding | undefined,
  held: (itemId: string) => readonly InboxMessage[] | undefined,
  read: InboxThreadRead,
): Effect.Effect<ThreadsLaid> {
  if (answersWhole(standing)) {
    if (standing?.paged === true && standing.carried !== undefined) {
      return Effect.map(inboxOfLiveRowsInSlices(rows, INBOX_PREP_SLICE), (items) => ({
        items,
        whole: true,
      }));
    }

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
