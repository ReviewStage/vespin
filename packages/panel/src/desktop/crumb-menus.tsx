import { AGENT_BOUNDS, type AgentSummary } from "@repo/features/agent-wire";
import { TASK_BOUNDS, type TaskSummary } from "@repo/features/task-wire";
import { RENAME_FAILED_NOTE } from "@repo/features/tasks-model";
import { TRANSCRIPT_COPY } from "@repo/features/transcript-copy";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import { ANNOUNCE, type CrumbMenu, InlineEdit, moreLabel, useMenu } from "@repo/ui";
import { confirmAsked } from "@repo/ui/confirm-state";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { useMutation } from "@tanstack/react-query";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { renameWrite } from "../rename-write.js";
import { useShortcutTarget } from "../shortcut-target.js";
import { agentName } from "../tasks/agent-model.js";
import { TASK_RENAME_TERMS, useTaskRename } from "../tasks/task-rename.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useUnreadTasks } from "../tasks/use-task-looks.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { ActionMenu } from "./action-menu.js";
import { agentMenuGroups, useAgentActions } from "./agent-actions.js";
import { openedTaskOf, TASK_MENU_LABEL, taskRowTab, useTaskMenuItems } from "./task-actions.js";

export const NO_CRUMB_KEYS: readonly KeyedCommand[] = [];

export const THREAD_TASK_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.DELETE,
  APP_COMMAND.VERSION_HISTORY,
];

export const THREAD_AGENT_COPY_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.COPY_FULL_TRANSCRIPT,
];

const AGENT_THING = "Agent";

export interface CrumbHeld {
  readonly menu: CrumbMenu;
  readonly editing: React.ReactNode;
}

export function TaskCrumbMenu({
  tasks,
  task,
  keys,
  children,
}: {
  tasks: TasksControl;
  task: TaskSummary;
  keys: readonly KeyedCommand[];
  children: (held: CrumbHeld) => React.ReactNode;
}): React.JSX.Element {
  const menu = useMenu(tasks.shown);
  const renaming = useMutation(useTaskRename(tasks.typedNamesNow));
  const rename = useInlineRename(task.id, renameWrite(renaming, TASK_RENAME_TERMS));
  useAnnounceShown(ANNOUNCE.ALERT, rename.refused ? RENAME_FAILED_NOTE : "");
  const unread = useUnreadTasks({ staged: false })(task);

  const items = useTaskMenuItems(taskRowTab(tasks), task.id, {
    rename: rename.begin,
    drawn: true,
    unread,
    opened: openedTaskOf(tasks),
  });

  const { deletion } = items;
  useShortcutTarget(keys.length === 0 ? undefined : items.keysOn, keys);
  useAppCommand(
    APP_COMMAND.DELETE,
    keys.includes(APP_COMMAND.DELETE) && !confirmAsked(deletion.stage) && !deletion.busy
      ? deletion.ask
      : undefined,
    FOCUSED_OFFER,
  );
  useAppCommand(
    APP_COMMAND.VERSION_HISTORY,
    keys.includes(APP_COMMAND.VERSION_HISTORY) ? () => tasks.onOpenHistory(task.id) : undefined,
    FOCUSED_OFFER,
  );

  const editing = rename.editing ? (
    <InlineEdit
      value={rename.asked ?? task.name}
      label="Task name"
      maxLength={TASK_BOUNDS.MAX_NAME_CHARS}
      editing
      onEnd={(edit) => rename.end(edit.value)}
    />
  ) : undefined;

  return (
    <>
      {children({ menu: { contextMenu: menu.contextMenu(), keyMenu: menu.keyMenu }, editing })}
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={TASK_MENU_LABEL}
          menu={menu.drawn}
          subject={items.subject}
          footer={items.footer}
          groups={items.groups()}
          onClose={menu.close}
        />
      )}
      {items.dialog}
    </>
  );
}

export function AgentCrumbMenu({
  tasks,
  agents,
  agent,
  keys,
  children,
}: {
  tasks: TasksControl;
  agents: AgentsControl;
  agent: AgentSummary;
  keys: readonly KeyedCommand[];
  children: (held: CrumbHeld) => React.ReactNode;
}): React.JSX.Element {
  const { shown } = tasks;
  const label = agentName(agent, agents.models);
  const menu = useMenu(shown);

  const actions = useAgentActions(agent, agents, {
    label,
    shown,
    terminals: { onOpenTerminal: undefined },
  });

  const { onCopy } = actions.doors;
  const copies = onCopy === undefined ? NO_CRUMB_KEYS : keys;
  useShortcutTarget(keys.length === 0 ? undefined : actions.subject, keys);
  useAppCommand(
    APP_COMMAND.COPY_CONTENT,
    copies.includes(APP_COMMAND.COPY_CONTENT) && onCopy !== undefined
      ? () => onCopy(TRANSCRIPT_COPY.CONCISE)
      : undefined,
    FOCUSED_OFFER,
  );
  useAppCommand(
    APP_COMMAND.COPY_FULL_TRANSCRIPT,
    copies.includes(APP_COMMAND.COPY_FULL_TRANSCRIPT) && onCopy !== undefined
      ? () => onCopy(TRANSCRIPT_COPY.FULL)
      : undefined,
    FOCUSED_OFFER,
  );
  const groups = agentMenuGroups({ ...actions.doors, subject: actions.subject });
  const { rename } = actions;

  const editing =
    rename?.editing === true ? (
      <InlineEdit
        value={rename.asked ?? label}
        label="Agent name"
        maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
        editing
        onEnd={(edit) => rename.end(edit.value)}
      />
    ) : undefined;

  return (
    <>
      {children({ menu: { contextMenu: menu.contextMenu(), keyMenu: menu.keyMenu }, editing })}
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(AGENT_THING)}
          menu={menu.drawn}
          groups={groups}
          onClose={menu.close}
        />
      )}
      {actions.dialog}
    </>
  );
}
