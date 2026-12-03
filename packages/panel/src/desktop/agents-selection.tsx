import { teammateStarter } from "@repo/features/agent-starter";
import type { AgentSummary } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { agentStillWriting } from "@repo/features/task-agents-model";
import { archiveStopWords } from "@repo/features/tasks-model";
import { countWords, IRREVERSIBLE_WORDS, TERM } from "@repo/features/words";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  nextRowOrHead,
  type SelectionAct,
  STATUS_TONE,
  useConfirmDialog,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { commandHead, PANEL_COMMAND } from "../command-items.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { useInstantAgentWrites, useRefusalToast } from "../settings/instant-writes.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useToast } from "../toast.js";
import { type ChosenRows, useChosen, useChosenOf } from "./tasks-selection.js";
import { useRefusalHeard } from "./use-refusal-heard.js";

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

function firstRefusal(answers: readonly ActionResult[]): ActionResult {
  return answers.find((answer) => answer.status !== ACTION_RESULT_STATUS.ACCEPTED) ?? ACCEPTED;
}

function archiveChosenQuestion(several: boolean): DialogQuestion {
  return {
    ...archiveStopWords(several),
    running: "Stopping and archiving",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
  };
}

function deleteChosenQuestion(count: number, archived: boolean): DialogQuestion {
  const one = count === 1;
  const named = countWords(count, TERM.AGENT);
  const lost = `${one ? "The agent and its transcript" : `The ${named} and their transcripts`} will be deleted. ${IRREVERSIBLE_WORDS}`;

  return {
    title: `Permanently delete ${named}?`,
    body: archived
      ? lost
      : `${lost} To keep ${one ? "it" : "them"} out of the way instead, archive ${one ? "it" : "them"}.`,
    verb: `Permanently delete ${one ? TERM.AGENT.one : TERM.AGENT.many}`,
    running: "Deleting",
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
  };
}

interface Doomed {
  readonly agentIds: readonly string[];
  readonly archived: boolean;
}

const NONE_DOOMED: Doomed = { agentIds: [], archived: true };

export interface AgentsSelection {
  readonly regionId: string;
  readonly selected: ReadonlySet<string>;
  readonly onChange: (selected: ReadonlySet<string>) => void;
  readonly chosenOf: (agentId: string) => ChosenRows | undefined;
  readonly dialog: React.JSX.Element;
}

