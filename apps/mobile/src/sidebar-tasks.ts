import { createContext, type ReactNode, useContext } from "react";

export type SidebarTasks = {
  readonly sections: ReactNode;
};

export const SidebarTasksContext = createContext<SidebarTasks | undefined>(undefined);

export function useSidebarTasks(): SidebarTasks | undefined {
  return useContext(SidebarTasksContext);
}
