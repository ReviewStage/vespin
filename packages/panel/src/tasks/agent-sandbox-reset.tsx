import { SANDBOX_RESET_FAILED } from "@repo/features/agent-refusal-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SANDBOX_RESET_WORDS } from "@repo/features/task-agents-model";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  type MenuRow,
  STATUS_TONE,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { type Ref, useImperativeHandle } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { showToast } from "../toast.js";

const RESET_QUESTION: DialogQuestion = {
  title: SANDBOX_RESET_WORDS.TITLE,
  body: SANDBOX_RESET_WORDS.BODY,
  verb: SANDBOX_RESET_WORDS.VERB,
  running: SANDBOX_RESET_WORDS.RUNNING,
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

const RESET_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: SANDBOX_RESET_FAILED,
};

export const SANDBOX_RESET_ROW: MenuRow = {
  id: "reset-sandbox",
  label: SANDBOX_RESET_WORDS.VERB,
  icon: <GLYPH.GO_BACK aria-hidden="true" />,
};

export interface AgentSandboxReset {
  readonly ask: () => void;
  readonly dialog: React.JSX.Element;
}

export function useAgentSandboxReset(agentId: string): AgentSandboxReset {
  const resetting = useMutation({
    ...actMutation(ACT_KIND.AGENTS_RESET_SANDBOX),
    onSuccess: (answer) => {
      if ("failure" in answer) return;
      showToast({ words: SANDBOX_RESET_WORDS.DONE, tone: STATUS_TONE.COMPLETE });
    },
  });

  const confirmAct = useConfirmAct(resetting, {
    send: () => resetting.mutateAsync({ agentId }),
    answered: (answer) => ("failure" in answer ? RESET_REFUSED : ANSWER_ACCEPTED),
    failed: () => RESET_REFUSED,
  });

  const confirm = useConfirmDialog(
    confirmAct,
    confirmFailure(FAILURE_SURFACE.AGENT_SANDBOX_RESET, { agentId }),
  );

  return {
    ask: confirm.ask,
    dialog: <ConfirmDialog open confirm={confirm} question={RESET_QUESTION} />,
  };
}

export interface SandboxResetDoor {
  readonly ask: () => void;
}

export function AgentSandboxResetDialog({
  agentId,
  door,
}: {
  agentId: string;
  door: Ref<SandboxResetDoor>;
}): React.JSX.Element {
  const { ask, dialog } = useAgentSandboxReset(agentId);
  useImperativeHandle(door, () => ({ ask }));

  return dialog;
}
