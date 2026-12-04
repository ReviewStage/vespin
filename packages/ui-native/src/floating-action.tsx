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

const FLOATING_GAP = SPACE.ROW;

const FLOATING_ROOM = FLOATING_ACTION.SIZE + FLOATING_GAP;

const FloatingRoom = createContext(0);

const styles = StyleSheet.create({
  dock: { flex: 1 },
  stands: { position: "absolute", right: 0, bottom: 0 },
  gap: { paddingBottom: FLOATING_GAP },
});

export type FloatingActionAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
};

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

export function FloatingActionDock({
  act,
  children,
}: {
  readonly act: FloatingActionAct | undefined;
  readonly children: ReactNode;
}) {
  return (
    <View style={styles.dock}>
      <FloatingRoom value={act === undefined ? 0 : FLOATING_ROOM}>{children}</FloatingRoom>
      {act === undefined ? null : <FloatingAction {...act} />}
    </View>
  );
}

export function useFloatingRoom(): number {
  return useContext(FloatingRoom);
}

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
