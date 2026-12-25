import { SANDBOX_RESET_FAILED } from "@repo/features/agent-refusal-words";
import type { AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  nextRowOrHead,
  STATUS_TONE,
  useConfirmDialog,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import { showToast } from "../toast.js";
import type { MenuAction } from "./action-menu.js";

const RESET_QUESTION: DialogQuestion = {
  title: "Reset sandbox?",
  body: "Any running turn stops, and files not pushed to GitHub are deleted. The chat is kept, and the next message opens a new sandbox.",
  verb: "Reset sandbox",
  running: "Resetting",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

const RESET_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: SANDBOX_RESET_FAILED,
};

export interface AgentSandboxReset {
  readonly action: MenuAction;
  readonly dialog: React.JSX.Element;
}

export function useAgentSandboxReset(
  agent: Pick<AgentSummary, "id">,
  shown: boolean,
): AgentSandboxReset {
  const resetting = useMutation({
    ...actMutation(ACT_KIND.AGENTS_RESET_SANDBOX),
    onSuccess: (answer) => {
      if ("failure" in answer) return;
      showToast({ words: "Sandbox reset", tone: STATUS_TONE.COMPLETE });
    },
  });

  const confirmAct = useConfirmAct(resetting, {
    send: () => resetting.mutateAsync({ agentId: agent.id }),
    answered: (answer) => ("failure" in answer ? RESET_REFUSED : ANSWER_ACCEPTED),
    failed: () => RESET_REFUSED,
  });

  const confirm = useConfirmDialog(
    confirmAct,
    confirmFailure(FAILURE_SURFACE.AGENT_SANDBOX_RESET, { agentId: agent.id }),
    { surfaceOpen: shown },
  );

  return {
    action: commandAction(
      PANEL_COMMAND.RESET_SANDBOX,
      confirm.ask,
      shortcutSubject(SHORTCUT_SUBJECT.AGENT, agent.id),
    ),
    dialog: (
      <ConfirmDialog open confirm={confirm} question={RESET_QUESTION} restoreTo={nextRowOrHead} />
    ),
  };
}
