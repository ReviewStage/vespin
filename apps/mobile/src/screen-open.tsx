import type { SurfaceKind } from "@repo/features/surface-open";
import { PlaceholderScope } from "@repo/ui-native";
import { type NativeStackNavigationProp, useIsFocused, useNavigation } from "expo-router";
import { type ReactNode, useCallback } from "react";
import { recordSurfaceOpen } from "./crash-reports.js";
import { usePushOpenReady } from "./push-open.js";
import { markRigOpen } from "./rig-opens.js";
import { type SurfaceOpenTiming, useSurfaceOpenSpan } from "./surface-open-span.js";

const NO_SURFACES = [] as const;

export function useScreenOpenSpan(
  timing: Pick<SurfaceOpenTiming, "of" | "held" | "timed" | "draw">,
): () => void {
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const focused = useIsFocused();

  const listenPush = useCallback(
    (heard: () => void) =>
      navigation.addListener("transitionStart", (event) => {
        if (!event.data.closing) heard();
      }),
    [navigation],
  );

  const listenBlur = useCallback(
    (heard: () => void) => navigation.addListener("blur", heard),
    [navigation],
  );

  return useSurfaceOpenSpan({
    ...timing,
    focused,
    listenPush,
    listenBlur,
    record: recordSurfaceOpen,
    mark: markRigOpen,
  });
}

export function usePushTargetReady(route: string | undefined, ready: boolean): void {
  usePushOpenReady(route, useIsFocused(), ready);
}

export function FocusedPlaceholderScope({
  surfaces,
  children,
}: {
  readonly surfaces: readonly SurfaceKind[];
  readonly children: ReactNode;
}) {
  const focused = useIsFocused();

  return (
    <PlaceholderScope surfaces={focused ? surfaces : NO_SURFACES}>{children}</PlaceholderScope>
  );
}
