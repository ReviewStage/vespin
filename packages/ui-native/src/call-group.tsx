// call-group.tsx -- the card a step of an agent's work stands in: one hairline card of one-line rows, its calls, workers, to-do lists and folds, drawn row by row as the transcript's list draws them.

import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE } from "./tokens/space.js";
import { CALL_GROUP_PLACE, type CallGroupPlace } from "./transcript-model.js";

/** How thick the card's edge stands: the system's hairline, as every card of ours is drawn. */
export const CALL_GROUP_EDGE = StyleSheet.hairlineWidth;

/**
 * How far the card's first and last rows stand from its top and bottom
 * edges, past their own lines' gap: so a line stands `SPACE.CARD` from the
 * hairline, as it stands from the card's sides. Note that each row a card
 * holds pads `SPACE.TIGHT` over and under its line of its own, as it does
 * outside one.
 */
const END_PADDING = SPACE.CARD - SPACE.TIGHT;

const styles = StyleSheet.create({
  slice: { borderLeftWidth: CALL_GROUP_EDGE, borderRightWidth: CALL_GROUP_EDGE },
  // Note that the card stands apart from the rows around it by a row's gap, as a card among words does.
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

/** Which of the card's edges each place in it draws: its top where it opens the card, its bottom where it closes it, both for the card's one row. */
const PLACE_EDGES = {
  [CALL_GROUP_PLACE.FIRST]: [styles.opens],
  [CALL_GROUP_PLACE.MIDDLE]: [],
  [CALL_GROUP_PLACE.LAST]: [styles.closes],
  [CALL_GROUP_PLACE.ALONE]: [styles.opens, styles.closes],
} as const satisfies Record<CallGroupPlace, readonly object[]>;

/**
 * One row's slice of the card a step's calls stand in, round 4's call card
 * (the developer, Nov 28, 2026): its sides, and its rounded top or bottom
 * where the row opens or closes the card, so the rows the list draws one by
 * one stand as one card, `SPACE.CARD` inside its hairline. The row inside
 * pads its own sides by `SPACE.CARD`; its caller stands the slice where the
 * card stands across the column.
 */
export function CallGroup({
  place,
  children,
}: {
  /** Where the row stands in its card. */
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
