// sidebar-tasks.ts -- the tasks an iPad's own sidebar lists under its places, handed down from the tabs' layout so every tab's sidebar draws the one list.

import type { RowList } from "@repo/ui-native";
import { type ComponentProps, createContext, type ReactNode, useContext } from "react";

/** The tasks' part of an iPad's sidebar, read once for every tab. */
export type SidebarTasks = {
  /** The tree's sections, as the Tasks list draws them: Pinned, Following, the member's sections, and the repository groups, each row a task's own. */
  readonly sections: ReactNode;
  /** The tree's tasks in its order, for the sidebar to hold its place and say how many landed at its top, as the Tasks list does (`RowList`'s `newAbove`). */
  readonly newAbove: ComponentProps<typeof RowList>["newAbove"];
};

/** The tasks' part of an iPad's sidebar; none but on an iPad, where the tabs' layout holds it. */
export const SidebarTasksContext = createContext<SidebarTasks | undefined>(undefined);

/** The tasks an iPad's sidebar lists, or none where no sidebar stands. */
export function useSidebarTasks(): SidebarTasks | undefined {
  return useContext(SidebarTasksContext);
}
