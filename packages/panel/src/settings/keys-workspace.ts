import { createContext, useContext } from "react";

const KeysWorkspaceContext = createContext<string | undefined>(undefined);

export const KeysWorkspaceProvider = KeysWorkspaceContext.Provider;

export function useKeysWorkspace(): string {
  const workspaceId = useContext(KeysWorkspaceContext);

  if (workspaceId === undefined) {
    throw new Error("A key write is drawn outside the workspace its keys were read in.");
  }

  return workspaceId;
}
