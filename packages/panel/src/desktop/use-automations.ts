import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationCallFailure,
  type AutomationChangeParams,
  type AutomationCreateParams,
  type AutomationDeletedView,
  type AutomationView,
} from "@repo/features/automation-view";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { AUTOMATION_DELETE_REFUSAL_WORDS } from "@repo/features/automation-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useConfirmDialog } from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useMutation } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { sendAct, type Unreached, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { automationsQuery, automationsRetryMutation, useHeld } from "../live-reads.js";
import { useRoutedMemory } from "../places/routed-exits.js";
import { useRefusalToast } from "../settings/instant-writes.js";

type AutomationsRead =
  | { readonly automations: readonly AutomationSummary[] }
  | { readonly failure: AutomationCallFailure }
  | undefined;

export type AutomationWriteAnswer =
  | AutomationView
  | Unreached<typeof AUTOMATION_CALL_FAILURE.UNANSWERED>;

const unreached = unreachedAs(AUTOMATION_CALL_FAILURE.UNANSWERED);

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

const AUTOMATION_DELETE_MUTATION = mutationOptions({
  mutationKey: [ACT_KIND.AUTOMATIONS_DELETE],
  mutationFn: (
    automationId: string,
  ): Promise<AutomationDeletedView | Unreached<typeof AUTOMATION_CALL_FAILURE.UNANSWERED>> =>
    sendAct(ACT_KIND.AUTOMATIONS_DELETE, { automationId }).catch(unreached),
});

export function useAutomationDeletion(
  automationId: string | undefined,
  onDeleted: (automationId: string) => void,
) {
  const removing = useMutation(AUTOMATION_DELETE_MUTATION);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AUTOMATION_DELETE);
  const seenDeleted = useRoutedMemory().deletedAutomations;

  const unseen = (automationId: string) =>
    seenDeleted.setState((held) => {
      const left = new Map(held);
      left.delete(automationId);

      return left;
    });

  const answered = (answer: NonNullable<typeof removing.data>): ActionResult =>
    "failure" in answer
      ? {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: AUTOMATION_DELETE_REFUSAL_WORDS[answer.failure],
        }
      : ACCEPTED;

  const confirmAct = useConfirmAct(
    removing,
    {
      send: () => {
        if (automationId === undefined) return Promise.resolve();

        onDeleted(automationId);

        return removing.mutateAsync(automationId).then((answer) => {
          if ("failure" in answer) unseen(automationId);

          return answer;
        });
      },
      answered,
    },
    {
      answered: (sent) => (sent === undefined ? ACCEPTED : answered(sent)),
      said: refusalToast,
    },
  );

  return useConfirmDialog(
    { subject: automationId !== undefined, surfaceOpen: true },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.AUTOMATION_DELETE, { automationId }),
  );
}

export const WEBHOOK_SECRET_MUTATION = mutationOptions({
  mutationKey: [ACT_KIND.AUTOMATIONS_NEW_WEBHOOK_SECRET],
  mutationFn: (automationId: string): Promise<AutomationWriteAnswer> =>
    sendAct(ACT_KIND.AUTOMATIONS_NEW_WEBHOOK_SECRET, { automationId }).catch(unreached),
});

export function useAutomationChange(): (
  params: AutomationChangeParams,
) => Promise<AutomationWriteAnswer> {
  const { mutateAsync: sendChange } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_CHANGE));

  return useCallback(
    (params: AutomationChangeParams): Promise<AutomationWriteAnswer> =>
      sendChange(params).catch(unreached),
    [sendChange],
  );
}

export function useAutomations(workspaceId: string | undefined) {
  const { mutateAsync: sendCreate } = useMutation(actMutation(ACT_KIND.AUTOMATIONS_CREATE));
  const change = useAutomationChange();
  const held = useHeld(automationsQuery(workspaceId));
  const { mutateAsync: retry } = useMutation(automationsRetryMutation());
  const rows = heldValue(held);
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;

  const read = useMemo<AutomationsRead>(() => {
    if (workspaceId === undefined) return undefined;

    if (rows !== undefined) return { automations: rows };

    return failed ? UNANSWERED : undefined;
  }, [workspaceId, rows, failed]);

  const reload = useCallback(
    (): Promise<void> =>
      workspaceId === undefined
        ? Promise.resolve()
        : retry({ kind: AUTOMATION_FOLLOW.WORKSPACE, id: workspaceId }).then(
            () => undefined,
            () => undefined,
          ),
    [retry, workspaceId],
  );

  const create = useCallback(
    (params: AutomationCreateParams): Promise<AutomationWriteAnswer> =>
      sendCreate(params).catch(unreached),
    [sendCreate],
  );

  const toggle = useCallback(
    (automationId: string, enabled: boolean) => change({ automationId, change: { enabled } }),
    [change],
  );

  return { read, reload, create, change, toggle };
}
