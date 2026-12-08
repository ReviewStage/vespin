import { queryBuilder } from "@repo/database/core/query";
import { failedRunToldTo } from "@repo/database/models/automation-store";
import { automation, automationRun } from "@repo/database/schemas/automation";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  automationRunSync,
  automationSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  inboxItemReadSync,
  inboxItemSync,
  laterItemSync,
  memberSync,
  taskSync,
} from "@repo/database/sync/tables";
import { ACCOUNT_INBOX_OUTSIDE } from "@repo/features/account-inbox-wire";
import { AUTOMATION_RUN_STATUS } from "@repo/features/automation-wire";
import { ACCOUNT_INBOX_READ } from "@repo/features/inbox-live";
import { LIVE_POLL } from "@repo/features/live-wire";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { accountInboxLiveStatements, accountInboxTaskIds } from "../../inbox/inbox-store.js";
import { instantParam } from "../../sync/live-param.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";
import { inboxOutsideStatements, TASK_LIST_TABLES } from "./tasks.js";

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
          .where(
            and(failedRunToldTo(userId), eq(automationRun.status, AUTOMATION_RUN_STATUS.FAILED)),
          )
          .orderBy(
            asc(automationRun.automationId),
            desc(automationRun.settledAt),
            desc(automationRun.id),
          ),
      ),
  );
}

export const accountInboxRead = bindLiveRead(ACCOUNT_INBOX_READ, {
  reads: [
    ...new Set([
      inboxItemSync,
      inboxItemReadSync,
      laterItemSync,
      taskSync,
      agentSync,
      automationSync,
      automationRunSync,
      memberSync,
      githubPersonalTokenSync,
      githubRepositoryReadSync,
      ...TASK_LIST_TABLES,
    ]),
  ],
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
  statements: ({ userId, liveSince, outsideCarried }) => ({
    ...accountInboxLiveStatements(userId),
    failedRuns: failedRunsStatement(userId),
    ...inboxOutsideStatements(
      userId,
      accountInboxTaskIds(userId),
      instantParam(liveSince),
      outsideCarried === ACCOUNT_INBOX_OUTSIDE.CARRY,
    ),
  }),
});
