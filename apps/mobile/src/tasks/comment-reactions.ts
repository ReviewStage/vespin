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

export function threadOfComment(
  threads: readonly DescriptionCommentThread[],
  entryId: string,
): DescriptionCommentThread | undefined {
  return threads.find((thread) => threadComments(thread).some((each) => each.id === entryId));
}

export function taskNamed(taskId: string | undefined): { readonly taskId?: string } {
  return taskId === undefined ? {} : { taskId };
}

export function commentReactParams(
  taskId: string | undefined,
  threadId: string,
  { messageId, kind, reacted, emoji }: ManagerChatReactionPress,
): TasksCommentActParams {
  return {
    ...taskNamed(taskId),
    threadId,
    action: { action: DESCRIPTION_COMMENT_ACTION.REACT, entry: messageId, kind, reacted },
    ...(emoji === undefined ? undefined : { emoji }),
  };
}
