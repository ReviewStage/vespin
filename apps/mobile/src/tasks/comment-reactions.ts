import { commentReactionCounts, threadComments } from "@repo/features/description-comment-model";
import {
  DESCRIPTION_COMMENT_ACTION,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import type { TasksCommentActParams } from "@repo/features/tasks-view";
import type { ChatReactionPicking } from "@repo/ui-native";

export function commentMarks(
  thread: DescriptionCommentThread | undefined,
  entryId: string,
  readerId: string | undefined,
): ChatReactionPicking | undefined {
  const entry =
    thread === undefined ? undefined : threadComments(thread).find((each) => each.id === entryId);

  return entry === undefined
    ? undefined
    : { messageId: entry.id, reactions: commentReactionCounts(entry.reactions ?? [], readerId) };
}

export function commentReactParams(
  taskId: string,
  threadId: string,
  { messageId, kind, reacted, emoji }: ManagerChatReactionPress,
): TasksCommentActParams {
  return {
    taskId,
    threadId,
    action: { action: DESCRIPTION_COMMENT_ACTION.REACT, entry: messageId, kind, reacted },
    ...(emoji === undefined ? undefined : { emoji }),
  };
}
