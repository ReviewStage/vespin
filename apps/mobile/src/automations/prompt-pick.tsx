import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

export interface PromptLent {
  readonly prompt: string;
  readonly workspaceId: string;
}

interface PromptDoor {
  readonly listen: (
    onPrompt: ((prompt: string) => void) | undefined,
    lent: PromptLent | undefined,
  ) => void;
  readonly lent: () => PromptLent | undefined;
  readonly write: (prompt: string) => void;
}

const PromptContext = createContext<PromptDoor | undefined>(undefined);

function promptDoor(): PromptDoor {
  let listener: ((prompt: string) => void) | undefined;
  let lending: PromptLent | undefined;

  return {
    listen: (onPrompt, lent) => {
      listener = onPrompt;
      lending = lent;
    },
    lent: () => lending,
    write: (prompt) => listener?.(prompt),
  };
}

export function PromptPickProvider({ children }: { readonly children: ReactNode }) {
  const [door] = useState(promptDoor);

  return <PromptContext value={door}>{children}</PromptContext>;
}

export function usePromptPicked(onPrompt: (prompt: string) => void, lent: PromptLent): void {
  const door = useContext(PromptContext);

  useEffect(() => {
    door?.listen(onPrompt, lent);

    return () => door?.listen(undefined, undefined);
  }, [door, onPrompt, lent]);
}

export interface PromptPicking {
  readonly lent: PromptLent | undefined;
  readonly write: (prompt: string) => void;
}

export function usePromptPick(): PromptPicking {
  const door = useContext(PromptContext);
  const [lent] = useState(() => door?.lent());

  return { lent, write: (prompt) => door?.write(prompt) };
}
