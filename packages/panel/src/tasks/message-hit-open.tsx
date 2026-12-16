import { ENTITY_KIND, type EntityKind } from "@repo/features/entity-kind";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MESSAGE_HIT_OPENING, type MessageHitOpening } from "@repo/features/message-search-model";
import { useInboxDoor } from "../places/routed-doors.js";
import type { TasksControl } from "./use-tasks-tab.js";

export const MESSAGE_HIT_GLYPH = {
  [MESSAGE_HIT_OPENING.CHAT]: ENTITY_KIND.MESSAGE,
  [MESSAGE_HIT_OPENING.THREAD]: ENTITY_KIND.MESSAGE,
  [MESSAGE_HIT_OPENING.INBOX]: ENTITY_KIND.INBOX_ITEM,
  [MESSAGE_HIT_OPENING.TASK]: ENTITY_KIND.PLAN,
} as const satisfies Record<MessageHitOpening["kind"], EntityKind>;

export function useOpenMessageHit(
  tasks: Pick<
    TasksControl,
    "agentView" | "onRevealMessage" | "onSelect" | "placeLeave" | "workspace"
  >,
): (opening: MessageHitOpening) => void {
  const inboxDoor = useInboxDoor(tasks);

  return (opening) => {
    switch (opening.kind) {
      case MESSAGE_HIT_OPENING.CHAT:
      case MESSAGE_HIT_OPENING.THREAD:
        tasks.agentView.onOpen(opening.agentId);
        tasks.onRevealMessage(
          {
            kind: LINK_DESTINATION.MESSAGE,
            agentId: opening.agentId,
            messageId: opening.messageId,
          },
          opening.kind === MESSAGE_HIT_OPENING.THREAD,
        );

        return;
      case MESSAGE_HIT_OPENING.INBOX:
        inboxDoor.openItem(
          opening.taskId === undefined
            ? { itemId: opening.itemId, opened: true }
            : { taskId: opening.taskId, itemId: opening.itemId, opened: true },
        );

        return;
      case MESSAGE_HIT_OPENING.TASK:
        tasks.onSelect(opening.taskId);
    }
  };
}
