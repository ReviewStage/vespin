import type { RowList } from "@repo/ui-native";
import { type ComponentProps, createContext, type ReactNode, useContext } from "react";

export type SidebarTasks = {
  readonly sections: ReactNode;
  readonly newAbove: ComponentProps<typeof RowList>["newAbove"];
};

export const SidebarTasksContext = createContext<SidebarTasks | undefined>(undefined);

export function useSidebarTasks(): SidebarTasks | undefined {
  return useContext(SidebarTasksContext);
}
