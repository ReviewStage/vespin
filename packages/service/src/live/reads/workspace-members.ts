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
import { WORKSPACE_MEMBERS_READ, workspacePeopleOf } from "@repo/features/workspace-live";
import { and, eq, not, or, type SQL, sql } from "drizzle-orm";
import { MEMBER_COLUMNS } from "../../accounts/workspace-members.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { liveRowsStatement, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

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

export const workspaceMembersServed = serveRows(
  WORKSPACE_MEMBERS_READ,
  (db, { input: { workspaceId }, moved }: ServeArgs<{ readonly workspaceId: string }>) => {
    const accounts = moved === undefined ? [] : movedAccounts(moved);
    const movedPeople = moved === undefined ? undefined : liveKeysIn(user.id, accounts);

    const movedMembers =
      moved === undefined
        ? undefined
        : or(liveKeysIn(member.id, moved.keys(memberSync, member.id)), movedPeople);

    return (ordered) => ({
      members: liveRowsStatement(
        WORKSPACE_MEMBERS_READ.parts.members,
        { ordered, columns: MEMBER_COLUMNS },
        (selection) =>
          db
            .selectMembers(selection, and(eq(member.organizationId, workspaceId), movedMembers))
            .innerJoin(user, eq(user.id, member.userId)),
      ),
      former: liveRowsStatement(
        WORKSPACE_MEMBERS_READ.parts.former,
        { ordered, columns: { userId: user.id, name: user.name, image: user.image } },
        (selection) => db.selectFormerMembers(selection, workspaceId, movedPeople),
      ),
    });
  },
  {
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
    },
    input: ({ workspaceId }) => ({ workspaceId }),
    answer: workspacePeopleOf,
  },
);

export const workspaceMembersRead = workspaceMembersServed.live;
