import { Group } from "@expo/ui/swift-ui";
import { opacity } from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useEffect, useState } from "react";

const LOADING_GRACE_MS = 150;

export function useLoadingGraceOver(): boolean {
  const [over, setOver] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setOver(true), LOADING_GRACE_MS);

    return () => clearTimeout(timer);
  }, []);

  return over;
}

export function LoadingGrace({ children }: { readonly children: ReactNode }) {
  const over = useLoadingGraceOver();

  return <Group modifiers={[opacity(over ? 1 : 0)]}>{children}</Group>;
}
