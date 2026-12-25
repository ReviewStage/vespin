import { liveKeysIn } from "@repo/database/core/live-statement";
import { composerDraft } from "@repo/database/schemas/composer-draft";
import { TOPIC } from "@repo/database/sync/notification";
import { composerDraftSync, memberSync } from "@repo/database/sync/tables";
import {
  COMPOSER_DRAFTS_READ,
  type ComposerDraftLiveRow,
} from "@repo/features/composer-draft-live";
import type { ComposerDraftRow } from "@repo/features/composer-draft-wire";
import { and, eq } from "drizzle-orm";
import { columnAs, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

interface DraftsAsked {
  readonly workspaceId?: string | undefined;
}

function draftRowOf({
  workspaceId,
  files,
  updatedAt,
  ...row
}: ComposerDraftLiveRow): ComposerDraftRow {
  return {
    ...row,
    workspaceId,
    ...(files === null || files === undefined ? undefined : { files }),
    updatedAt,
  };
}

const composerDraftsServed = serveRows(
  COMPOSER_DRAFTS_READ,
  (db, { input: { workspaceId }, moved }: ServeArgs<DraftsAsked>) =>
    () => ({
      drafts: liveRowsStatement(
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
          db.selectComposerDrafts(
            selection,
            and(
              workspaceId === undefined ? undefined : eq(composerDraft.organizationId, workspaceId),
              moved === undefined
                ? undefined
                : liveKeysIn(composerDraft.id, moved.keys(composerDraftSync, composerDraft.id)),
            ),
          ),
      ),
    }),
  {
    scope: { of: LIVE_SCOPE.SELF },
    reads: [composerDraftSync],
    topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
    delta: { whole: [memberSync], anyTopic: [], own: { drafts: composerDraftSync } },
    input: () => ({}),
    answer: ({ drafts }) => drafts.map(draftRowOf),
  },
);

export const composerDraftsRead = composerDraftsServed.live;

export const listComposerDrafts = (userId: string, workspaceId?: string) =>
  composerDraftsServed.read({ userId, input: { workspaceId } });
