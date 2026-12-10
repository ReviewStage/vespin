import { LINK_DESTINATION, linkOf, taskLinkStep } from "@repo/features/link-grammar";
import type { MentionPlace } from "@repo/features/mention-link";
import type { TaskSummary } from "@repo/features/task-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { createStore, useSelector } from "@tanstack/react-store";
import { useEffect } from "react";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { linkItems, openInTabOf } from "../copy-link-item.js";
import type { MenuAction } from "../desktop/action-menu.js";
import type { ShortcutSubject } from "../shortcut-target.js";

export function taskLinkDestination(
  workspaces: readonly Workspace[],
  task: Pick<TaskSummary, "workspaceId" | "repository">,
): MentionPlace {
  const home = workspaces.find((each) => each.id === task.workspaceId);

  return { workspace: home?.slug ?? task.workspaceId, repository: task.repository };
}

function taskLink(task: Pick<TaskSummary, "id" | "number">, place: MentionPlace): string {
  return linkOf({ kind: LINK_DESTINATION.TASK, taskId: taskLinkStep(task) }, place.workspace);
}

export function openTaskInTab(
  workspaces: readonly Workspace[],
  task: Pick<TaskSummary, "id" | "number" | "workspaceId" | "repository">,
): (() => void) | undefined {
  return openInTabOf(taskLink(task, taskLinkDestination(workspaces, task)));
}

export function taskLinkItems(
  copy: (words: string, label: string) => void,
  task: Pick<TaskSummary, "id" | "number">,
  place: MentionPlace,
): MenuAction[] {
  return linkItems(copy, taskLink(task, place));
}

export interface ReadMark {
  readonly unread: boolean;
  readonly onMark: (unread: boolean) => void;
}

export function markReadItem(
  { unread, onMark }: ReadMark,
  subject: ShortcutSubject | undefined,
): MenuAction {
  return unread
    ? commandAction(PANEL_COMMAND.MARK_READ, () => onMark(false), subject)
    : commandAction(PANEL_COMMAND.MARK_UNREAD, () => onMark(true), subject);
}

export function renameTaskItem(rename: () => void): MenuAction {
  return commandAction(PANEL_COMMAND.RENAME_TASK, rename, undefined);
}

export interface OpenTaskRename {
  readonly taskId: string;
  readonly begin: () => void;
}

const openTaskRenameStore = createStore<OpenTaskRename | undefined>(undefined);

export function useOfferTaskRename(taskId: string | undefined, begin: () => void): void {
  const shown = useKeptShown();
  useEffect(() => {
    if (taskId === undefined) return;

    return whileKeptShown(shown, () => {
      const offered = { taskId, begin };
      openTaskRenameStore.setState(() => offered);

      return () => openTaskRenameStore.setState((held) => (held === offered ? undefined : held));
    });
  }, [taskId, begin, shown]);
}

export function useTaskRenameOffer(): OpenTaskRename | undefined {
  return useSelector(openTaskRenameStore);
}

export function versionHistoryItem(open: () => void, subject: ShortcutSubject): MenuAction {
  return commandAction(PANEL_COMMAND.VERSION_HISTORY, open, subject);
}
