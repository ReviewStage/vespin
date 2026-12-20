import { signedInAccountId } from "@repo/credentials/snapshot";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { AgentAttachment } from "@repo/features/agent-wire";
import type { ComposerDraftLiveRow } from "@repo/features/composer-draft-live";
import { agentDraftPicksOf, COMPOSER_DRAFT_PUT_REFUSAL } from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE, type ComposerDraftRow } from "@repo/features/composer-draft-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import {
  applyRemoteDraft,
  applyRemotePicks,
  clearRemoteDraft,
  keptPictures,
} from "./agents/composer-drafts.js";
import { composerDraftSync, setComposerDraftRemoteHandlers } from "./composer-draft-sync.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";
import {
  applyRemoteInboxDraft,
  clearInboxDraftsOnSignOut,
  clearRemoteInboxDraft,
  inboxDraftFiles,
} from "./inbox/use-thread-answer.js";
import { heldPictureOf } from "./use-attached-pictures.js";

const NO_DRAFTS: readonly ComposerDraftLiveRow[] = [];

function localDraftFiles(place: ComposerDraftRow["place"]): readonly AgentAttachment[] {
  if (place.kind === COMPOSER_DRAFT_PLACE.AGENT) {
    return keptPictures(place.agentId, place.thread).map((picture) => picture.file);
  }

  return place.kind === COMPOSER_DRAFT_PLACE.INBOX ? inboxDraftFiles(place.itemId) : [];
}

function heldComposerDrafts(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.COMPOSER_DRAFTS][accountId];
}

export function useComposerDraftsSync(signedIn: boolean): void {
  const acts = useHostActs();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const previousAccountId = useRef<string | undefined>(accountId);
  const wasSignedIn = useRef(signedIn);

  useEffect(() => {
    setComposerDraftRemoteHandlers({
      onApplyAgent: (agentId, thread, text, files, row) => {
        if (thread !== undefined) applyRemotePicks(agentId, thread, agentDraftPicksOf(row));
        applyRemoteDraft(agentId, thread, text, files.map(heldPictureOf));
      },
      onClearAgent: clearRemoteDraft,
      onApplyInbox: applyRemoteInboxDraft,
      onClearInbox: clearRemoteInboxDraft,
      localFiles: localDraftFiles,
    });
  }, []);

  useEffect(() => {
    if (!signedIn || accountId === undefined) {
      composerDraftSync.setTransport(undefined);

      return;
    }

    composerDraftSync.setTransport({
      put: (params) =>
        acts[ACT_KIND.COMPOSER_DRAFT_PUT](params).then((answer) => {
          if (!("failure" in answer)) {
            return { files: answer.draft.files ?? [], updatedAt: answer.draft.updatedAt };
          }

          return answer.failure === AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT
            ? COMPOSER_DRAFT_PUT_REFUSAL.FILES_GONE
            : undefined;
        }),
      remove: (params) => acts[ACT_KIND.COMPOSER_DRAFT_REMOVE](params).then(() => undefined),
      file: (params) =>
        acts[ACT_KIND.COMPOSER_DRAFT_FILE](params).then((answer) =>
          "failure" in answer ? undefined : answer,
        ),
    });
  }, [signedIn, accountId, acts]);

  useEffect(() => {
    const signedOut = wasSignedIn.current && !signedIn;

    const switchedAccount =
      previousAccountId.current !== undefined &&
      accountId !== undefined &&
      previousAccountId.current !== accountId;

    if (signedOut || switchedAccount) {
      composerDraftSync.reset();
      clearInboxDraftsOnSignOut();
    }

    wasSignedIn.current = signedIn;
    previousAccountId.current = accountId;
  }, [signedIn, accountId]);

  useLiveFollow(accountId, () => acts[ACT_KIND.COMPOSER_DRAFTS_FOLLOW]());

  const held = useHeld(useCallback(heldComposerDrafts(accountId ?? ""), [accountId]));
  const rows = heldValue(held);
  const live = held.standing === HELD_STANDING.LIVE ? (rows ?? NO_DRAFTS) : undefined;

  useEffect(() => {
    if (live === undefined) return;
    composerDraftSync.reconcile(live);
  }, [live]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") composerDraftSync.flushAll();
    });

    return () => subscription.remove();
  }, []);
}
