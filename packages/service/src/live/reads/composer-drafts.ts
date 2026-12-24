import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope, workspaceScope } from "@repo/database/core/scope";
import { composerDraft } from "@repo/database/schemas/composer-draft";
import { TOPIC } from "@repo/database/sync/notification";
import { composerDraftSync, memberSync } from "@repo/database/sync/tables";
import {
  COMPOSER_DRAFTS_READ,
  type ComposerDraftLiveRow,
} from "@repo/features/composer-draft-live";
import type { Viewer } from "@repo/wire";
import { and, type SQL } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

function draftsStatement(viewer: Viewer, narrowed?: SQL) {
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
            selfScope(viewer, composerDraft.userId),
            workspaceScope(viewer, composerDraft.organizationId),
            narrowed,
          ),
        ),
  );
}

export const composerDraftsRead = bindLiveRead(COMPOSER_DRAFTS_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [composerDraftSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (_params, viewer) => ({ drafts: draftsStatement(viewer) }),
  delta: {
    whole: [memberSync],
    anyTopic: [],
    own: { drafts: composerDraftSync },
    statements: (_params, moved, viewer) => ({
      drafts: draftsStatement(
        viewer,
        liveKeysIn(composerDraft.id, moved.keys(composerDraftSync, composerDraft.id)),
      ),
    }),
  },
});
