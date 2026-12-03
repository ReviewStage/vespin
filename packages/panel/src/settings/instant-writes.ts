/**
 * instant-writes.ts -- Settings' writes the host draws at once under Instant surfaces: whether they are, and a refusal said in a toast once the card or question that asked has gone.
 *
 * Under the experiment, Invite, a provider key's save, removal, reorder
 * and rename, the GitHub token's save and removal, a sound's add, an MCP
 * client's revoke, an always-allowed command's write, a memory's save, and
 * a skill's save are drawn by the host the moment they are asked
 * (`@repo/host`'s `settings-writes.ts`), so the card or question that asked
 * goes at once rather than standing busy until the service answers. One the
 * service refuses is taken back by the host, and said here in a toast, in
 * the app's own words for the write: never what was typed, so a key pasted
 * never reaches one. A write about one workspace asks that workspace's
 * experiment; the account's own writes, which name none, are drawn at once
 * where any of its workspaces has it on, as Gemini's card is shown. An
 * agent's write asks the workspace the agent works in, read off the task
 * list (`useInstantAgentWrites`).
 */

import type { FailureAbout, FailureSurface } from "@repo/features/shown-failure";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectExperimentInAnyWorkspace,
  workspaceExperimentOnIn,
} from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import { STATUS_TONE } from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useTaskListCollections } from "../task-list-collections.js";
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

/**
 * Whether writes to every agent `agentIds` names are drawn at once: on only
 * where each agent's workspace, read off the task list by the agent or else
 * by its task, has Instant surfaces on. An agent the list holds neither of
 * waits on the service, as with the experiment off.
 */
export function useInstantAgentWrites(
  agents: readonly { readonly id: string; readonly taskId?: string | null | undefined }[],
): boolean {
  const collections = useTaskListCollections();

  const workspaceIds = agents.map(
    ({ id, taskId }) =>
      collections.agents.get(id)?.workspaceId ??
      (taskId == null ? undefined : collections.tasks.get(taskId)?.workspaceId),
  );

  return useInstantWritesIn(workspaceIds);
}

/**
 * Whether writes reaching every workspace `workspaceIds` names are drawn at
 * once: on only where there is one and each has Instant surfaces on, as a
 * selection spanning several asks; a workspace not known waits on the
 * service.
 */
export function useInstantWritesIn(workspaceIds: readonly (string | undefined)[]): boolean {
  // Note that the select is made again on each draw, as what is asked of may move; reading a few workspaces is cheap.
  const select = (state: AppStateSnapshot) =>
    workspaceIds.length > 0 &&
    workspaceIds.every(
      (workspaceId) =>
        workspaceId !== undefined &&
        workspaceExperimentOnIn(state, workspaceId, EXPERIMENT.INSTANT_SURFACES),
    );

  return useQuery({ ...appStateQuery, select }).data === true;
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
