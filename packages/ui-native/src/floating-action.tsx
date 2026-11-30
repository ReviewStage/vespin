// floating-action.tsx -- the one act a tab's list is for, such as New task, as a round of the system's glass floating over an iPhone's tab bar at the screen's trailing foot.

import { Button, Host, Image } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type Glyph, glyphImage } from "./glyph.js";
import { useRowInset } from "./layout-margin.js";
import { useColors } from "./tokens/colors.js";
import { FLOATING_ACTION, ROUND_EDGE, SPACE } from "./tokens/space.js";

const styles = StyleSheet.create({
  // Note that the round floats over the screen's content at its trailing foot, and only the round takes a press, so the list under the rest of its corner still scrolls and taps.
  stands: { position: "absolute", right: 0, bottom: 0 },
  // The round's own gap above the tab bar, as a docked bar's.
  gap: { paddingBottom: SPACE.ROW },
});

/**
 * The one act a tab's list is for, such as New task, as a round of the
 * system's glass button style floating at the screen's trailing foot, over
 * the tab bar, as Slack stands its compose over its tabs (round 4, Nov 28,
 * 2026): its glyph in copper, as the mockup stands it, on the system's
 * glass, which iOS draws solid where the reader turned on Reduce
 * Transparency. It stands inside the screen's bottom safe area, which the
 * tab bar's height is part of, so it sits above the tab bar as a docked bar
 * does, and its trailing edge on the layout margin, where the rows end.
 * Note that the round keeps its size at every text size, as the tab bar's
 * glyphs do, since it already stands past a press and a larger one would
 * cover the rows it floats over. A screen draws it after its `Screen`, as
 * its last child, so it stands over the list.
 */
export function FloatingAction({
  label,
  symbol,
  onPress,
  testId,
}: {
  /** What VoiceOver hears it as, and what a flow taps it by. */
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const { margin } = useRowInset();
  const mark = FLOATING_ACTION.SIZE - ROUND_EDGE;

  return (
    <View style={styles.stands} pointerEvents="box-none">
      <SafeAreaView
        edges={["bottom", "right"]}
        style={[styles.gap, { paddingRight: margin }]}
        pointerEvents="box-none"
      >
        <Host matchContents>
          <Button
            onPress={onPress}
            modifiers={[
              buttonStyle("glass"),
              SwiftModifiers.buttonBorderShape("circle"),
              tint(colors.ACCENT),
              accessibilityLabel(label),
              ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
            ]}
          >
            {/* Note that the mark stands in the round's size less the circle's edge, so the system's circle draws at the round's size around it, as the composer's Send does. */}
            <Image
              {...glyphImage(symbol)}
              size={FLOATING_ACTION.GLYPH}
              color={colors.ACCENT}
              modifiers={[frame({ width: mark, height: mark })]}
            />
          </Button>
        </Host>
      </SafeAreaView>
    </View>
  );
}
