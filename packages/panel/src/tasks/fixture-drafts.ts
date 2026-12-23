import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { agentAttachmentsSchema } from "@repo/features/agent-wire";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { inboxActAnswer } from "@repo/host/fixture-inbox";
import { Option, Schema } from "effect";
import { EMPTY_DRAFT, keepFirstDrafts } from "../composer-drafts.js";

const decodeFiles = Schema.decodeUnknownOption(agentAttachmentsSchema);

export function keepFixtureDrafts(state: AppStateSnapshot): void {
  const accountId =
    state.account.status === ACCOUNT_STATUS.SIGNED_IN ? state.account.id : undefined;

  if (accountId === undefined) return;
  const rows = state[LIVE_READ.COMPOSER_DRAFTS][accountId]?.rows ?? [];

  const drafts = rows
    .toSorted((one, other) => one.updatedAt - other.updatedAt)
    .flatMap(({ place, workspaceId, text, files }) => {
      if (place.kind !== COMPOSER_DRAFT_PLACE.AGENT && place.kind !== COMPOSER_DRAFT_PLACE.INBOX) {
        return [];
      }

      const attachments = (files ?? []).flatMap(({ id }) => {
        const read = inboxActAnswer(state.run.profile, ACT_KIND.COMPOSER_DRAFT_FILE, {
          workspaceId,
          fileId: id,
        });

        return Option.getOrElse(decodeFiles([read?.answer]), () => []);
      });

      return [{ ...EMPTY_DRAFT, place, text, attachments }];
    });

  keepFirstDrafts(accountId, drafts);
}
