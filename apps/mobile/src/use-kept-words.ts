import { usePreventRemove } from "expo-router";
import { useState } from "react";
import { useLeavePage } from "./leave-page.js";

export const DISCARD_WORDS = {
  QUESTION: "Discard draft?",
  DISCARD: "Discard draft",
} as const;

export const DISCARD_CHANGES_WORDS = {
  QUESTION: "Discard changes?",
  DISCARD: "Discard changes",
} as const;

export interface KeptWords {
  readonly drafted: boolean;
  readonly asking: boolean;
  readonly discard: () => void;
  readonly stay: () => void;
  readonly release: () => void;
}

export function useKeptWords(drafted: boolean): KeptWords {
  const leavePage = useLeavePage();
  const [letGo, setLetGo] = useState(false);
  const [leave, setLeave] = useState<(() => void) | undefined>(undefined);
  const disable = usePreventRemove(drafted && !letGo, ({ repeat }) => setLeave(() => repeat));

  return {
    drafted,
    asking: leave !== undefined,
    discard: () => {
      setLetGo(true);
      setLeave(undefined);

      if (leave !== undefined) leavePage(leave);
    },
    stay: () => setLeave(undefined),
    release: () => {
      setLetGo(true);
      disable();
    },
  };
}
