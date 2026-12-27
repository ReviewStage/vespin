import { queryBuilder } from "@repo/database/core/query";
import { failedRunToldTo } from "@repo/database/models/automation-store";
import { automation, automationRun } from "@repo/database/schemas/automation";
import { TOPIC } from "@repo/database/sync/notification";
import { inboxItemReadSync, laterItemSync, threadReadSync } from "@repo/database/sync/tables";
import { ACCOUNT_INBOX_OUTSIDE } from "@repo/features/account-inbox-wire";
import { ACCOUNT_INBOX_READ } from "@repo/features/inbox-live";
import { LIVE_POLL } from "@repo/features/live-wire";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import { asc, desc, eq, sql } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { accountInboxLiveStatements, accountInboxTaskIds } from "../../inbox/inbox-store.js";
import { instantParam } from "../../sync/live-param.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { inboxOutsideStatements, TASK_LIST_READS } from "./task-list-statements.js";

function failedRunsStatement(userId: string) {
  return liveRowsStatement(
    ACCOUNT_INBOX_READ.parts.failedRuns,
    {
      ordered: false,
      columns: {
        id: automationRun.id,
        automationId: automationRun.automationId,
        automationName: automation.name,
        workspaceId: automation.organizationId,
        reason: automationRun.reason,
      },
      instants: { failedAt: sql<Date>`${automationRun.settledAt}` },
    },
    (selection) =>
      ownOrder(
        queryBuilder
          .selectDistinctOn([automationRun.automationId], selection)
          .from(automationRun)
          .innerJoin(automation, eq(automation.id, automationRun.automationId))
          .where(failedRunToldTo(userId))
          .orderBy(
            asc(automationRun.automationId),
            desc(automationRun.settledAt),
            desc(automationRun.id),
          ),
      ),
  );
}

export const accountInboxRead = bindLiveRead(ACCOUNT_INBOX_READ, {
  scope: { of: LIVE_SCOPE.ITEMS },
  reads: [inboxItemReadSync, threadReadSync, laterItemSync, ...TASK_LIST_READS],
  topics: ({ userId }) => [[TOPIC.ACCOUNT_INBOX, userId]],
  serve: (_params, query) =>
    Effect.map(Clock.currentTimeMillis, (now) => ({
      liveSince: String(now - TASK_LIVE_WINDOW_MILLIS),
      outsideCarried:
        query[ACCOUNT_INBOX_OUTSIDE.QUERY] === ACCOUNT_INBOX_OUTSIDE.CARRY &&
        query[LIVE_POLL.AFTER] === undefined
          ? ACCOUNT_INBOX_OUTSIDE.CARRY
          : "",
    })),
  statements: ({ userId, liveSince, outsideCarried }, reached) => ({
    ...accountInboxLiveStatements(userId, reached),
    failedRuns: failedRunsStatement(userId),
    ...inboxOutsideStatements(
      userId,
      accountInboxTaskIds(reached),
      instantParam(liveSince),
      outsideCarried === ACCOUNT_INBOX_OUTSIDE.CARRY,
    ),
  }),
});
