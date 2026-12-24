import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { inboxFixtureDrafts } from "@repo/host/fixture-inbox";
import { stagedThreadDraft } from "@repo/host/fixture-stage";
import { EMPTY_DRAFT, keepFirstDrafts } from "../composer-drafts.js";

export function keepFixtureDrafts(state: AppStateSnapshot): void {
  const accountId =
    state.account.status === ACCOUNT_STATUS.SIGNED_IN ? state.account.id : undefined;

  if (accountId === undefined) return;

  const threadDraft = stagedThreadDraft(state);
  const rows = [...inboxFixtureDrafts(state), ...(threadDraft === undefined ? [] : [threadDraft])];

  const drafts = rows
    .toSorted((one, other) => one.updatedAt - other.updatedAt)
    .map(({ place, text, attachments }) => ({ ...EMPTY_DRAFT, place, text, attachments }));

  keepFirstDrafts(accountId, drafts);
}
