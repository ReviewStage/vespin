import {
  BAR_TITLE,
  NO_GROUND,
  useBarScheme,
  useColors,
  useReduceTransparency,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { type NativeStackNavigationProp, Stack, useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { deduplicatePushRouter } from "./stack-router.js";

export const SHORT_SHEET_DETENTS = [0.5, 1];

function shortOfFull(index: number): boolean {
  return index < SHORT_SHEET_DETENTS.length - 1;
}

export function SheetStack() {
  return (
    <Stack
      UNSTABLE_router={deduplicatePushRouter}
      screenOptions={{
        title: "",
        headerUserInterfaceStyle: useBarScheme(),
        contentStyle: { backgroundColor: NO_GROUND },
      }}
    />
  );
}

export function useGroupedPageOptions() {
  const colors = useColors();

  return {
    title: "",
    headerUserInterfaceStyle: useBarScheme(),
    headerTintColor: colors.TEXT,
    headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
    headerBackButtonDisplayMode: "minimal",
    headerShadowVisible: false,
    contentStyle: { backgroundColor: colors.GROUPED },
  } as const;
}

export function useSheetAtHalf(): boolean {
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;
  const reduceTransparency = useReduceTransparency();
  const navigation = useNavigation();
  const [half, setHalf] = useState(true);

  useEffect(() => {
    if (compact) setHalf(true);
  }, [compact]);

  useEffect(() => {
    const sheet = navigation.getParent<NativeStackNavigationProp<Record<string, undefined>>>();

    if (sheet === undefined) return undefined;

    return sheet.addListener("sheetDetentChange", (event) =>
      setHalf(shortOfFull(event.data.index)),
    );
  }, [navigation]);

  return compact && half && !reduceTransparency;
}
