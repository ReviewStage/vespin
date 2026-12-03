/**
 * inbox-items.ts -- every inbox item the account reaches bound (`INBOX_ITEMS_READ`): its statements, the tables they read, the topics that wake it, the instant it carries settled items since, and what a reader past a sync id is answered.
 *
 * Its statements are the inbox store's own (`accountItemsLiveStatements`,
 * `accountItemsDeltaStatements`), beside the held reads they mirror and
 * the SQL those share.
 */

import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { chiefOfStaffOfAnother } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { TOPIC } from "@repo/database/sync/notification";
import { attachmentSync, inboxItemSync, inboxMessageSync } from "@repo/database/sync/tables";
import { presentedClient } from "@repo/features/client-identity";
import { INBOX_ITEMS_READ } from "@repo/features/inbox-live";
import { ORDER } from "@repo/features/live-read";
import { ACCOUNT_INBOX_ITEMS, INBOX_THREADS } from "@repo/features/live-wire";
import { and, eq } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { HOSTED_REFUSAL } from "../../http/http-effect.js";
import {
  type AccountItemsReader,
  accountItemsCarried,
  accountItemsDeltaStatements,
  accountItemsLiveStatements,
  accountItemsPageStatements,
  accountItemsThreadLost,
} from "../../inbox/inbox-store.js";
import { instantParam } from "../../sync/live-param.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { answerSpanAnnotated } from "../answer-span.js";
import { bindLiveRead } from "../live-read-binding.js";
import { ITEM_GATES, SCOPE_INBOX_READS } from "./scope-inbox.js";

/**
 * Every inbox item the account reaches, where each stands and those
 * changed since the reader's instant whole, woken on the account's topic,
 * which an item written in any of its workspaces names for every member
 * (`inboxItemSync`), as do its own read marks and what admits it to a
 * workspace or a repository. Note that a message withdrawn names only its
 * item's task and agent, and a task or an agent written itself no account,
 * as for the account's inbox: either shows at the hold's end. The settled
 * items it carries are those changed since `settledSince`, which it binds
 * from the clock, since a live statement reads none, and those the reader
 * set a reminder on and has not read since. A `since` of no shape, epoch
 * milliseconds as text, is refused; none reads every item.
 *
 * A reader past a sync id is answered the items that moved alone, each
 * whole, taking the moved rows its workspaces' topics reach, since a task,
 * an agent, or a member names those rather than the account; a message or
 * a file names only its item's task and agent, so its rows are taken
 * whatever they name. An item that leaves by the clock, past thirty days
 * settled, logs nothing, and the reader drops it itself. An item of another
 * member's Chief of Staff is never answered gone, since the reader never
 * held it (`withheldItems`).
 *
 * A reader that lays each thread over the one it holds (`INBOX_THREADS`),
 * from the hosted API version that reads it, is answered each moved item's
 * messages that moved alone, and the read whole where a message that
 * moved, on a task or of an agent of an item it carries, stands no longer
 * (`lost`), since a gone row names no item to let it go from; any other is
 * answered each thread whole, as before.
 *
 * A whole answer to a build that reads pages comes `ITEMS_A_PAGE` items at
 * a time, the latest changed first, each with its stamp and, where it
 * changed since the reader's `since`, its row, thread, and files.
 */
/**
 * How many items a page of a whole answer carries: some 7 rows each, its
 * stamp, its row, some 4 messages, and a file, so a page stays near 200
 * rows, which a phone decodes in some 25 ms (`../live-pages.ts`).
 */
const ITEMS_A_PAGE = 25;

/** Whose items the read carries, as its params bind them (`AccountItemsReader`). */
function itemsReaderOf(params: {
  readonly userId: string;
  readonly settledSince: string;
}): AccountItemsReader {
  return { userId: params.userId, settledSince: instantParam(params.settledSince) };
}

/** The served param a reader's threads are paged under: set where it asks for them so (`INBOX_THREADS`) from a build that reads them; empty otherwise. */
const THREADS_PAGED = "1";

/** Whether the reader asked for its threads paged, from a build that names a hosted API version that reads them so. */
function threadsPagedFor(query: Readonly<Record<string, string | undefined>>, request: Request) {
  const client = presentedClient(request.headers);

  return (
    query[INBOX_THREADS.QUERY] === INBOX_THREADS.PAGED &&
    client !== undefined &&
    client.apiVersion >= INBOX_THREADS.API_VERSION
  );
}

/**
 * The items what moved names that another member's Chief of Staff posted:
 * rows the reader never held, so none is answered gone to it. Note that it
 * never held one because an item's agent is fixed at its insert, and an
 * agent's part and the member it serves are too, which the database holds
 * (`agent_role_fixed`); the readers of the threads of the two Managers the
 * conversion made Chiefs of Staff in place before that are answered whole
 * once (`WithheldHealedAt`).
 */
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
  reads: SCOPE_INBOX_READS,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (params) =>
    accountItemsLiveStatements(itemsReaderOf(params), instantParam(params.since)),
  serve: (_params, query, request) =>
    Effect.map(Clock.currentTimeMillis, (now) => ({
      settledSince: String(now - ACCOUNT_INBOX_ITEMS.SETTLED_WINDOW_MILLIS),
      threadsPaged: threadsPagedFor(query, request) ? THREADS_PAGED : "",
    })),
  // Note that the query is read rather than the param, which binds a `since` left out as empty, and one named empty is refused.
  admit: (_params, query) => {
    const since = query[ACCOUNT_INBOX_ITEMS.SINCE];

    return since === undefined || /^\d{1,15}$/.test(since)
      ? Effect.void
      : Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  },
  // Note that the answer's size is said on its span, so the account's whole first read, the one a sign-in waits on, stands apart from a poll that waited.
  answered: answerSpanAnnotated,
  delta: {
    whole: ITEM_GATES,
    anyTopic: [inboxMessageSync, attachmentSync],
    reach: ({ userId }) => readerAndWorkspaceTopics(userId),
    own: { stamps: inboxItemSync, items: inboxItemSync },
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
