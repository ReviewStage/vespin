import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope, workspaceScope } from "@repo/database/core/scope";
import { accountViewChoice } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { accountViewChoiceSync, memberSync } from "@repo/database/sync/tables";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import type { Viewer } from "@repo/wire";
import { and, isNull, or, type SQL } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

function choicesStatement(viewer: Viewer, narrowed?: SQL) {
  return liveRowsStatement(
    VIEW_CHOICES_READ.parts.choices,
    {
      columns: {
        id: accountViewChoice.id,
        key: accountViewChoice.key,
        workspaceId: accountViewChoice.organizationId,
        value: columnAs<unknown>(accountViewChoice.value),
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(accountViewChoice)
        .where(
          and(
            selfScope(viewer, accountViewChoice.userId),
            or(
              isNull(accountViewChoice.organizationId),
              workspaceScope(viewer, accountViewChoice.organizationId),
            ),
            narrowed,
          ),
        ),
  );
}

export const viewChoicesRead = bindLiveRead(VIEW_CHOICES_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [accountViewChoiceSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (_params, viewer) => ({ choices: choicesStatement(viewer) }),
  delta: {
    whole: [memberSync],
    anyTopic: [],
    own: { choices: accountViewChoiceSync },
    statements: (_params, moved, viewer) => ({
      choices: choicesStatement(
        viewer,
        liveKeysIn(accountViewChoice.id, moved.keys(accountViewChoiceSync, accountViewChoice.id)),
      ),
    }),
  },
});
