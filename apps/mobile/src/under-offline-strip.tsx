import {
  LIVE_MARK,
  LIVE_MARK_WORDS,
  type LiveMark,
  selectLiveMark,
} from "@repo/host/app-state-reads";
import { GLYPH, type Glyph, OfflineStrip, useAnnounced, useColors } from "@repo/ui-native";

import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAppState } from "./host/use-app-state.js";

const LIVE_MARK_GLYPH = {
  [LIVE_MARK.MAC_OFFLINE]: GLYPH.OFFLINE,
  [LIVE_MARK.SERVICE_OFFLINE]: GLYPH.OFFLINE,
  [LIVE_MARK.CATCHING_UP]: GLYPH.CATCHING_UP,
} as const satisfies Record<LiveMark, Glyph>;

const styles = StyleSheet.create({
  frame: { flex: 1 },
});

export function UnderOfflineStrip({ children }: { readonly children: ReactNode }) {
  const colors = useColors();
  const mark = useAppState(selectLiveMark);
  useAnnounced(mark === undefined ? undefined : LIVE_MARK_WORDS[mark].word, true);

  return (
    <View style={[styles.frame, { backgroundColor: colors.GROUND }]}>
      {mark === undefined ? null : (
        <OfflineStrip glyph={LIVE_MARK_GLYPH[mark]} {...LIVE_MARK_WORDS[mark]} />
      )}
      <SafeAreaProvider>{children}</SafeAreaProvider>
    </View>
  );
}
