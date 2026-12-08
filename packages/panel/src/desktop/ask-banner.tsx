import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { TaskSummary } from "@repo/features/task-wire";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentActor, agentName } from "../tasks/agent-model.js";
import { SendingAgent } from "../tasks/agent-ref.js";
import { useTaskAsk } from "../tasks/shown-ask.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { TaskBanner } from "./task-banner.js";

const ASKER_UNLISTED = "An agent";

const ASK_BANNER_WORDS = {
  ASKING: { said: " asks “", action: "Answer" },
  WROTE: { said: " wrote “", action: "Open" },
} as const;

export function useAskBanner(
  tasks: Pick<TasksControl, "agents">,
  task: TaskSummary | undefined,
): React.JSX.Element | null {
  const ask = useTaskAsk(task?.id);
  const openPlace = useOpenPlace();
  const asker = useTaskListRow(useTaskListCollections().agents, ask?.agentId);

  if (task === undefined || ask === undefined || openPlace === undefined) return null;

  const said = ask.asking ? ASK_BANNER_WORDS.ASKING : ASK_BANNER_WORDS.WROTE;

  const answer = () =>
    openPlace({ kind: LINK_DESTINATION.INBOX_ITEM, taskId: task.id, itemId: ask.itemId });

  return (
    <TaskBanner action={{ label: <ReplayUnmask>{said.action}</ReplayUnmask>, onPress: answer }}>
      <ReplayUnmask>
        {"Waiting on you: "}
        <ReplayMask>
          {asker === undefined ? (
            ASKER_UNLISTED
          ) : (
            <SendingAgent
              actor={agentActor(asker, agentName(asker, tasks.agents.models))}
              agentId={asker.id}
              nameOnly
            />
          )}
        </ReplayMask>
        {said.said}
        <ReplayMask>{ask.words}</ReplayMask>
        {"”"}
      </ReplayUnmask>
    </TaskBanner>
  );
}
