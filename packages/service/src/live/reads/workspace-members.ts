/**
 * workspace-members.ts -- a workspace's people's live read bound: its two statements, the tables they read, the topic that wakes it, and who it admits.
 *
 * The same rows and columns as `listMembers` and `listFormerMembers`, read
 * for the reader, and none at all once the reader is no longer a member, so
 * a subscription stays bound to the rule its endpoint checked
 * (`WORKSPACE_MEMBERS_READ`). A workspace the reader is no member of is
 * answered as not found.
 *
 * It is woken on the workspace's people's topic, by a membership and a
 * member's account alone, never by the workspace's work: every task, agent,
 * turn, and sandbox write names the workspace's own topic, and woke every
 * open people read of it to read its former members again, the service's
 * most read statement, for a list that only membership moves. Note that a
 * former member's work deleted, the one write of its work that moves who
 * counts as a former member, and a former member renaming themselves, who
 * is in no membership the account's write looks up, show at the hold's end.
 *
 * A reader past a sync id is answered what moved alone (`LIVE_MODE.DELTA`):
 * the members whose membership or account moved, and of who left, those
 * whose membership or account moved, each narrowed from the same
 * statements. A membership that moved and no longer stands is answered gone
 * by its id, and an account a membership or an account row names that does
 * not count as left is answered gone from who left, as one who joined again
 * is, whether or not the reader held it there; a reader whose own
 * membership left is answered none gone (`withheldUnreached`). A reader
 * that names no sync id is answered whole, as a snapshot's reader is, so a
 * build that never names one reads as it did.
 * Note that the two writes the hold's end shows above show only in a whole
 * answer to a reader past a sync id, since neither names the people's topic;
 * the only write that adds someone to who left is their membership leaving,
 * which every delta carries, and a host asks the people whole again every
 * few minutes (`workspace-members-read.ts`), which bounds the rest.
 */

import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { workspaceReachableBy } from "@repo/database/models/workspace-store";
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
import { formerOf } from "../../accounts/workspace-members.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { admitWorkspaceMember } from "./workspace-member.js";

/** Whom a people read is for: the reader, and the workspace it reads. */
interface PeopleParams {
  readonly userId: string;
  readonly workspaceId: string;
}

/** The accounts what moved names: each account row that moved, and the account of each membership that did. */
function movedAccounts(moved: SyncMoved): readonly string[] {
  return [...moved.keys(userSync, user.id), ...moved.topics(memberSync, TOPIC.ACCOUNT)];
}

/**
 * Every one of `keys` where the reader no longer reaches the workspace, and
 * none where it does: what moved is never answered gone to a reader whose
 * membership left in the same window, since a membership that joined beside
 * it would name an account it may no longer be told of.
 */
function withheldUnreached({ userId, workspaceId }: PeopleParams, keys: readonly string[]) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`moved.id` })
      .from(
        sql`jsonb_array_elements_text(${JSON.stringify([...new Set(keys)])}::jsonb) as moved(id)`,
      )
      .where(not(workspaceReachableBy(userId, workspaceId))),
  );
}

/** The people's two statements, each narrowed by its condition, every row where none is named. */
function peopleStatements(
  { userId, workspaceId }: PeopleParams,
  narrowed?: { readonly members: SQL | undefined; readonly former: SQL },
) {
  const reached = workspaceReachableBy(userId, workspaceId);

  return {
    members: liveRowsStatement(
      WORKSPACE_MEMBERS_READ.parts.members,
      {
        ordered: false,
        columns: {
          id: member.id,
          userId: user.id,
          name: user.name,
          email: user.email,
          role: member.role,
          image: user.image,
        },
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
  reads: [
    memberSync,
    userSync,
    taskSync,
    agentSync,
    automationSync,
    descriptionRevisionSync,
    inboxItemSync,
  ],
  topics: ({ workspaceId }) => [[TOPIC.WORKSPACE_PEOPLE, workspaceId]],
  statements: (params) => peopleStatements(params),
  admit: admitWorkspaceMember,
  delta: {
    // Note that the reader's own membership leaving answers nothing more of it, and its next ask is refused as not found, so no write answers it whole.
    whole: [],
    anyTopic: [],
    // Note that a description's revisions only say who counts as left, and name no workspace's people, so the log need not see them.
    unlogged: [descriptionRevisionSync],
    own: {
      members: memberSync,
      former: [
        { table: memberSync, topic: TOPIC.ACCOUNT },
        { table: userSync, column: user.id },
      ],
    },
    withheld: (params, moved) => ({
      members: withheldUnreached(params, moved.keys(memberSync, member.id)),
      former: withheldUnreached(params, movedAccounts(moved)),
    }),
    statements: (params, moved) => {
      const accounts = movedAccounts(moved);

      return peopleStatements(params, {
        members: or(
          liveKeysIn(member.id, moved.keys(memberSync, member.id)),
          liveKeysIn(user.id, accounts),
        ),
        former: liveKeysIn(user.id, accounts),
      });
    },
  },
});
