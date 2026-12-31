import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope, workspaceScope } from "@repo/database/core/scope";
import { user } from "@repo/database/schemas/auth";
import { TOPIC } from "@repo/database/sync/notification";
import { memberSync, userSync } from "@repo/database/sync/tables";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import type { Viewer } from "@repo/wire";
import { and, isNull, or, type SQL, sql } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const storedChoices = sql`(
  select null::text as workspace_id, choice.key, choice.value
  from jsonb_each(${user.preferences} #> '{viewChoices,account}') as choice
  union all
  select place.key, choice.key, choice.value
  from jsonb_each(${user.preferences} #> '{viewChoices,workspaces}') as place
  cross join lateral jsonb_each(place.value) as choice
) as stored`;

const storedWorkspaceId = sql<string | null>`stored.workspace_id`;

function choicesStatement(viewer: Viewer, narrowed?: SQL) {
  return liveRowsStatement(
    VIEW_CHOICES_READ.parts.choices,
    {
      columns: {
        id: sql<string>`stored.value ->> 'id'`,
        key: sql<string>`stored.key`,
        workspaceId: storedWorkspaceId,
        value: sql<unknown>`stored.value -> 'value'`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(user)
        .crossJoinLateral(storedChoices)
        .where(
          and(
            selfScope(viewer, user.id),
            or(isNull(storedWorkspaceId), workspaceScope(viewer, storedWorkspaceId)),
            narrowed,
          ),
        ),
  );
}

export const viewChoicesRead = bindLiveRead(VIEW_CHOICES_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [userSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (_params, viewer) => ({ choices: choicesStatement(viewer) }),
  delta: {
    whole: [memberSync, userSync],
    anyTopic: [],
    own: {},
    statements: (_params, moved, viewer) => ({
      choices: choicesStatement(viewer, liveKeysIn(user.id, moved.keys(userSync, user.id))),
    }),
  },
});
