import { memberWorkspaceIds } from "@repo/database/models/workspace-store";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { Effect } from "effect";

function readerWorkspaceTopics(userId: string) {
  return Effect.map(memberWorkspaceIds(userId), (workspaceIds) =>
    workspaceIds.map((workspaceId): SyncTopic => [TOPIC.WORKSPACE, workspaceId]),
  );
}

export function workspaceAutomationTopics(userId: string, workspaceId: string) {
  return Effect.map(memberWorkspaceIds(userId), (workspaceIds): readonly SyncTopic[] =>
    workspaceIds.includes(workspaceId)
      ? [[TOPIC.WORKSPACE_AUTOMATIONS, workspaceId]]
      : [[TOPIC.ACCOUNT, userId]],
  );
}

export function inboxMarkTopics(userId: string): readonly SyncTopic[] {
  return [
    [TOPIC.ACCOUNT_INBOX, userId],
    [TOPIC.ACCOUNT_THREAD_READ, userId],
  ];
}

export function taskListTopics(userId: string) {
  return Effect.map(readerAndWorkspaceTopics(userId), (topics): readonly SyncTopic[] => [
    ...topics,
    [TOPIC.ACCOUNT_TASK_READ, userId],
  ]);
}

export function readerAndWorkspaceTopics(userId: string) {
  return Effect.map(readerWorkspaceTopics(userId), (workspaces): readonly SyncTopic[] => [
    [TOPIC.ACCOUNT, userId],
    ...workspaces,
  ]);
}
