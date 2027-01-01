import { type Href, useRouter } from "expo-router";
import { createContext, useContext } from "react";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";

export interface KeysPlace {
  readonly workspaceId: string | undefined;
  readonly open: (route: Href) => void;
}

export const KeysPlaceContext = createContext<KeysPlace | undefined>(undefined);

export function useKeysPlace(): KeysPlace {
  const router = useRouter();
  const chosen = useTasksWorkspace()?.id;

  return (
    useContext(KeysPlaceContext) ?? { workspaceId: chosen, open: (route) => router.push(route) }
  );
}
