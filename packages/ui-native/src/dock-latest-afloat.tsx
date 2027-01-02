import { HStack } from "@expo/ui/swift-ui";
import { padding } from "@expo/ui/swift-ui/modifiers";
import { NEW_ITEMS_TOWARD } from "@repo/brand/new-below";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDockLatest, useRowStands } from "./dock-latest.js";
import { latestSeats } from "./dock-latest-model.js";
import { InlineHost } from "./inline-host.js";
import { JumpToLatest } from "./jump-to-latest.js";
import { NewItemsPill } from "./new-above.js";
import { useStackSideInset } from "./stack-side-inset.js";
import { GLASS_SHADOW_ROOM } from "./tokens/space.js";

const SIDE_EDGES = ["left", "right"] as const;

const NO_EDGES = [] as const;

const styles = StyleSheet.create({
  afloat: { position: "absolute", left: 0, right: 0, bottom: "100%" },
  arrow: { alignItems: "flex-end" },
  pill: { alignItems: "center" },
});

export function DockLatestAfloat({
  column,
  margin,
  gap,
}: {
  readonly column: StyleProp<ViewStyle>;
  readonly margin: number;
  readonly gap: number;
}) {
  const sidesInset = useStackSideInset();
  const { afloat } = latestSeats(useDockLatest(), useRowStands());

  if (afloat === undefined) return null;
  const counts = afloat.count > 0;

  return (
    <View pointerEvents="box-none" style={styles.afloat}>
      <SafeAreaView
        edges={sidesInset ? NO_EDGES : SIDE_EDGES}
        pointerEvents="box-none"
        style={column}
      >
        <View
          pointerEvents="box-none"
          style={[
            counts ? styles.pill : styles.arrow,
            { paddingHorizontal: margin, paddingBottom: gap },
          ]}
        >
          <InlineHost matchContents>
            <HStack modifiers={[padding({ vertical: GLASS_SHADOW_ROOM })]}>
              {counts ? (
                <NewItemsPill
                  toward={NEW_ITEMS_TOWARD.DOWN}
                  count={afloat.count}
                  onShow={afloat.onPress}
                />
              ) : (
                <JumpToLatest onPress={afloat.onPress} />
              )}
            </HStack>
          </InlineHost>
        </View>
      </SafeAreaView>
    </View>
  );
}
