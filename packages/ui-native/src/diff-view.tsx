// diff-view.tsx -- one changed file's diff as the app draws it: the patch read into columns once (`diff-view-model.ts`) and handed to the native view with the file's path, which colors its code by the path's language, in the theme's inks and the footnote's size, scaled with Dynamic Type.

import { DIFF_SIDE, type DiffSide, type ReviewThread } from "@repo/features/agent-wire";
import { type ReactElement, useMemo } from "react";
import { StyleSheet, useColorScheme } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { drawnDiff } from "./diff-view-model.js";
import { type NativeDiffLook, NativeDiffView } from "./diff-view-native.js";
import { useColors } from "./tokens/colors.js";
import { SYNTAX_COLORS } from "./tokens/syntax-colors.js";
import { TEXT_SIZE } from "./tokens/type.js";

/** What a code row says, in the panel's words: its long press menu's acts, and what an added or a removed row is heard as before its number. */
const LINE_WORDS = {
  comment: "Comment on line",
  copy: "Copy line",
  added: "Added",
  removed: "Removed",
} as const;

/** A line of the file a comment is asked on: its number, and the side it counts on. */
export interface DiffLineTarget {
  readonly line: number;
  readonly side: DiffSide;
}

/** No threads, the same array every draw, so the diff is not read again for want of them. */
const NO_THREADS: readonly ReviewThread[] = [];

/** The narrowest a diff stands split at, in points: two halves of about forty columns of code each beside their numbers, as the desktop's `SPLIT_MIN_WIDTH`; a screen offers Split view only on a window this wide. */
export const DIFF_SPLIT_WIDTH = 640;

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

/**
 * A changed file's diff, filling the space it stands in and scrolling by
 * itself: each hunk's header and rows, numbered on both sides, an added line
 * on the complete tone's tint and a removed one on danger's, in the
 * monospaced face at the footnote's size, as GitHub's mobile diff stands.
 * Words wrap unless `wrap` says not, where the diff scrolls sideways as one
 * block. The patch is read into columns once per patch; the native view
 * draws only the rows on screen, plain at first, and colors the code off the
 * main thread by the language `path` names (tree-sitter, in the view's own
 * module), in GitHub's light or dark theme as the window stands. Each
 * review thread on the file stands as a card under the line it is on, as
 * GitHub's diff stands it, saying who started it, their first line, and
 * how many replies follow; a press on it opens the thread. A long press on
 * a line of code offers Comment on line and Copy line, the system's own menu.
 * Where `split` asks and the view is wide enough, the old side stands beside
 * the new, each run of removed lines beside the added lines after it. A patch that does not read as a unified
 * diff stands `unreadable` in its place, its screen's words for it.
 */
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
  /** The file's path, whose extension names the language its code is colored in. */
  readonly path: string;
  readonly wrap?: boolean | undefined;
  /** Whether the old side stands beside the new, as a regular window offers it; the view draws unified where it is too narrow for two halves of code, whatever this says. */
  readonly split?: boolean | undefined;
  /** The pull request's review threads, those on `path` drawn as cards under the lines they are on. */
  readonly threads?: readonly ReviewThread[] | undefined;
  /** Opens a review thread whose card was pressed. */
  readonly onThreadPress?: ((thread: ReviewThread) => void) | undefined;
  /** Comment on line, from a line's long press menu: the line, on the side it counts on, a removed line's on the old side and any other's on the new. */
  readonly onLineComment?: ((target: DiffLineTarget) => void) | undefined;
  readonly unreadable: ReactElement;
  readonly testID?: string | undefined;
}) {
  const colors = useColors();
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
  );
}
