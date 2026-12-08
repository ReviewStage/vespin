import { createContext, useContext } from "react";

const KeptPoolContext = createContext(false);

export const KeptPoolProvider = KeptPoolContext.Provider;

export function useShownWhileKept(shown: boolean): boolean {
  return useContext(KeptPoolContext) || shown;
}
