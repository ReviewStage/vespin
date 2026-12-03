import { teammateStarter } from "@repo/features/agent-starter";
import type { AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { agentStillWriting } from "@repo/features/task-agents-model";
import { archiveStopWords } from "@repo/features/tasks-model";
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
import { useState } from "react";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { ANSWER_ACCEPTED, sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { useInstantAgentWrites, useRefusalToast } from "../settings/instant-writes.js";
import { SHORTCUT_SUBJECT, shortcutSubject } from "../shortcut-target.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useToast } from "../toast.js";
import type { MenuAction } from "./action-menu.js";
import { useRefusalHeard } from "./use-refusal-heard.js";

export const SUMMARY_GLYPH =
  "task-summary-glyph flex flex-none text-muted-foreground [&_.state-glyph]:[--state-glyph-size:var(--spacing-control-icon)] [&_svg]:size-control-icon";

const ARCHIVE_QUESTION: DialogQuestion = {
  ...archiveStopWords(false),
  running: "Stopping and archiving",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
};

function useArchivePress(agents: AgentsControl) {
  const toast = useToast();

  return (agentId: string, archived: boolean) =>
    agents.onArchive(agentId, archived).then((result: ActionResult) => {
      if (result.status === ACTION_RESULT_STATUS.ACCEPTED) return;
      toast({
        words: result.reason,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.AGENT_ARCHIVE, cause: result, about: { agentId } },
      });
    });
}

export interface AgentArchive {
  action: MenuAction;
  reading: boolean;
  dialog: React.JSX.Element;
}

export function useAgentUnarchive(agentId: string, agents: AgentsControl): MenuAction {
  const press = useArchivePress(agents);

  return commandAction(
    PANEL_COMMAND.UNARCHIVE_AGENT,
    () => press(agentId, false),
    shortcutSubject(SHORTCUT_SUBJECT.AGENT, agentId),
  );
}

export function useAgentArchive(
  agent: Pick<
    AgentSummary,
    "id" | "taskId" | "status" | "title" | "automationName" | "model" | "startedBy"
  >,
  agents: AgentsControl,
  shown: boolean,
): AgentArchive {
  const press = useArchivePress(agents);

  const heard = useRefusalHeard(shown, {
    surface: FAILURE_SURFACE.AGENT_ARCHIVE,
    about: { agentId: agent.id },
  });

  const archiving = useMutation(agents.archiveAgent);
  // Note that under Instant surfaces the question goes as Stop and archive is pressed, the agent already drawn archived, and a refusal, the agent back, is said in a toast.
  const atOnce = useInstantAgentWrites([agent]);
  const refusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_ARCHIVE, { agentId: agent.id });

  const confirmAct = useConfirmAct(
    archiving,
    {
      send: () =>
        archiving
          .mutateAsync({ agentId: agent.id, archived: true, asked: true })
          .then(atOnce ? sameAnswer : heard),
      answered: sameAnswer,
    },
    { on: atOnce, answered: (sent) => sent ?? ANSWER_ACCEPTED, said: refusalToast },
  );

  const confirm = useConfirmDialog(
    { subject: true, surfaceOpen: shown },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.AGENT_ARCHIVE, { agentId: agent.id }),
  );

  const [reading, setReading] = useState(false);
  const teammate = teammateStarter(agent.startedBy, agents.me) !== undefined;
  const archive = () => void press(agent.id, true);

  const asked = () => {
    if (reading) return;
    setReading(true);
    void agents.readAgent(agent.id).then((now) => {
      setReading(false);

      if (now === undefined || agentStillWriting(now.status)) confirm.ask();
      else return press(agent.id, true);
    });
  };

  return {
    action: commandAction(
      PANEL_COMMAND.ARCHIVE_AGENT,
      agentStillWriting(agent.status) ? confirm.ask : teammate ? asked : archive,
      shortcutSubject(SHORTCUT_SUBJECT.AGENT, agent.id),
    ),
    reading,
    dialog: (
      <ConfirmDialog open confirm={confirm} question={ARCHIVE_QUESTION} restoreTo={nextRowOrHead} />
    ),
  };
}
