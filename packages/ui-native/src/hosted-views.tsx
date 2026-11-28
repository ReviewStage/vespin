// hosted-views.tsx -- React Native views hosted back inside SwiftUI, the one way `@repo/ui-native` stands them there, with their presses canceled by a scroll around them.

import { RNHostView, type RNHostViewProps } from "@expo/ui/swift-ui";
import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

/** The name the native module registers under, and the view's name in it (`NativeInteractionsModule.swift`'s `ScrollCancelsPressesView`). */
const MODULE = "NativeInteractions";
const VIEW = "ScrollCancelsPressesView";

/** The zero-size native view the hosted views hold, which watches the scroll views it stands in. */
const ScrollCancelsPresses: ComponentType<{ readonly style: ViewStyle }> = requireNativeView<{
  readonly style: ViewStyle;
}>(MODULE, VIEW);

const styles = StyleSheet.create({
  watch: { position: "absolute", width: 0, height: 0 },
});

/**
 * React Native views standing inside SwiftUI, such as a description's words
 * in a task page's list, a message under its long press menu, or a page of
 * Markdown in SwiftUI's scroller. Note that their presses are canceled as a
 * scroll view they stand in starts to scroll, as UIKit cancels a control's,
 * because React Native's touch handler never cancels them for a SwiftUI
 * list inside its own surface, so a swipe begun on a press fired it as the
 * finger lifted. A zero-size native view stands among them and watches the
 * scroll views above it (`ScrollCancelsPressesView`), so the SwiftUI around
 * them, a held message's context menu among it, stands as it would without
 * it. The views stand in one view that is never flattened away, since the
 * host takes one view and lays out its first. Every press inside keeps its
 * own handling, its place, its hold and its dim, and only loses to the
 * scroll.
 */
export function HostedViews({ children, ...props }: RNHostViewProps) {
  return (
    <RNHostView {...props}>
      <View collapsable={false}>
        {children}
        <ScrollCancelsPresses style={styles.watch} />
      </View>
    </RNHostView>
  );
}
