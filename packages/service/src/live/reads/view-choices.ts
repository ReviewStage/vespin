import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { workspaceReachableBy } from "@repo/database/models/workspace-store";
import { accountViewChoice } from "@repo/database/schemas";
import { TOPIC } from "@repo/database/sync/notification";
import { accountViewChoiceSync, memberSync } from "@repo/database/sync/tables";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import { and, eq, isNull, or, type SQL } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement } from "../live-read-binding.js";

function choicesStatement(userId: string, narrowed?: SQL) {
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
            eq(accountViewChoice.userId, userId),
            or(
              isNull(accountViewChoice.organizationId),
              workspaceReachableBy(userId, accountViewChoice.organizationId),
            ),
            narrowed,
          ),
        ),
  );
}

export const viewChoicesRead = bindLiveRead(VIEW_CHOICES_READ, {
  reads: [accountViewChoiceSync, memberSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId }) => ({ choices: choicesStatement(userId) }),
  delta: {
    whole: [memberSync],
    anyTopic: [],
    own: { choices: accountViewChoiceSync },
    statements: ({ userId }, moved) => ({
      choices: choicesStatement(
        userId,
        liveKeysIn(accountViewChoice.id, moved.keys(accountViewChoiceSync, accountViewChoice.id)),
      ),
    }),
  },
});
