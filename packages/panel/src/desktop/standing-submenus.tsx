import { MANAGER_WORDS } from "@repo/features/task-standing-words";
import { TASK_STATUS, TASK_STATUS_ORDER, type TaskStatus } from "@repo/features/task-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import type { MenuRow } from "@repo/ui";
import { Predicate } from "effect";
import { TaskStatusMark } from "../entities/task-marks.js";
import type { ShortcutSubject } from "../shortcut-target.js";
import { STATUS_ROWS } from "../tasks/standing-rows.js";
import type { StandingWrites } from "../tasks/use-standing-writes.js";
import type { MenuAction, MenuSubmenu } from "./action-menu.js";

export const STANDING_WORDS = {
  STATUS: "Status",
  PRIORITY: "Priority",
  ASSIGNEE: "Assignee",
  MANAGER: MANAGER_WORDS,
} as const;

export function chipSubmenu(
  label: string,
  rows: readonly MenuRow[],
  value: string | undefined,
  onPick: (id: string) => void,
  icon?: React.JSX.Element,
): MenuSubmenu {
  const items = rows.map(
    (row): MenuAction => ({
      label: row.label,
      icon: <>{row.icon}</>,
      ...(Predicate.isString(row.detail) && { detail: row.detail }),
      ...(row.card !== undefined && { card: row.card }),
      checked: row.id === value,
      onSelect: () => {
        if (row.id !== value) onPick(row.id);
      },
    }),
  );

  const standing = rows.find((row) => row.id === value);
  const mark = standing === undefined ? icon : <>{standing.icon}</>;

  return mark === undefined ? { label, items } : { label, icon: mark, items };
}

export function statusSubmenu(
  standing: Pick<StandingWrites, "onSettleTasks">,
  taskIds: readonly string[],
  current: TaskStatus | undefined,
  onActed?: () => void,
): MenuSubmenu {
  return chipSubmenu(
    STANDING_WORDS.STATUS,
    STATUS_ROWS,
    current,
    (id) => {
      const picked = TASK_STATUS_ORDER.find((status) => status === id);

      if (picked !== undefined) standing.onSettleTasks(taskIds, picked);
      onActed?.();
    },
    <TaskStatusMark status={TASK_STATUS.TODO} />,
  );
}

export function keyedStatusSubmenu(
  standing: Pick<StandingWrites, "onSettleTasks">,
  taskId: string,
  current: TaskStatus,
  subject: ShortcutSubject,
): MenuSubmenu {
  const submenu = statusSubmenu(standing, [taskId], current);

  return { ...submenu, command: APP_COMMAND.SET_STATUS, subject };
}

export function sharedStatus(
  held: readonly { readonly status?: TaskStatus | undefined }[],
): TaskStatus | undefined {
  const statuses = new Set(held.map((task) => task.status ?? TASK_STATUS.TODO));

  return statuses.size === 1 ? [...statuses][0] : undefined;
}
