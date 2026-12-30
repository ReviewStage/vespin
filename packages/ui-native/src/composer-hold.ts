import { createContext, useContext, useEffect, useState } from "react";

const ComposerHoldContext = createContext<((held: boolean) => void) | undefined>(undefined);

export const ComposerHoldProvider = ComposerHoldContext.Provider;

export function useComposerHold(open: boolean): void {
  const hold = useContext(ComposerHoldContext);

  useEffect(() => {
    if (!open || hold === undefined) return;
    hold(true);

    return () => hold(false);
  }, [open, hold]);
}

export function useHeldWhile<Value>(value: Value, held: boolean): Value {
  const [kept, setKept] = useState(value);

  if (held) return kept;

  if (kept !== value) setKept(value);

  return value;
}
