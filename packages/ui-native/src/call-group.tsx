import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, SPACE } from "./tokens/space.js";
import { CALL_GROUP_PLACE, type CallGroupPlace } from "./transcript-model.js";

export const CALL_GROUP_EDGE = CARD_SIZE.EDGE;

const styles = StyleSheet.create({
  slice: { borderLeftWidth: CALL_GROUP_EDGE, borderRightWidth: CALL_GROUP_EDGE },
  opens: {
    marginTop: SPACE.S2,
    borderTopWidth: CALL_GROUP_EDGE,
    borderTopLeftRadius: CARD_SIZE.RADIUS,
    borderTopRightRadius: CARD_SIZE.RADIUS,
  },
  ruled: { borderTopWidth: StyleSheet.hairlineWidth },
  closes: {
    marginBottom: SPACE.S2,
    borderBottomWidth: CALL_GROUP_EDGE,
    borderBottomLeftRadius: CARD_SIZE.RADIUS,
    borderBottomRightRadius: CARD_SIZE.RADIUS,
  },
});

const PLACE_EDGES = {
  [CALL_GROUP_PLACE.FIRST]: [styles.opens],
  [CALL_GROUP_PLACE.MIDDLE]: [styles.ruled],
  [CALL_GROUP_PLACE.LAST]: [styles.ruled, styles.closes],
  [CALL_GROUP_PLACE.ALONE]: [styles.opens, styles.closes],
} as const satisfies Record<CallGroupPlace, readonly object[]>;

export function CallGroup({
  place,
  children,
}: {
  readonly place: CallGroupPlace;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  return (
    <View
      style={[
        styles.slice,
        ...PLACE_EDGES[place],
        { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
      ]}
    >
      {children}
    </View>
  );
}
