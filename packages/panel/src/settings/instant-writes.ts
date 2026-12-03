/**
 * instant-writes.ts -- Settings' writes the host draws at once: what their press answers, and a refusal said in a toast once the card or question that asked has gone.
 *
 * Invite, a provider key's save, removal, reorder and rename, the GitHub
 * token's save and removal, a sound's add, an MCP client's revoke, an
 * always-allowed command's write, a memory's save, and a skill's save are
 * drawn by the host the moment they are asked (`@repo/host`'s
 * `settings-writes.ts`), so the card or question that asked goes at once
 * rather than standing busy until the service answers. One the service
 * refuses is taken back by the host, and said here in a toast, in the app's
 * own words for the write: never what was typed, so a key pasted never
 * reaches one.
 */

import type { FailureAbout, FailureSurface } from "@repo/features/shown-failure";
import { STATUS_TONE } from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useCallback } from "react";
import { useToast } from "../toast.js";

/** Accepted, as a write drawn at once answers its press. */
export const DRAWN_AT_ONCE: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** A refusal in `reason`'s words, as a toast says it. */
export function rejectedWith(reason: string): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

/** Says a write's refusal in a toast, reported on `surface` and about what `about` names; an accepted one says nothing. */
export function useRefusalToast(
  surface: FailureSurface,
  about?: FailureAbout,
): (result: ActionResult) => void {
  const toast = useToast();

  return useCallback(
    (result) => {
      if (result.status === ACTION_RESULT_STATUS.ACCEPTED) return;
      toast({
        words: result.reason,
        tone: STATUS_TONE.DANGER,
        failure: { surface, cause: result, about },
      });
    },
    [toast, surface, about],
  );
}
