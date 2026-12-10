import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import { type BarAction, GLYPH } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { useOnOwnTab } from "../tab-route.js";

export const LATER_ROUTE = "/inbox/later";

export function useLaterBarAct(): BarAction {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return useMemo(
    () => ({
      label: LATER_LIST_WORDS.TITLE,
      symbol: GLYPH.LATER,
      onPress: () => router.push(onOwnTab(LATER_ROUTE)),
    }),
    [router, onOwnTab],
  );
}
