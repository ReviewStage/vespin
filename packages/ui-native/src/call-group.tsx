import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { CALL_GROUP_PLACE, type CallGroupPlace } from "./transcript-model.js";

export const CALL_GROUP_EDGE = StyleSheet.hairlineWidth;

const END_PADDING = SPACE.S3;

const styles = StyleSheet.create({
  slice: { borderLeftWidth: CALL_GROUP_EDGE, borderRightWidth: CALL_GROUP_EDGE },
  opens: {
    marginTop: SPACE_OFF_GRID.S2_5,
    paddingTop: END_PADDING,
    borderTopWidth: CALL_GROUP_EDGE,
    borderTopLeftRadius: RADIUS.L,
    borderTopRightRadius: RADIUS.L,
  },
  closes: {
    marginBottom: SPACE_OFF_GRID.S2_5,
    paddingBottom: END_PADDING,
    borderBottomWidth: CALL_GROUP_EDGE,
    borderBottomLeftRadius: RADIUS.L,
    borderBottomRightRadius: RADIUS.L,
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
