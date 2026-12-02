// scroll-edge-handover.tsx -- a React Native list's scroll view handed to the stack's bar as the one it follows, its top edge hard, as a regular window's page column stands a transcript under its bar.

import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import { StyleSheet, type ViewStyle } from "react-native";

/** The name the native module registers under, and the view's name in it (`NativeInteractionsModule.swift`'s `ScrollEdgeHandoverView`). */
const MODULE = "NativeInteractions";
const VIEW = "ScrollEdgeHandoverView";

/** The zero-size native view the list's content holds, which hands the list's scroll view to the screen above it. */
const Handover: ComponentType<{ readonly style: ViewStyle }> = requireNativeView<{
  readonly style: ViewStyle;
}>(MODULE, VIEW);

const styles = StyleSheet.create({
  mark: { position: "absolute", width: 0, height: 0 },
});

/**
 * Stood inside a React Native list's content, such as `AgentTranscript`'s
 * head, it hands the list's scroll view to the native stack's bar, which
 * then draws its top edge hard over what scrolls under it: a solid band
 * under the bar, as the HIG keeps for iPadOS and the desktop's pane bar
 * stands over its transcript, rather than the soft edge that left the
 * newest words legible under the bar's title (STAG-7984's T4). Note that a
 * page's bar never found the list by itself, because the page stands its
 * bar's title probe (`StackSubtitle`) before it, where UIKit looks.
 */
export function ScrollEdgeHandover() {
  return <Handover style={styles.mark} />;
}
