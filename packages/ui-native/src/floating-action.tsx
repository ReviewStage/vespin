// floating-action.tsx -- the one act a tab's list is for, such as New task, as a round of the system's glass floating over an iPhone's tab bar at the screen's trailing foot, and the room the list under it leaves at its foot.

import { Button, Host, Image, Spacer } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  frame,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { createContext, type ReactNode, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type Glyph, glyphImage } from "./glyph.js";
import { useRowInset } from "./layout-margin.js";
import { useColors } from "./tokens/colors.js";
import { FLOATING_ACTION, ROUND_EDGE, SPACE } from "./tokens/space.js";

/** The round's own gap above the tab bar, as a docked bar's. */
const FLOATING_GAP = SPACE.ROW;

/** The room the round takes at the foot of what it floats over, its gap with it. */
const FLOATING_ROOM = FLOATING_ACTION.SIZE + FLOATING_GAP;

/** The room the round a screen's content stands under takes at its foot, in points; none where no round floats. */
const FloatingRoom = createContext(0);

const styles = StyleSheet.create({
  // A dock's content takes the screen, the round floating over its foot.
  dock: { flex: 1 },
  // Note that the round floats over the screen's content at its trailing foot, and only the round takes a press, so the list under the rest of its corner still scrolls and taps.
  stands: { position: "absolute", right: 0, bottom: 0 },
  gap: { paddingBottom: FLOATING_GAP },
});

/** The act the round stands for. */
export type FloatingActionAct = {
  /** What VoiceOver hears it as, and what a flow taps it by. */
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
};

/**
 * The round: the system's glass button style in a circle, its glyph in
 * copper, as the mockup stands it, on the system's glass, which iOS draws
 * solid where the reader turned on Reduce Transparency. It stands inside the
 * screen's bottom safe area, which the tab bar's height is part of, so it
 * sits above the tab bar as a docked bar does, and its trailing edge on the
 * layout margin, where the rows end. Note that it keeps its size at every
 * text size, as the tab bar's glyphs do, since it already stands past a
 * press and a larger one would cover more of the rows it floats over.
 */
function FloatingAction({ label, symbol, onPress, testId }: FloatingActionAct) {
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

/**
 * A screen with the one act its list is for floating over its foot, such as
 * New task over Home's, DMs' and Activity's lists on an iPhone, as Slack
 * stands its compose over its tabs (round 4, Nov 28, 2026): the screen's
 * content fills it, the round floating at its trailing foot, and the lists
 * under it leave the round's room at their foot (`useFloatingRoom`), so
 * their last row, such as a feed card's Send, scrolls clear of it. With no
 * act its content stands alone, leaving no room.
 */
export function FloatingActionDock({
  act,
  children,
}: {
  readonly act: FloatingActionAct | undefined;
  readonly children: ReactNode;
}) {
  // Note that the dock keeps one shape whether or not a round floats, so a list under it is never mounted anew as the round steps aside, such as for Select mode, and keeps its scroll and its checks.
  return (
    <View style={styles.dock}>
      <FloatingRoom value={act === undefined ? 0 : FLOATING_ROOM}>{children}</FloatingRoom>
      {act === undefined ? null : <FloatingAction {...act} />}
    </View>
  );
}

/** The room the round a screen's content stands under takes at its foot, which a scroll leaves under its last row so it scrolls clear of the round; none where no round floats. */
export function useFloatingRoom(): number {
  return useContext(FloatingRoom);
}

/**
 * A list's last row where a round floats over it: clear room the round's
 * height, with no hairline, ground, or name, so the list's last real row
 * scrolls clear of the round, as a scroll's foot margin would leave it;
 * nothing where no round floats.
 */
export function FloatingRoomRow() {
  const room = useFloatingRoom();

  if (room === 0) return null;

  return (
    <Spacer
      modifiers={[
        frame({ height: room }),
        listRowBackground("clear"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowSeparator("hidden"),
        accessibilityHidden(),
      ]}
    />
  );
}
