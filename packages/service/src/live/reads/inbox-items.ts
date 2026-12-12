import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { chiefOfStaffOfAnother } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxItemRead } from "@repo/database/schemas/inbox-item-read";
import { TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  inboxItemReadSync,
  inboxItemSync,
  inboxMessageSync,
  inboxRankingSync,
} from "@repo/database/sync/tables";
import { presentedClient } from "@repo/features/client-identity";
import { INBOX_ITEMS_READ, INBOX_PRIORITY_SERVED, WORDLESS_NOTES } from "@repo/features/inbox-live";
import { ORDER } from "@repo/features/live-read";
import {
  ACCOUNT_INBOX_ITEMS,
  INBOX_RECENT,
  INBOX_THREADS,
  LIVE_POLL,
} from "@repo/features/live-wire";
import { and, eq } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  type AccountItemsReader,
  accountItemsCarried,
  accountItemsDeltaStatements,
  accountItemsLiveStatements,
  accountItemsPageStatements,
  accountItemsThreadLost,
  accountSettledFrom,
  UNREAD_CARRIED,
} from "../../inbox/inbox-store.js";
import { instantParam } from "../../sync/live-param.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { answerSpanAnnotated } from "../answer-span.js";
import { bindLiveRead } from "../live-read-binding.js";
import { wordlessShownTo } from "../manager-chat-rows.js";
import { ITEM_GATES, SCOPE_INBOX_READS } from "./scope-inbox.js";

const ITEMS_A_PAGE = 100;

const ITEM_MOVES = [inboxItemSync, { table: inboxItemReadSync, column: inboxItemRead.itemId }];

export function itemsReaderOf(params: {
  readonly userId: string;
  readonly settledSince: string;
  readonly recent: string;
  readonly wordless: string;
  readonly ranked?: string;
}): AccountItemsReader {
  return {
    userId: params.userId,
    settledSince: instantParam(params.settledSince),
    unreadCarried:
      params.recent === INBOX_RECENT.SERVED
        ? UNREAD_CARRIED.WAITING_ON_READER
        : UNREAD_CARRIED.NONE,
    wordless: params.wordless === WORDLESS_NOTES.SHOWN,
    ranked: params.ranked === INBOX_PRIORITY_SERVED.RANKED,
  };
}

function rankedClient(request: Request): boolean {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= INBOX_PRIORITY_SERVED.API_VERSION;
}

const SETTLED_FROM_WORD = /^\d{1,15}$/;

function settledFromAsked(settledFrom: string): boolean {
  return settledFrom === "" || SETTLED_FROM_WORD.test(settledFrom);
}

export function recentClient(request: Request): boolean {
  const client = presentedClient(request.headers);

  return client !== undefined && client.apiVersion >= INBOX_RECENT.API_VERSION;
}

export function itemsWindowFor(request: Request, userId: string, settledFrom: string) {
  return Effect.gen(function* () {
    if (!recentClient(request)) {
      const now = yield* Clock.currentTimeMillis;

      return {
        settledSince: String(now - ACCOUNT_INBOX_ITEMS.SETTLED_WINDOW_MILLIS),
        recent: "",
      };
    }

    const settledSince =
      settledFrom === ""
        ? String(yield* hostedStoreOrUnavailable(accountSettledFrom(userId)))
        : settledFrom;

    return { settledSince, recent: INBOX_RECENT.SERVED };
  });
}

export function settledFromAdmitted(settledFrom: string) {
  return settledFromAsked(settledFrom) ? Effect.void : Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
}

const THREADS_PAGED = "1";

function threadsPagedFor(query: Readonly<Record<string, string | undefined>>, request: Request) {
  const client = presentedClient(request.headers);

  return (
    query[INBOX_THREADS.QUERY] === INBOX_THREADS.PAGED &&
    client !== undefined &&
    client.apiVersion >= INBOX_THREADS.API_VERSION
  );
}

function withheldItems(userId: string, moved: SyncMoved) {
  return liveStatementOf(
    queryBuilder
      .select({ id: inboxItem.id })
      .from(inboxItem)
      .innerJoin(agentTable, eq(agentTable.id, inboxItem.agentId))
      .where(
        and(
          liveKeysIn(inboxItem.id, moved.keys(inboxItemSync, inboxItem.id)),
          chiefOfStaffOfAnother(userId),
        ),
      ),
  );
}

export const inboxItemsRead = bindLiveRead(INBOX_ITEMS_READ, {
  reads: [...SCOPE_INBOX_READS, inboxRankingSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (params) =>
    accountItemsLiveStatements(itemsReaderOf(params), instantParam(params.since)),
  serve: (params, query, request) =>
    Effect.gen(function* () {
      const settledFrom = params[INBOX_RECENT.SETTLED_FROM];

      const continued =
        (query[LIVE_POLL.SYNC] ?? "") !== "" || (query[LIVE_POLL.PAGE] ?? "") !== "";

      if (continued && settledFrom === "" && recentClient(request)) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const window = yield* itemsWindowFor(request, params.userId, settledFrom);

      return {
        ...window,
        threadsPaged: threadsPagedFor(query, request) ? THREADS_PAGED : "",
        wordless: wordlessShownTo(request) ? WORDLESS_NOTES.SHOWN : "",
        ranked: rankedClient(request) ? INBOX_PRIORITY_SERVED.RANKED : "",
      };
    }),
  admit: (params, query) => {
    const since = query[ACCOUNT_INBOX_ITEMS.SINCE];

    return since === undefined || /^\d{1,15}$/.test(since)
      ? settledFromAdmitted(params[INBOX_RECENT.SETTLED_FROM])
      : Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  },
  beside: ({ params }) =>
    Effect.succeed(
      params.recent === INBOX_RECENT.SERVED
        ? { settledSince: instantParam(params.settledSince).getTime() }
        : {},
    ),
  answered: answerSpanAnnotated,
  delta: {
    whole: ITEM_GATES,
    anyTopic: [inboxMessageSync, attachmentSync],
    reach: ({ userId }) => readerAndWorkspaceTopics(userId),
    own: { stamps: ITEM_MOVES, items: ITEM_MOVES },
    withheld: ({ userId }, moved) => {
      const items = withheldItems(userId, moved);

      return { stamps: items, items };
    },
    lost: (params, moved) => {
      const paged = params.threadsPaged === THREADS_PAGED;
      const lost = paged ? accountItemsThreadLost(itemsReaderOf(params), moved) : undefined;

      return lost === undefined ? undefined : liveStatementOf(lost);
    },
    statements: (params, moved) =>
      accountItemsDeltaStatements(
        itemsReaderOf(params),
        moved,
        params.threadsPaged === THREADS_PAGED,
      ),
    page: {
      size: ITEMS_A_PAGE,
      order: [
        [inboxItem.updatedAt, ORDER.DESC],
        [inboxItem.id, ORDER.DESC],
      ],
      parents: (params) => ({
        table: inboxItem,
        where: accountItemsCarried(itemsReaderOf(params)),
      }),
      statements: (params, { keys }) =>
        accountItemsPageStatements(itemsReaderOf(params), instantParam(params.since), keys),
    },
  },
});
