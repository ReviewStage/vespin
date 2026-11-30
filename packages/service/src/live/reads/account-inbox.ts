/**
 * account-inbox.ts -- what waits on the account bound (`ACCOUNT_INBOX_READ`): its statements, the account's own automations' failed runs among them and the list's rows of the tasks it names outside the live list, the tables they read, and the topics that wake it.
 *
 * Every part but the failed runs and the tasks outside the live list is the
 * inbox store's own live statement (`accountInboxLiveStatements`), beside
 * the held reads it mirrors; the failed runs are written here, as the
 * automation store's held read of them reads them, and the tasks outside
 * the list are the task list's own statements (`inboxOutsideStatements`).
 */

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
import { TASKLESS_LIVE, tasklessLiveParam } from "../../agents/taskless-reads.js";
import { accountInboxLiveStatements, accountInboxTaskIds } from "../../inbox/inbox-store.js";
import { instantParam } from "../../sync/live-param.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";
import { inboxOutsideStatements, TASK_LIST_TABLES } from "./tasks.js";

/**
 * The account's own automations' runs that failed to start, and those of
 * automations whose creator left a workspace it owns or administers
 * (`failedRunToldTo`), each automation's newest alone, in workspaces it is
 * still a member of, every
 * one of them: a live statement reads no clock, so the reader keeps them to
 * its own last week. Note that the newest of each is taken by an order of
 * its own.
 */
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
      // Note that a failed run is settled, so it stands at its settling.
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

/**
 * What waits on the account across its workspaces, its tasks and
 * automations holding items, and its own automations' failed runs, woken
 * by an item written in any of its workspaces, which names every member
 * (`inboxItemSync`), by its own read marks, by its own automations and
 * their runs, and by what admits it to a workspace or a repository, all of
 * which name the account's inbox topic (`TOPIC.ACCOUNT_INBOX`). Note that
 * it is woken on that rather than the account's own topic, which its Macs'
 * beats, commands, and lines, its sections, pins, read marks of tasks and
 * agents, and preferences name too, none of which moves what waits on it.
 * Note too that a task or an agent written itself
 * wakes no account's inbox, because a description's save rewrites its task every
 * few seconds and every member would read again for nothing: the rare
 * change the inbox shows of either, a task's assignee or an agent's title,
 * shows at the hold's end. The items on no task, a Manager's, it carries
 * only to a build that reads one (`tasklessLiveParam`).
 * The query's `ACCOUNT_INBOX_REPOSITORYLESS`
 * changes nothing, since it asked only for items of agents with no task.
 *
 * To an ask that names `ACCOUNT_INBOX_OUTSIDE` past no digest it carries
 * the task list's rows of each task it names that the live list holds not
 * as of `liveSince`, which it binds from the clock as the list does, and
 * every agent of each (`inboxOutsideStatements`), so the reader draws them
 * without reading each alone. Every other ask answers them empty, a held
 * poll among them, since each of its looks would read them again every few
 * seconds and an Inbox's every move would carry them again; a poll is held
 * on the parts before them alone (`ACCOUNT_INBOX_READ`'s `heldOn`).
 */
export const accountInboxRead = bindLiveRead(ACCOUNT_INBOX_READ, {
  reads: [
    ...new Set([
      inboxItemSync,
      inboxItemReadSync,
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
  serve: (_params, query, request) =>
    Effect.map(Clock.currentTimeMillis, (now) => ({
      taskless: tasklessLiveParam(request),
      liveSince: String(now - TASK_LIVE_WINDOW_MILLIS),
      // Note that the param binds the query's word where the ask is carried them, and empty otherwise, as a text the query leaves out is bound.
      outsideCarried:
        query[ACCOUNT_INBOX_OUTSIDE.QUERY] === ACCOUNT_INBOX_OUTSIDE.CARRY &&
        query[LIVE_POLL.AFTER] === undefined
          ? ACCOUNT_INBOX_OUTSIDE.CARRY
          : "",
    })),
  statements: ({ userId, taskless, liveSince, outsideCarried }) => ({
    ...accountInboxLiveStatements(userId, { taskless: taskless === TASKLESS_LIVE.CARRIED }),
    failedRuns: failedRunsStatement(userId),
    ...inboxOutsideStatements(
      userId,
      accountInboxTaskIds(userId),
      instantParam(liveSince),
      outsideCarried === ACCOUNT_INBOX_OUTSIDE.CARRY,
    ),
  }),
});
