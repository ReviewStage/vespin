import { useCallback, useEffect, useRef, useState } from "react";
import { appPlatform } from "../app-platform.js";

type GrantPress = () => Promise<void> | void;

interface GrantFlow {
  readonly open: boolean;
  readonly sent: (press: GrantPress, missing: boolean) => GrantPress;
  readonly close: () => void;
}

export function useGrantFlow(): GrantFlow {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    window.addEventListener("focus", close);

    return () => window.removeEventListener("focus", close);
  }, [close]);

  const sent = useCallback(
    (press: GrantPress, missing: boolean): GrantPress =>
      missing
        ? () => {
            setOpen(true);

            return press();
          }
        : press,
    [],
  );

  return { open, sent, close };
}

export function useForwardOnGrant(flow: GrantFlow, allowed: readonly boolean[]): void {
  const before = useRef(allowed);

  useEffect(() => {
    const landed = allowed.some((now, index) => now && before.current[index] === false);
    before.current = allowed;

    if (!landed || !flow.open) return;
    flow.close();
    appPlatform().focusPanel();
  });
}
