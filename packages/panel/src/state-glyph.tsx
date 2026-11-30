/**
 * state-glyph.tsx -- where a piece of work stands, drawn on its own glyph rather than as a dot beside it, the way Cursor's and Codex's agent tabs draw it, and a failure at its row's end.
 *
 * Working, the working mark (`working-mark.tsx`) takes the glyph's place in
 * the glyph's own footprint, so a tab or a row moves nothing as its work
 * starts or ends; reduced motion and a capture run hold it on a frame that
 * still reads as working. A row with no glyph of its own, a sidebar task's
 * time or a call's row in a transcript, draws the same mark through the
 * same seat, at the size its slot sets (`--state-glyph-size`). Failed, the
 * glyph stands as it does at rest, so a failed agent still shows the
 * harness it ran in, and `@repo/ui`'s failed mark stands at the end
 * of its row or its tab (`stateEndMark`), before its time where it has
 * one, as an editor marks a file's tab with its problems; a call that
 * failed wears the same mark right after its label. Only a failure has an end
 * mark of its work, so no other row keeps room for one. At rest, finished or stopped
 * by hand, the glyph stands alone, since that is where every piece of work
 * ends and a mark on each says nothing. Working and failed are said aloud in a fixed word, so nothing of
 * the work rides the attribute the screen recording keeps; the glyph at
 * rest is decorative, its control's own label naming it, and a card or a
 * tab that says more of a stop than its glyph does says it in the one word
 * `glyphStateWords` gives.
 */

import { GLYPH_STATE, type GlyphState, glyphStateWords } from "@repo/features/glyph-state";
import {
  FailedMark as FailedRowMark,
  Tooltip,
  WORKING_MARK_MOTION,
  WorkingMark,
  type WorkingMarkMotion,
} from "@repo/ui";
import type { ReactNode } from "react";

/**
 * A glyph wearing where its work stands: the working mark in its place
 * while it works, and the glyph itself otherwise, a failure included. A
 * row that has no glyph of its own draws it working alone, with no glyph.
 */
export function StateGlyph({
  glyph,
  state,
  motion = WORKING_MARK_MOTION.STILL,
}: {
  glyph?: ReactNode;
  state: GlyphState;
  /** Whether its working mark asks for the window's one lap; still unless named (`working-mark.tsx`). */
  motion?: WorkingMarkMotion | undefined;
}): React.JSX.Element {
  if (state !== GLYPH_STATE.WORKING) {
    return (
      <span className="state-glyph" data-state={state}>
        {glyph}
      </span>
    );
  }

  return (
    <span
      className="state-glyph"
      data-state={state}
      role="img"
      aria-label={glyphStateWords(state, false)}
    >
      <WorkingMark motion={motion} />
    </span>
  );
}

/**
 * The alert a failed piece of work wears at its row's end, named Failed to
 * a reader and, `hinted`, in its own hint. Note that a tab and a hover
 * card's row leave the hint out, because the tab's card already says it
 * failed and a hint hung from a card would stand over the card's words.
 */
function FailedMark({ hinted }: { hinted: boolean }): React.JSX.Element {
  return hinted ? (
    <Tooltip label={glyphStateWords(GLYPH_STATE.FAILED, false)}>
      <FailedRowMark />
    </Tooltip>
  ) : (
    <FailedRowMark />
  );
}

/** The failed mark at the end of a row that tells of a failure under it rather than its own, its hint saying whose (`words`, "1 agent it started failed"). */
export function failedUnderMark(words: string): React.JSX.Element {
  return (
    <Tooltip label={words}>
      <FailedRowMark />
    </Tooltip>
  );
}

/** The mark at the end of a row or a tab whose work stands in `state`: the failed mark once it failed, nothing otherwise. */
export function stateEndMark(state: GlyphState, hinted: boolean): React.JSX.Element | undefined {
  return state === GLYPH_STATE.FAILED ? <FailedMark hinted={hinted} /> : undefined;
}
