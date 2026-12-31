import { createContext } from "react";

export interface FrameCells {
  readonly lead: boolean;
  readonly actions: boolean;
}

export const FrameContext = createContext<FrameCells | undefined>(undefined);
export const ScopeFrameContext = createContext<FrameCells | undefined>(undefined);
