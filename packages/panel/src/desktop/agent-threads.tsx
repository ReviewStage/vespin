import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { BackButton, FILL_ELEMENT, Fill, TOOLBAR_INSET, Toolbar } from "@repo/ui";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useAppCommand } from "../app-commands.js";
import { InboxFeedLoading } from "../tasks/inbox-feed-cards.js";
import { useTaskAgents } from "../tasks/use-agents.js";
import type { TaskInboxControl } from "../tasks/use-task-inbox.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { inboxFeedLoaded, MANAGER_INBOX_FEED } from "./pages-on-demand.js";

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
  onFeedKeys,
  onBack,
}: {
  agentId: string;
  holder: InboxAnyHolder;
  workspaceId: string;
  tasks: TasksControl;
  inbox: TaskInboxControl;
  chosen: string | undefined;
  shown: boolean;
  active: boolean;
  onFeedKeys: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const agents = useTaskAgents(tasks.agents);
  useAppCommand(APP_COMMAND.EXIT_AGENT_THREADS, active ? onBack : undefined);

  const head = (
    <Toolbar
      title={TAB_WORDS.INBOX}
      titleReplayUnmasked
      end={TOOLBAR_INSET.COLUMN}
      lead={
        <ReplayUnmask>
          <BackButton
            label={TRANSCRIPT.LABEL}
            place={TRANSCRIPT.PLACE}
            command={APP_COMMAND.EXIT_AGENT_THREADS}
            onBack={onBack}
          />
        </ReplayUnmask>
      }
    />
  );

  return (
    <Fill as={FILL_ELEMENT.SECTION} className="agent-threads" aria-label={TAB_WORDS.INBOX}>
      <LazyBoundary
        fallback={<InboxFeedLoading head={head} />}
        loaded={inboxFeedLoaded}
        landedFailure={LANDED_FAILURE.PASSED_UP}
      >
        <MANAGER_INBOX_FEED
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
      </LazyBoundary>
    </Fill>
  );
}
