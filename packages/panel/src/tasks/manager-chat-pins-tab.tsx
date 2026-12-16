import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { CHAT_PINS_TAB_WORDS } from "@repo/features/manager-chat-view";
import { SURFACE_KIND } from "@repo/features/surface-open";
import { EmptyState, PlaceholderScope } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { type ComponentProps, useRef } from "react";
import { PinnedThreadCards } from "./inbox-feed.js";
import { useMessagesOpenSpan } from "./thread-rows.js";
import { TranscriptReadFailed } from "./transcript-read-failed.js";
import type { AgentsControl } from "./use-agents.js";
import { usePinnedThreads } from "./use-pinned-threads.js";
import type { HeldTaskInboxControl } from "./use-task-inbox.js";
import type { TasksControl } from "./use-tasks-tab.js";

const PINS_SURFACES = [SURFACE_KIND.PINS] as const;

export function ManagerChatPinsTab(
  props: ComponentProps<typeof ManagerChatPinsTabBody>,
): React.JSX.Element {
  return (
    <PlaceholderScope surfaces={PINS_SURFACES}>
      <ManagerChatPinsTabBody {...props} />
    </PlaceholderScope>
  );
}

function ManagerChatPinsTabBody({
  tasks,
  agents,
  inbox,
  holder,
  managerId,
  workspaceId,
  shown,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  inbox: Pick<HeldTaskInboxControl, "board">;
  holder: InboxAnyHolder;
  managerId: string;
  workspaceId: string;
  shown: boolean;
}): React.JSX.Element | null {
  const { threads, failed, failedWith, retry, fromDevice, heldSome, heldNewest } =
    usePinnedThreads(managerId);

  const scroller = useRef<HTMLDivElement>(null);

  useMessagesOpenSpan({
    shown,
    subject: managerId,
    kind: SURFACE_KIND.PINS,
    switched: fromDevice,
    heldSome,
    heldNewest,
    rows: threads?.length ?? 0,
  });

  if (failed) {
    return (
      <TranscriptReadFailed failedWith={failedWith} agentId={managerId} onRetry={retry} centered />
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
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-page-measure flex-col px-list-inset py-list-inset">
        <PinnedThreadCards
          tasks={tasks}
          agents={agents}
          inbox={inbox}
          holder={holder}
          managerId={managerId}
          workspaceId={workspaceId}
          threads={threads}
          scroller={scroller}
          shown={shown}
        />
      </div>
    </div>
  );
}
