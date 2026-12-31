import type { MessageFileChip } from "@repo/features/message-files";
import { createContext, type ReactNode, useContext } from "react";

export interface CardMessageWords {
  readonly agentId: string;
  readonly messageId: string;
  readonly itemId?: string | undefined;
  readonly text: string;
  readonly typed: boolean;
  readonly files: readonly MessageFileChip[];
}

export interface TaskFocus {
  readonly glyph: ReactNode;
  readonly words: ReactNode;
}

interface ChipCardsPlace {
  readonly taskCard: (
    taskId: string,
    now: number,
    focus: TaskFocus | undefined,
  ) => ReactNode | undefined;
  readonly messageWords?: ((message: CardMessageWords) => ReactNode) | undefined;
}

export const ChipCardsContext = createContext<ChipCardsPlace | undefined>(undefined);

export const ChipCards = ChipCardsContext.Provider;

export function useCardMessageWords(): ChipCardsPlace["messageWords"] {
  return useContext(ChipCardsContext)?.messageWords;
}
