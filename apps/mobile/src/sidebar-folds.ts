import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { deviceFold } from "./device-folds.js";

export const SIDEBAR_FOLD = {
  PINNED: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED, "sidebarPinnedFolded"),
  FOLLOWING: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLLOWING_FOLDED, "sidebarFollowingFolded"),
  TASKS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_TASKS_FOLDED, "sidebarTasksFolded"),
  MANAGERS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_MANAGERS_FOLDED, "sidebarManagersFolded"),
  SECTIONS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLDED_SECTIONS, "sidebarFoldedSections"),
  GROUPS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS, "sidebarFoldedGroups"),
  OPENED: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_OPENED_TASKS, "sidebarOpenedTasks"),
  OPENED_MANAGERS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_OPENED_MANAGERS, "sidebarOpenedManagers"),
} as const;
