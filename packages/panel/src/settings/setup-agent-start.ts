/**
 * setup-agent-start.ts -- Settings › Cloud environment's Set up, Fix, and Redo with agent: a task on the repository started at once with a cloud agent on its fixed brief, which opens on the agent.
 *
 * A press starts a task named for the repository's setup (`cloudSetupTaskName`)
 * in the workspace the page shows, with a cloud agent on the account's
 * default model and permissions handed the brief (`cloudSetupBrief`), through
 * the start New task's own composer sends (`ACT_KIND.TASKS_START`), so the
 * task's row stands at once. Once the start answers, the agent's page opens;
 * where the task started but its agent did not, the task opens and a toast
 * says so; where no task started, a toast says why. A press while one is
 * under way starts nothing more.
 */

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
import { actFailureWords, askAct } from "../act.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import { useToast } from "../toast.js";

/** What the toast says where the task started but its agent did not. */
const AGENT_NOT_STARTED = "Task started, but its agent did not";

/** One press: the repository, what is asked of it, and how its script last exited, where a failing one is to be fixed. */
export interface SetupAgentAsk {
  readonly repository: string;
  readonly ask: CloudSetupAsk;
  readonly exitCode?: number | undefined;
}

/** Starts a setup agent on a repository of the workspace, and whether one is under way. */
export interface SetupAgentStart {
  readonly start: (asked: SetupAgentAsk) => void;
  readonly starting: boolean;
}

/** Set up with agent over the workspace given. */
export function useSetupAgentStart(workspaceId: string): SetupAgentStart {
  const openPlace = useOpenPlace();
  const toast = useToast();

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
        openPlace?.({
          kind: LINK_DESTINATION.AGENT,
          taskId: answer.taskId,
          agentId: started.agent.id,
        });

        return;
      }

      openPlace?.({ kind: LINK_DESTINATION.TASK, taskId: answer.taskId });
      toast({ words: AGENT_NOT_STARTED, tone: STATUS_TONE.ATTENTION, replayUnmasked: true });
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
