import { createContext, useContext } from "react";
import type { EditAgents } from "./edit-ref.js";

export interface MediaCommentsContextValue {
  readonly taskId: string;
  readonly doors: {
    readonly agents: EditAgents | undefined;
    readonly me: string | undefined;
  };
}

const MediaCommentsContext = createContext<MediaCommentsContextValue | undefined>(undefined);

export const MediaCommentsProvider = MediaCommentsContext.Provider;

export function useMediaCommentsContext(): MediaCommentsContextValue | undefined {
  return useContext(MediaCommentsContext);
}
