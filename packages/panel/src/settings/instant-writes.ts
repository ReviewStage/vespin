/**
 * instant-writes.ts -- Settings' writes the host draws at once under Instant surfaces: whether they are, and a refusal said in a toast once the card or question that asked has gone.
 *
 * Under the experiment, Invite, a provider key's save, removal, reorder
 * and rename, the GitHub token's save and removal, a sound's add and
 * removal, an MCP client's revoke, an always-allowed command's write, a
 * memory's save, and a skill's save are drawn by the host the moment they
 * are asked
 * (`@repo/host`'s `settings-writes.ts`), so the card or question that asked
 * goes at once rather than standing busy until the service answers. One the
 * service refuses is taken back by the host, and said here in a toast, in
 * the app's own words for the write: never what was typed, so a key pasted
 * never reaches one. A write about one workspace asks that workspace's
 * experiment; the account's own writes, which name none, are drawn at once
 * where any of its workspaces has it on, as Gemini's card is shown.
 */

import type { FailureSurface } from "@repo/features/shown-failure";
import { selectExperimentInAnyWorkspace } from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import { STATUS_TONE } from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useToast } from "../toast.js";
import { appStateQuery } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

const SELECT_INSTANT_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.INSTANT_SURFACES);

/** Accepted, as a write drawn at once answers its press. */
export const DRAWN_AT_ONCE: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** A refusal in `reason`'s words, as a toast says it. */
export function rejectedWith(reason: string): ActionResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

/** Whether the account's own Settings writes are drawn at once: on where any of its workspaces has Instant surfaces on. */
export function useInstantAccountWrites(): boolean {
  return useQuery({ ...appStateQuery, select: SELECT_INSTANT_ANYWHERE }).data === true;
}

/** Whether a workspace's Settings writes are drawn at once, as its Instant surfaces asks. */
export function useInstantWorkspaceWrites(workspaceId: string | undefined): boolean {
  return useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
}

/** Says a write's refusal in a toast, reported on `surface`; an accepted one says nothing. */
export function useRefusalToast(surface: FailureSurface): (result: ActionResult) => void {
  const toast = useToast();

  return useCallback(
    (result) => {
      if (result.status === ACTION_RESULT_STATUS.ACCEPTED) return;
      toast({
        words: result.reason,
        tone: STATUS_TONE.DANGER,
        failure: { surface, cause: result },
      });
    },
    [toast, surface],
  );
}
