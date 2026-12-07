import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE } from "./tokens/space.js";
import { CALL_GROUP_PLACE, type CallGroupPlace } from "./transcript-model.js";

export const CALL_GROUP_EDGE = StyleSheet.hairlineWidth;

const END_PADDING = SPACE.CARD - SPACE.TIGHT;

const styles = StyleSheet.create({
  slice: { borderLeftWidth: CALL_GROUP_EDGE, borderRightWidth: CALL_GROUP_EDGE },
  opens: {
    marginTop: SPACE.ROW,
    paddingTop: END_PADDING,
    borderTopWidth: CALL_GROUP_EDGE,
    borderTopLeftRadius: RADIUS.CARD,
    borderTopRightRadius: RADIUS.CARD,
  },
  closes: {
    marginBottom: SPACE.ROW,
    paddingBottom: END_PADDING,
    borderBottomWidth: CALL_GROUP_EDGE,
    borderBottomLeftRadius: RADIUS.CARD,
    borderBottomRightRadius: RADIUS.CARD,
  },
});

const PLACE_EDGES = {
  [CALL_GROUP_PLACE.FIRST]: [styles.opens],
  [CALL_GROUP_PLACE.MIDDLE]: [],
  [CALL_GROUP_PLACE.LAST]: [styles.closes],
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
    <View style={[styles.slice, ...PLACE_EDGES[place], { borderColor: colors.CHIP_EDGE }]}>
      {children}
    </View>
  );
}
