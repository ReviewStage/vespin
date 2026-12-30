import { Group } from "@expo/ui/swift-ui";
import { opacity } from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useContext, useEffect, useState } from "react";
import { View } from "react-native";
import { InRowListContext } from "./row-open.js";

const LOADING_GRACE_MS = 150;

export function useLoadingGraceOver(): boolean {
  const [over, setOver] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setOver(true), LOADING_GRACE_MS);

    return () => clearTimeout(timer);
  }, []);

  return over;
}

export function ShownOnceOver({
  over,
  children,
}: {
  readonly over: boolean;
  readonly children: ReactNode;
}) {
  const shown = over ? 1 : 0;

  return useContext(InRowListContext) ? (
    <View style={{ opacity: shown }}>{children}</View>
  ) : (
    <Group modifiers={[opacity(shown)]}>{children}</Group>
  );
}

export function LoadingGrace({ children }: { readonly children: ReactNode }) {
  return <ShownOnceOver over={useLoadingGraceOver()}>{children}</ShownOnceOver>;
}
