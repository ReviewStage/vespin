import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { member, user } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  automationSync,
  descriptionRevisionSync,
  inboxItemSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { and, eq, not, or, type SQL, sql } from "drizzle-orm";
import { formerOf, MEMBER_COLUMNS } from "../../accounts/workspace-members.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

function movedAccounts(moved: SyncMoved): readonly string[] {
  return [...moved.keys(userSync, user.id), ...moved.topics(memberSync, TOPIC.ACCOUNT)];
}

function withheldUnreached(reached: SQL, keys: readonly string[]) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`moved.id` })
      .from(
        sql`jsonb_array_elements_text(${JSON.stringify([...new Set(keys)])}::jsonb) as moved(id)`,
      )
      .where(not(reached)),
  );
}

function peopleStatements(
  workspaceId: string,
  reached: SQL,
  narrowed?: { readonly members: SQL | undefined; readonly former: SQL },
) {
  return {
    members: liveRowsStatement(
      WORKSPACE_MEMBERS_READ.parts.members,
      {
        ordered: false,
        columns: MEMBER_COLUMNS,
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(member)
          .innerJoin(user, eq(user.id, member.userId))
          .where(and(eq(member.organizationId, workspaceId), reached, narrowed?.members)),
    ),
    former: liveRowsStatement(
      WORKSPACE_MEMBERS_READ.parts.former,
      { ordered: false, columns: { userId: user.id, name: user.name, image: user.image } },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(user)
          .where(and(formerOf(workspaceId), reached, narrowed?.former)),
    ),
  };
}

export const workspaceMembersRead = bindLiveRead(WORKSPACE_MEMBERS_READ, {
  scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
  reads: [
    memberSync,
    userSync,
    taskSync,
    agentSync,
    automationSync,
    descriptionRevisionSync,
    inboxItemSync,
  ],
  look: QUIET_LOOK,
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_PEOPLE, workspaceId]],
  statements: ({ workspaceId }, reached) => peopleStatements(workspaceId, reached),
  delta: {
    anyTopic: [],
    unlogged: [descriptionRevisionSync],
    own: {
      members: memberSync,
      former: [
        { table: memberSync, topic: TOPIC.ACCOUNT },
        { table: userSync, column: user.id },
      ],
    },
    withheld: (_params, moved, reached) => ({
      members: withheldUnreached(reached, moved.keys(memberSync, member.id)),
      former: withheldUnreached(reached, movedAccounts(moved)),
    }),
    statements: ({ workspaceId }, moved, reached) => {
      const accounts = movedAccounts(moved);

      return peopleStatements(workspaceId, reached, {
        members: or(
          liveKeysIn(member.id, moved.keys(memberSync, member.id)),
          liveKeysIn(user.id, accounts),
        ),
        former: liveKeysIn(user.id, accounts),
      });
    },
  },
});
