import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import { BackButton, FILL_ELEMENT, Fill, TOOLBAR_INSET, Toolbar } from "@repo/ui";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useAppCommand } from "../app-commands.js";
import { type FeedTasks, ManagerInboxFeed } from "../tasks/inbox-feed.js";
import { useTaskAgents } from "../tasks/use-agents.js";
import type { TaskInboxControl } from "../tasks/use-task-inbox.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";

const TRANSCRIPT = { LABEL: "Transcript", PLACE: "transcript" } as const;

export function AgentInboxFeed({
  agentId,
  holder,
  workspaceId,
  tasks,
  inbox,
  chosen,
  shown,
  active,
  phone,
  onFeedKeys,
  onBack,
}: {
  agentId: string;
  holder: InboxAnyHolder;
  workspaceId: string;
  tasks: FeedTasks & Pick<TasksControl, "agents">;
  inbox: TaskInboxControl;
  chosen: string | undefined;
  shown: boolean;
  active: boolean;
  phone: boolean;
  onFeedKeys: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const agents = useTaskAgents(tasks.agents);
  useAppCommand(APP_COMMAND.EXIT_AGENT_THREADS, active ? onBack : undefined);

  const head = phone ? undefined : (
    <Toolbar
      title={TAB_WORDS.INBOX}
      end={TOOLBAR_INSET.COLUMN}
      lead={
        <BackButton
          label={TRANSCRIPT.LABEL}
          place={TRANSCRIPT.PLACE}
          keys={commandKeys(APP_COMMAND.EXIT_AGENT_THREADS)}
          onBack={onBack}
        />
      }
    />
  );

  return (
    <Fill as={FILL_ELEMENT.SECTION} className="agent-threads" aria-label={TAB_WORDS.INBOX}>
      <ManagerInboxFeed
        tasks={tasks}
        agents={agents}
        inbox={inbox}
        holder={holder}
        managerId={agentId}
        workspaceId={workspaceId}
        shown={shown}
        focus={chosen}
        keysAside={!active}
        onFeedKeys={onFeedKeys}
        head={head}
      />
    </Fill>
  );
}
