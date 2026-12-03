import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  type CloudSetupAsk,
  cloudSetupBrief,
  cloudSetupTaskName,
} from "@repo/features/cloud-setup-brief";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { startFailureNote } from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { actFailureWords, askAct } from "../act.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { useToast } from "../toast.js";

const AGENT_NOT_STARTED = "Task started, but its agent did not";

const AGENT_STARTED = "Setup agent started";

const OPEN_STARTED = "Open";

interface SetupAgentAsk {
  readonly repository: string;
  readonly ask: CloudSetupAsk;
  readonly exitCode?: number | undefined;
}

export interface SetupAgentStart {
  readonly start: (asked: SetupAgentAsk) => void;
  readonly starting: boolean;
}

export function useSetupAgentStart(workspaceId: string): SetupAgentStart {
  const openPlace = useOpenPlace();
  const toast = useToast();
  const shown = useRef(true);

  useEffect(() => {
    shown.current = true;

    return () => {
      shown.current = false;
    };
  }, []);

  const starting = useMutation({
    mutationFn: ({ repository, ask, exitCode }: SetupAgentAsk) =>
      askAct(ACT_KIND.TASKS_START, {
        name: cloudSetupTaskName(repository),
        repository,
        workspaceId,
        planning: false,
        agent: {
          idempotencyKey: crypto.randomUUID(),
          prompt: cloudSetupBrief(repository, ask, exitCode),
          runsOn: { machine: AGENT_MACHINE.VERCEL },
        },
      }),
    onSuccess: (answer) => {
      if ("failure" in answer) {
        toast({
          words: startFailureNote(answer.failure),
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.TASK_START, cause: answer },
        });

        return;
      }

      const started = answer.agentStart;

      if (started !== undefined && !("failure" in started)) {
        const open = () =>
          openPlace?.({
            kind: LINK_DESTINATION.AGENT,
            taskId: answer.taskId,
            agentId: started.agent.id,
          });

        if (shown.current) open();
        else {
          toast({
            words: AGENT_STARTED,
            tone: STATUS_TONE.COMPLETE,
            replayUnmasked: true,
            action: { label: OPEN_STARTED, replayUnmasked: true, onPress: open },
          });
        }

        return;
      }

      const openTask = () => openPlace?.({ kind: LINK_DESTINATION.TASK, taskId: answer.taskId });

      if (shown.current) openTask();
      toast({
        words: AGENT_NOT_STARTED,
        tone: STATUS_TONE.ATTENTION,
        replayUnmasked: true,
        action: { label: OPEN_STARTED, replayUnmasked: true, onPress: openTask },
      });
    },
    onError: (cause) =>
      toast({
        words: actFailureWords(cause),
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.TASK_START, cause },
      }),
  });

  return {
    start: (asked) => {
      if (!starting.isPending) starting.mutate(asked);
    },
    starting: starting.isPending,
  };
}
