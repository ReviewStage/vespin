import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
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

function unanswered(answer: InboxThreadLiveAnswer | LiveFailure): boolean {
  return "failure" in answer && answer.failure !== AGENT_CALL_FAILURE.NOT_FOUND;
}

export interface ThreadsLaid {
  readonly items: readonly InboxItem[];
  readonly missed: readonly string[];
}

export interface ThreadsOwed {
  readonly joined: (
    rows: AccountInboxItemsLiveRows,
    standing: SyncStanding | undefined,
  ) => AccountInboxItemsLiveRows;
  readonly left: (rows: AccountInboxItemsLiveRows, missed: readonly string[]) => void;
  readonly none: () => boolean;
}

export function threadsOwed(): ThreadsOwed {
  let owed: Pick<AccountInboxItemsLiveRows, "stamps" | "items"> = { stamps: [], items: [] };

  return {
    joined: (rows, standing) => {
      if (owed.items.length === 0 || answersWhole(standing)) return rows;
      const settled = new Set([...rows.items.map((item) => item.id), ...(standing?.gone ?? [])]);
      const still = (row: { readonly id: string }) => !settled.has(row.id);

      return {
        ...rows,
        stamps: [...owed.stamps.filter(still), ...rows.stamps],
        items: [...owed.items.filter(still), ...rows.items],
      };
    },
    left: (rows, missed) => {
      const ids = new Set(missed);
      const short = (row: { readonly id: string }) => ids.has(row.id);

      owed = { stamps: rows.stamps.filter(short), items: rows.items.filter(short) };
    },
    none: () => owed.items.length === 0,
  };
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
        missed: [],
      }));
    }

    return Effect.succeed({ items: inboxOfLiveRows(rows), missed: [] });
  }

  const laid = inboxOfLiveRowsLaid(rows, held);
  const counts = new Map(rows.stamps.map((stamp) => [stamp.id, stamp.messages]));

  const short = laid.filter((item) => inboxThreadShort(item, counts.get(item.id) ?? 0));

  if (short.length === 0) return Effect.succeed({ items: laid, missed: [] });

  return Effect.map(
    Effect.forEach(
      short,
      (item) => Effect.map(read(item.id), (answer) => [item.id, answer] as const),
      { concurrency: SHORT_READS },
    ),
    (answers) => {
      const pages = new Map(answers.map(([id, answer]) => [id, threadPageOf(answer)]));

      const items = laid.map((item) => {
        const page = pages.get(item.id);
        const thread = page?.item.thread;

        return thread === undefined ? item : { ...item, thread };
      });

      return { items, missed: answers.flatMap(([id, answer]) => (unanswered(answer) ? [id] : [])) };
    },
  );
}
