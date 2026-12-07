import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { CHAT_PINS_TAB_WORDS } from "@repo/features/manager-chat-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EmptyState } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { managerChatPinsQuery, managerChatPinsRetryMutation, useHeld } from "../live-reads.js";
import { PinnedThreadCards } from "./inbox-feed.js";
import { TranscriptReadFailed } from "./transcript-read-failed.js";
import type { AgentsControl } from "./use-agents.js";
import type { HeldTaskInboxControl } from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";

export function ManagerChatPinsTab({
  tasks,
  agents,
  inbox,
  holder,
  managerId,
  workspaceId,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  inbox: Pick<HeldTaskInboxControl, "board">;
  holder: InboxAnyHolder;
  managerId: string;
  workspaceId: string;
}): React.JSX.Element | null {
  const read = useHeld(managerChatPinsQuery(managerId));
  const { mutate: retry } = useMutation(managerChatPinsRetryMutation());
  const threads = heldValue(read)?.threads;

  if (read.standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <TranscriptReadFailed
        failedWith={read.cause}
        agentId={managerId}
        onRetry={() => retry({ agentId: managerId })}
        centered
      />
    );
  }

  if (threads === undefined) return null;

  if (threads.length === 0) {
    return (
      <EmptyState icon={<GLYPH.PIN />} title={CHAT_PINS_TAB_WORDS.EMPTY_TITLE} replayUnmasked>
        {CHAT_PINS_TAB_WORDS.EMPTY}
      </EmptyState>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-page-measure flex-col px-list-inset py-list-inset">
        <PinnedThreadCards
          tasks={tasks}
          agents={agents}
          inbox={inbox}
          holder={holder}
          managerId={managerId}
          workspaceId={workspaceId}
          threads={threads}
        />
      </div>
    </div>
  );
}
