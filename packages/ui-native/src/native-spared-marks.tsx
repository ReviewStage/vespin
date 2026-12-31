import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { type HostInstance, StyleSheet, View } from "react-native";
import { type SparedFit, type SparedGaps, sparedFit, sparedShows } from "./spared-marks-model.js";

const styles = StyleSheet.create({
  room: { flexGrow: 1, flexShrink: 0, flexBasis: 0, flexDirection: "row", alignItems: "center" },
  between: { flexGrow: 1 },
  end: { flexDirection: "row", alignItems: "center" },
  dropped: { position: "absolute", opacity: 0 },
});

const EVERY_MARK: SparedFit = { least: 0, dropped: 0 };

export interface SparedPiece {
  readonly key: string;
  readonly mark: ReactNode;
  readonly drops?: number | undefined;
}

export function NativeSparedMarks({
  after,
  end,
  gaps,
}: {
  readonly after: readonly SparedPiece[];
  readonly end: readonly SparedPiece[];
  readonly gaps: SparedGaps;
}) {
  const room = useRef<HostInstance>(null);
  const held = useRef(new Map<string, HostInstance>());
  const [fit, setFit] = useState(EVERY_MARK);

  const measure = useCallback(() => {
    if (room.current === null) return;

    const widthOf = ({ key }: SparedPiece) =>
      held.current.get(key)?.getBoundingClientRect().width ?? 0;

    const marks = [
      ...after.map((piece) => ({ width: widthOf(piece), drops: piece.drops ?? 0, end: false })),
      ...end.map((piece) => ({ width: widthOf(piece), drops: piece.drops ?? 0, end: true })),
    ];

    const next = sparedFit(marks, gaps, room.current.getBoundingClientRect().width);

    setFit((was) => (was.least === next.least && was.dropped === next.dropped ? was : next));
  }, [after, end, gaps]);

  useLayoutEffect(measure);

  const draw = ({ key, mark, drops = 0 }: SparedPiece, gap: number) => (
    <View
      key={key}
      ref={(view) => {
        if (view === null) held.current.delete(key);
        else held.current.set(key, view);
      }}
      style={sparedShows(drops, fit.dropped) ? { marginLeft: gap } : styles.dropped}
    >
      {mark}
    </View>
  );

  const firstEnd = end.find(({ drops = 0 }) => sparedShows(drops, fit.dropped));

  return (
    <View ref={room} onLayout={measure} style={[styles.room, { minWidth: fit.least }]}>
      {after.map((piece) => draw(piece, 0))}
      <View style={styles.between} />
      <View style={[styles.end, { marginRight: gaps.endInset }]}>
        {end.map((piece) => draw(piece, piece === firstEnd ? 0 : gaps.withinEnd))}
      </View>
    </View>
  );
}
