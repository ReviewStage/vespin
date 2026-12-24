import { createContext, useContext } from "react";

export const CardChoiceContext = createContext<(() => void) | undefined>(undefined);

export function useCardChoice(): (() => void) | undefined {
  return useContext(CardChoiceContext);
}
