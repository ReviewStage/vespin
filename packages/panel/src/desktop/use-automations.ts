import {
  AUTOMATION_CALL_FAILURE,
  type AutomationCallFailure,
  type AutomationChangeParams,
  type AutomationCreateParams,
  type AutomationView,
} from "@repo/features/automation-view";
import { AUTOMATION_TARGET, type AutomationSummary } from "@repo/features/automation-wire";
import { AUTOMATION_DELETE_REFUSAL_WORDS } from "@repo/features/automation-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useTransportLiveRead, workspaceAutomationsQuery } from "@repo/host/react";
import { useConfirmDialog } from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { mutationOptions, useMutation } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { sendAct, type Unreached, unreachedAs } from "../act.js";
import { actMutation, pressMutation } from "../act-mutations.js";
import { confirmFailure } from "../failure-report.js";
import { useRoutedMemory } from "../places/routed-exits.js";

type AutomationsRead =
  | { readonly automations: readonly AutomationSummary[] }
  | { readonly failure: AutomationCallFailure }
  | undefined;

export type AutomationWriteAnswer =
  | AutomationView
  | Unreached<typeof AUTOMATION_CALL_FAILURE.UNANSWERED>;

const unreached = unreachedAs(AUTOMATION_CALL_FAILURE.UNANSWERED);

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

export function useAutomationDeletion(
  automationId: string | undefined,
  onDeleted: (automationId: string) => void,
) {
  const { mutateAsync: remove } = useMutation(
    pressMutation(ACT_KIND.AUTOMATIONS_DELETE, {
      words: ({ failure }) => AUTOMATION_DELETE_REFUSAL_WORDS[failure],
      surface: FAILURE_SURFACE.AUTOMATION_DELETE,
    }),
  );

  const seenDeleted = useRoutedMemory().deletedAutomations;

  const unseen = (automationId: string) =>
    seenDeleted.setState((held) => {
      const left = new Map(held);
      left.delete(automationId);

      return left;
    });

  const confirmAct = neverBusyAct(() => {
    if (automationId === undefined) return;

    onDeleted(automationId);
    void remove({ automationId }).then(
      (answer) => {
        if ("failure" in answer) unseen(automationId);
      },
      () => unseen(automationId),
    );
  });

  return useConfirmDialog(
    confirmAct,
    confirmFailure(FAILURE_SURFACE.AUTOMATION_DELETE, { automationId }),
    { subject: automationId !== undefined },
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
  const { held, retry: reload } = useTransportLiveRead(workspaceAutomationsQuery(workspaceId));
  const rows = heldValue(held);
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;

  const read = useMemo<AutomationsRead>(() => {
    if (workspaceId === undefined) return undefined;

    if (rows !== undefined) return { automations: rows };

    return failed ? UNANSWERED : undefined;
  }, [workspaceId, rows, failed]);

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

export function useManagerAutomations(workspaceId: string | undefined, managerId: string) {
  const { read, reload } = useAutomations(workspaceId);

  const aimed = useMemo<AutomationsRead>(() => {
    if (read === undefined || "failure" in read) return read;

    return {
      automations: read.automations.filter(
        ({ target }) =>
          target?.kind === AUTOMATION_TARGET.SAME_AGENT && target.agentId === managerId,
      ),
    };
  }, [read, managerId]);

  return { read: aimed, reload };
}