export function useAgentsSelection(
  agents: AgentsControl,
  listed: readonly Pick<AgentSummary, "id" | "status" | "archivedAt" | "startedBy">[],
  shown: boolean,
): AgentsSelection {
  const toast = useToast();

  const { regionId, selected, setChosen, onClear } = useChosen(
    new Set(listed.map((agent) => agent.id)),
  );

  const chosen = listed.filter((agent) => selected.has(agent.id));

  const { mutateAsync: archiveAtOnce } = useMutation(agents.archiveAgents);

  const pressArchive = (agentIds: readonly string[], archived: boolean) =>
    void archiveAtOnce({ agentIds, archived }).then((answers) => {
      const refusal = firstRefusal(answers);

      if (refusal.status === ACTION_RESULT_STATUS.ACCEPTED) return;
      toast({
        words: refusal.reason,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.AGENT_ARCHIVE, cause: refusal },
      });
    });

  const [stopping, setStopping] = useState<readonly string[]>([]);

  const archiveHeard = useRefusalHeard(stopping.length > 0 && shown, {
    surface: FAILURE_SURFACE.AGENT_ARCHIVE,
  });

  const asking = useMutation(agents.archiveAgents);
  // Note that under Instant surfaces each question goes as it is pressed, the agents already drawn archived or gone, and a refusal, the agents back, is said in a toast.
  const stopAtOnce = useInstantAgentWrites(stopping.map((id) => ({ id })));
  const archiveRefusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_ARCHIVE);

  const archiveAct = useConfirmAct(
    asking,
    {
      send: async () => {
        // Note that a write drawn at once lets the selection go as it is pressed, so one the reader makes meanwhile stands.
        if (stopAtOnce) onClear();

        const answers = await asking.mutateAsync({
          agentIds: stopping,
          archived: true,
          asked: true,
        });

        if (stopAtOnce) return firstRefusal(answers);

        const refused = stopping.filter(
          (_, at) => answers[at]?.status !== ACTION_RESULT_STATUS.ACCEPTED,
        );

        if (refused.length === 0) {
          onClear();

          return ACCEPTED;
        }

        setStopping(refused);

        return archiveHeard(firstRefusal(answers));
      },
      answered: firstRefusal,
    },
    { on: stopAtOnce, answered: (sent) => sent ?? ACCEPTED, said: archiveRefusalToast },
  );

  const archiveConfirm = useConfirmDialog(
    { subject: stopping.length > 0, surfaceOpen: shown },
    archiveAct,
    confirmFailure(FAILURE_SURFACE.AGENT_ARCHIVE),
  );

  const askArchive = (agentIds: readonly string[]) => {
    setStopping(agentIds);
    archiveConfirm.ask();
  };

  const [reading, setReading] = useState(false);

  const archive = () => {
    if (reading) return;
    const agentIds = chosen.map((agent) => agent.id);

    const teammates = chosen.filter(
      (agent) => teammateStarter(agent.startedBy, agents.me) !== undefined,
    );

    if (chosen.some((agent) => agentStillWriting(agent.status))) {
      askArchive(agentIds);

      return;
    }

    if (teammates.length === 0) {
      pressArchive(agentIds, true);
      onClear();

      return;
    }

    setReading(true);
    void Promise.all(teammates.map((agent) => agents.readAgent(agent.id))).then((now) => {
      setReading(false);

      if (now.some((read) => read === undefined || agentStillWriting(read.status))) {
        askArchive(agentIds);

        return;
      }

      pressArchive(agentIds, true);
      onClear();
    });
  };

  const [doomed, setDoomed] = useState<Doomed>(NONE_DOOMED);

  const deleteHeard = useRefusalHeard(doomed.agentIds.length > 0 && shown, {
    surface: FAILURE_SURFACE.AGENT_DELETE,
  });

  const { mutateAsync: deleteOne } = useMutation(agents.deleteAgent);

  const deleting = useMutation({
    mutationFn: (agentIds: readonly string[]) =>
      Promise.all(agentIds.map((agentId) => deleteOne(agentId))),
  });

  const deleteAtOnce = useInstantAgentWrites(doomed.agentIds.map((id) => ({ id })));
  const deleteRefusalToast = useRefusalToast(FAILURE_SURFACE.AGENT_DELETE);

  const deleteAct = useConfirmAct(
    deleting,
    {
      send: async () => {
        if (deleteAtOnce) onClear();
        const answers = await deleting.mutateAsync(doomed.agentIds);

        if (deleteAtOnce) return firstRefusal(answers);

        const refused = doomed.agentIds.filter(
          (_, at) => answers[at]?.status !== ACTION_RESULT_STATUS.ACCEPTED,
        );

        if (refused.length === 0) {
          onClear();

          return ACCEPTED;
        }

        setDoomed({ ...doomed, agentIds: refused });
        setChosen(
          (held) =>
            new Set([...[...held].filter((id) => !doomed.agentIds.includes(id)), ...refused]),
        );

        return deleteHeard(firstRefusal(answers));
      },
      answered: firstRefusal,
    },
    { on: deleteAtOnce, answered: (sent) => sent ?? ACCEPTED, said: deleteRefusalToast },
  );

  const deleteConfirm = useConfirmDialog(
    { subject: doomed.agentIds.length > 0, surfaceOpen: shown },
    deleteAct,
    confirmFailure(FAILURE_SURFACE.AGENT_DELETE),
  );

  const archivedAll = chosen.length > 0 && chosen.every((agent) => agent.archivedAt !== undefined);

  const acts: SelectionAct[] = [
    archivedAll
      ? {
          ...commandHead(PANEL_COMMAND.UNARCHIVE_AGENT),
          onAct: () => {
            pressArchive(
              chosen.map((agent) => agent.id),
              false,
            );
            onClear();
          },
        }
      : { ...commandHead(PANEL_COMMAND.ARCHIVE_AGENT), onAct: archive },
    {
      ...commandHead(PANEL_COMMAND.DELETE_AGENT),
      danger: true,
      onAct: () => {
        setDoomed({ agentIds: chosen.map((agent) => agent.id), archived: archivedAll });
        deleteConfirm.ask();
      },
    },
  ];

  const chosenOf = useChosenOf(selected, TERM.AGENT, acts);

  return {
    regionId,
    selected,
    onChange: setChosen,
    chosenOf,
    dialog: (
      <>
        <ConfirmDialog
          open
          confirm={archiveConfirm}
          question={archiveChosenQuestion(stopping.length > 1)}
          restoreTo={nextRowOrHead}
        />
        <ConfirmDialog
          open
          confirm={deleteConfirm}
          question={deleteChosenQuestion(doomed.agentIds.length, doomed.archived)}
          restoreTo={nextRowOrHead}
        />
      </>
    ),
  };
}
