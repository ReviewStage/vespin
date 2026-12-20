import { deleteComposerDraft } from "@repo/database/models/composer-drafts";
import type { ComposerDraftClear } from "@repo/features/composer-draft-clear";
import { Effect } from "effect";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";

export function clearSentDraft(
  userId: string,
  organizationId: string,
  clear: ComposerDraftClear | undefined,
) {
  if (clear === undefined) return Effect.void;

  return Effect.asVoid(
    hostedStoreOrUnavailable(
      deleteComposerDraft(userId, organizationId, clear.placeKey, new Date(clear.updatedAt)),
    ),
  );
}
