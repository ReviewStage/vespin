import type { AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { deleteAgentWords } from "@repo/features/tasks-model";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  nextRowOrHead,
  useConfirmDialog,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { ANSWER_ACCEPTED, sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { useRefusalToast } from "../settings/instant-writes.js";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import { agentName } from "../tasks/agent-model.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { MenuAction } from "./action-menu.js";

function deleteQuestion(name: string, archived: boolean): DialogQuestion {
  return {
    ...deleteAgentWords(name, archived),
    running: "Deleting",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
    bodyReplayMasked: true,
  };
}

export interface AgentDelete {
  action: MenuAction;
  dialog: React.JSX.Element;
}

export function useAgentDelete(
  agent: Pick<AgentSummary, "id" | "taskId" | "title" | "automationName" | "model" | "archivedAt">,
  agents: Pick<AgentsControl, "deleteAgent" | "models">,
  input: { readonly shown: boolean; readonly onDeleted?: (() => void) | undefined },
): AgentDelete {
  const { shown, onDeleted } = input;

  const deleting = useMutation(agents.deleteAgent);
  // Note that the question goes as Delete is pressed, the agent already drawn gone, and a refusal, the agent back, is said in a toast.
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_DELETE, { agentId: agent.id });

  const confirmAct = useConfirmAct(
    deleting,
    {
      send: () => {
        onDeleted?.();

        return deleting.mutateAsync(agent.id);
      },
      answered: sameAnswer,
    },
    { answered: (sent) => sent ?? ANSWER_ACCEPTED, said: refusalToast },
  );

  const confirm = useConfirmDialog(
    { subject: true, surfaceOpen: shown },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.AGENT_DELETE, { agentId: agent.id }),
  );

  return {
    action: {
      ...commandAction(
        PANEL_COMMAND.DELETE_AGENT,
        confirm.ask,
        shortcutSubject(SHORTCUT_SUBJECT.AGENT, agent.id),
      ),
      danger: true,
    },
    dialog: (
      <ConfirmDialog
        open
        confirm={confirm}
        question={deleteQuestion(agentName(agent, agents.models), agent.archivedAt !== undefined)}
        restoreTo={nextRowOrHead}
      />
    ),
  };
}
