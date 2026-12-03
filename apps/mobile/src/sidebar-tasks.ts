// sidebar-tasks.ts -- the tasks an iPad's own sidebar lists under its places, handed down from the tabs' layout so every tab's sidebar draws the one list.

import { createContext, type ReactNode, useContext } from "react";

/** The tasks' part of an iPad's sidebar, read once for every tab. */
export type SidebarTasks = {
  /** The tree's sections, as the Tasks list draws them: Pinned, Following, the member's sections, and the repository groups, each row a task's own. */
  readonly sections: ReactNode;
};

/** The tasks' part of an iPad's sidebar; none but on an iPad, where the tabs' layout holds it. */
export const SidebarTasksContext = createContext<SidebarTasks | undefined>(undefined);

/** The tasks an iPad's sidebar lists, or none where no sidebar stands. */
export function useSidebarTasks(): SidebarTasks | undefined {
  return useContext(SidebarTasksContext);
}
