import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { workspaceScope } from "@repo/database/core/scope";
import { memberDb } from "@repo/database/core/scoped-db";
import { agentReadableBy } from "@repo/database/models/workspace-store";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { readState } from "@repo/database/schemas/read-state";
import { TOPIC } from "@repo/database/sync/notification";
import {
  attachmentSync,
  inboxItemSync,
  inboxMessageSync,
  readStateSync,
} from "@repo/database/sync/tables";
import { INBOX_ITEMS_READ } from "@repo/features/inbox-live";
import { ORDER } from "@repo/features/live-read";
import {
  ACCOUNT_INBOX_ITEMS,
  INBOX_RECENT,
  INBOX_THREADS,
  LIVE_POLL,
} from "@repo/features/live-wire";
import { Viewer } from "@repo/wire";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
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
import { inboxMarkTopics, readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { answerMeasured, MEASURED_READ } from "../answer-span.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { INBOX_THREAD_TABLES } from "./scope-inbox.js";

const ITEMS_A_PAGE = 100;

const ITEM_MOVES = [
  inboxItemSync,
  {
    table: readStateSync,
    column: readState.targetId,
    where: { column: readState.targetKind, is: READ_STATE_TARGET.INBOX_ITEM },
  },
];

interface ItemsReaderParams {
  readonly userId: string;
  readonly settledSince: string;
}

export function itemsReaderOf(params: ItemsReaderParams, reached: SQL): AccountItemsReader {
  return {
    userId: params.userId,
    reached,
    settledSince: instantParam(params.settledSince),
    unreadCarried: UNREAD_CARRIED.WAITING_ON_READER,
  };
}

const SETTLED_FROM_WORD = /^\d{1,15}$/;

function settledFromAsked(settledFrom: string): boolean {
  return settledFrom === "" || SETTLED_FROM_WORD.test(settledFrom);
}

export function settledFromAdmitted(settledFrom: string) {
  return settledFromAsked(settledFrom) ? Effect.void : Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
}

const THREADS_PAGED = "1";

function threadsPagedFor(query: Readonly<Record<string, string | undefined>>) {
  return query[INBOX_THREADS.QUERY] === INBOX_THREADS.PAGED;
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
          sql`${agentReadableBy(userId)} is not true`,
        ),
      ),
  );
}

export const inboxItemsRead = bindLiveRead(INBOX_ITEMS_READ, {
  scope: { of: LIVE_SCOPE.ITEMS, foldsReach: true },
  reads: INBOX_THREAD_TABLES,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId], ...inboxMarkTopics(userId)],
  statements: (params, reached) =>
    accountItemsLiveStatements(itemsReaderOf(params, reached), instantParam(params.since)),
  serve: (params, query) =>
    Effect.gen(function* () {
      const settledFrom = params[INBOX_RECENT.SETTLED_FROM];

      const continued =
        (query[LIVE_POLL.SYNC] ?? "") !== "" || (query[LIVE_POLL.PAGE] ?? "") !== "";

      if (continued && settledFrom === "") {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const settledSince =
        settledFrom === ""
          ? String(
              yield* hostedStoreOrUnavailable(accountSettledFrom(yield* memberDb(params.userId))),
            )
          : settledFrom;

      return {
        settledSince,
        threadsPaged: threadsPagedFor(query) ? THREADS_PAGED : "",
      };
    }),
  admit: (params, query) => {
    const since = query[ACCOUNT_INBOX_ITEMS.SINCE];

    return since === undefined || /^\d{1,15}$/.test(since)
      ? settledFromAdmitted(params[INBOX_RECENT.SETTLED_FROM])
      : Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  },
  beside: ({ params }) =>
    Effect.succeed({ settledSince: instantParam(params.settledSince).getTime() }),
  ...answerMeasured(MEASURED_READ.INBOX_ITEMS),
  delta: {
    anyTopic: [inboxMessageSync, attachmentSync],
    reach: ({ userId }) =>
      Effect.map(readerAndWorkspaceTopics(userId), (topics) => [
        ...topics,
        ...inboxMarkTopics(userId),
      ]),
    own: { stamps: ITEM_MOVES, items: ITEM_MOVES },
    withheld: ({ userId }, moved) => {
      const items = withheldItems(userId, moved);

      return { stamps: items, items };
    },
    lost: (params, moved, reached) => {
      const paged = params.threadsPaged === THREADS_PAGED;

      const lost = paged
        ? accountItemsThreadLost(itemsReaderOf(params, reached), moved)
        : undefined;

      return lost === undefined ? undefined : liveStatementOf(lost);
    },
    statements: (params, moved, reached) =>
      accountItemsDeltaStatements(
        itemsReaderOf(params, reached),
        moved,
        params.threadsPaged === THREADS_PAGED,
      ),
    page: {
      size: ITEMS_A_PAGE,
      order: [
        [inboxItem.updatedAt, ORDER.DESC],
        [inboxItem.id, ORDER.DESC],
      ],
      parents: (params, reached) => ({
        table: inboxItem,
        where: accountItemsCarried(itemsReaderOf(params, reached)),
        firstPageWithin: workspaceScope(
          Viewer.cases.Member.make({ userId: params.userId }),
          inboxItem.organizationId,
        ),
      }),
      statements: (params, { keys }, reached) =>
        accountItemsPageStatements(
          itemsReaderOf(params, reached),
          instantParam(params.since),
          keys,
        ),
    },
  },
});
