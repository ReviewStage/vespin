import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { workspaceReachableBy } from "@repo/database/models/workspace-store";
import { composerDraft } from "@repo/database/schemas/composer-draft";
import { TOPIC } from "@repo/database/sync/notification";
import { composerDraftSync, memberSync } from "@repo/database/sync/tables";
import {
  COMPOSER_DRAFTS_READ,
  type ComposerDraftLiveRow,
} from "@repo/features/composer-draft-live";
import { and, eq, type SQL } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement } from "../live-read-binding.js";

function draftsStatement(userId: string, narrowed?: SQL) {
  return liveRowsStatement(
    COMPOSER_DRAFTS_READ.parts.drafts,
    {
      columns: {
        id: composerDraft.id,
        workspaceId: composerDraft.organizationId,
        placeKey: composerDraft.placeKey,
        place: columnAs<ComposerDraftLiveRow["place"]>(composerDraft.place),
        text: composerDraft.text,
        choices: columnAs<ComposerDraftLiveRow["choices"]>(composerDraft.choices),
        values: columnAs<ComposerDraftLiveRow["values"]>(composerDraft.values),
        steps: columnAs<ComposerDraftLiveRow["steps"]>(composerDraft.steps),
        press: columnAs<ComposerDraftLiveRow["press"]>(composerDraft.press),
        revision: composerDraft.revision,
        files: columnAs<ComposerDraftLiveRow["files"]>(composerDraft.files),
      },
      instants: {
        updatedAt: composerDraft.updatedAt,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(composerDraft)
        .where(
          and(
            eq(composerDraft.userId, userId),
            workspaceReachableBy(userId, composerDraft.organizationId),
            narrowed,
          ),
        ),
  );
}

export const composerDraftsRead = bindLiveRead(COMPOSER_DRAFTS_READ, {
  reads: [composerDraftSync, memberSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId }) => ({ drafts: draftsStatement(userId) }),
  delta: {
    whole: [memberSync],
    anyTopic: [],
    own: { drafts: composerDraftSync },
    statements: ({ userId }, moved) => ({
      drafts: draftsStatement(
        userId,
        liveKeysIn(composerDraft.id, moved.keys(composerDraftSync, composerDraft.id)),
      ),
    }),
  },
});
