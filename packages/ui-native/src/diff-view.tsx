import { DIFF_SIDE, type DiffSide, type ReviewThread } from "@repo/features/agent-wire";
import { type ReactElement, useMemo } from "react";
import { StyleSheet, useColorScheme } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { drawnDiff } from "./diff-view-model.js";
import { type NativeDiffLook, NativeDiffView } from "./diff-view-native.js";
import { useClearOfDock } from "./glass-bar.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { SYNTAX_COLORS } from "./tokens/syntax-colors.js";
import { TEXT_SIZE } from "./tokens/type.js";

const LINE_WORDS = {
  comment: "Comment on line",
  copy: "Copy line",
  added: "Added",
  removed: "Removed",
} as const;

export interface DiffLineTarget {
  readonly line: number;
  readonly side: DiffSide;
}

const NO_THREADS: readonly ReviewThread[] = [];

export const DIFF_SPLIT_WIDTH = 640;

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

export function DiffView({
  patch,
  path,
  wrap = true,
  split = false,
  threads = NO_THREADS,
  onThreadPress,
  onLineComment,
  unreadable,
  testID,
}: {
  readonly patch: string;
  readonly path: string;
  readonly wrap?: boolean | undefined;
  readonly split?: boolean | undefined;
  readonly threads?: readonly ReviewThread[] | undefined;
  readonly onThreadPress?: ((thread: ReviewThread) => void) | undefined;
  readonly onLineComment?: ((target: DiffLineTarget) => void) | undefined;
  readonly unreadable: ReactElement;
  readonly testID?: string | undefined;
}) {
  const colors = useColors();
  const clear = useClearOfDock();
  const dark = useColorScheme() === "dark";
  const fontSize = useScaledSize(TEXT_SIZE.FOOTNOTE);
  const drawn = useMemo(() => drawnDiff(patch, threads, path), [patch, threads, path]);

  const look: NativeDiffLook = {
    fontSize,
    wrap,
    split,
    splitWidth: DIFF_SPLIT_WIDTH,
    text: colors.TEXT_BODY,
    muted: colors.TEXT_MUTED,
    ground: colors.GROUND,
    added: colors.COMPLETE,
    removed: colors.DANGER,
    hunk: colors.WORKING,
    syntax: dark ? SYNTAX_COLORS.DARK : SYNTAX_COLORS.LIGHT,
    card: colors.CARD,
    cardEdge: colors.CHIP_EDGE,
  };

  if (drawn === undefined) return unreadable;

  return (
    <ReplayPrivate style={[styles.fill, clear]}>
      <NativeDiffView
        rows={drawn.columns}
        path={path}
        look={look}
        onThreadPress={({ nativeEvent }) => {
          const thread = drawn.threads.get(nativeEvent.row);

          if (thread !== undefined) onThreadPress?.(thread);
        }}
        onLineComment={({ nativeEvent }) => {
          const { oldLines, newLines } = drawn.columns;
          const { row, side } = nativeEvent;
          const line = (side === DIFF_SIDE.LEFT ? oldLines : newLines)[row];

          if (line !== undefined && line > 0) onLineComment?.({ line, side });
        }}
        words={LINE_WORDS}
        style={styles.fill}
        testID={testID}
      />
    </ReplayPrivate>
  );
}
