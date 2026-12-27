import type { InboxItem } from "@repo/features/inbox-wire";
import { createContext, useContext } from "react";

export type DeckSettled = (taken: boolean, sent?: InboxItem) => void;

export type DeckSent = (answered: string | undefined) => DeckSettled | undefined;

export const DeckSentContext = createContext<DeckSent | undefined>(undefined);

export function useDeckSent(): DeckSent | undefined {
  return useContext(DeckSentContext);
}
