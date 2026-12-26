import { AGENT_KIND, type AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { deleteAgentWords, type TasksOpened } from "@repo/features/tasks-model";
import { CONFIRM_LOSS, ConfirmDialog, type DialogQuestion, nextRowOrHead } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useConfirmAtOnce } from "../confirm-act.js";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import { agentName } from "../tasks/agent-model.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import type { MenuAction } from "./action-menu.js";
import { managerMembersQuery } from "./manager-members.js";

function deleteQuestion(
  name: string,
  archived: boolean,
  opened: TasksOpened | undefined,
): DialogQuestion {
  return {
    ...deleteAgentWords(name, archived, opened),
    running: "Deleting",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    bodyReplayMasked: true,
  };
}

export interface AgentDelete {
  action: MenuAction;
  dialog: React.JSX.Element;
}

export function useAgentDelete(
  agent: Pick<
    AgentSummary,
    "id" | "taskId" | "title" | "automationName" | "model" | "archivedAt" | "kind" | "isPrivate"
  > & { readonly workspaceId?: string | undefined },
  agents: Pick<AgentsControl, "deleteAgent" | "models">,
  input: { readonly shown: boolean; readonly onDeleted?: (() => void) | undefined },
): AgentDelete {
  const { shown, onDeleted } = input;

  const deleting = useMutation(agents.deleteAgent);

  const confirm = useConfirmAtOnce(
    {
      send: () => {
        onDeleted?.();

        return deleting.mutateAsync(agent.id);
      },
    },
    { surface: FAILURE_SURFACE.AGENT_DELETE, about: { agentId: agent.id }, surfaceOpen: shown },
  );

  const client = useQueryClient();
  const workspaces = useAppStateSlice(selectWorkspaces);
  const [reading, setReading] = useState(false);
  const [taskCount, setTaskCount] = useState<number>();
  const opens = agent.kind === AGENT_KIND.MANAGER && agent.isPrivate === true;
  const workspace = workspaces?.find((each) => each.id === agent.workspaceId)?.name;

  const asked = () => {
    if (reading) return;
    setReading(true);
    void client
      .fetchQuery(managerMembersQuery(agent.id))
      .catch(() => undefined)
      .then((answer) => {
        setReading(false);
        setTaskCount(answer === undefined || "failure" in answer ? undefined : answer.taskCount);
        confirm.ask();
      });
  };

  return {
    action: {
      ...commandAction(
        PANEL_COMMAND.DELETE_AGENT,
        opens ? asked : confirm.ask,
        shortcutSubject(SHORTCUT_SUBJECT.AGENT, agent.id),
      ),
      danger: true,
    },
    dialog: (
      <ConfirmDialog
        open
        confirm={confirm}
        question={deleteQuestion(
          agentName(agent, agents.models),
          agent.archivedAt !== undefined,
          opens ? { taskCount, workspace } : undefined,
        )}
        restoreTo={nextRowOrHead}
      />
    ),
  };
}
