import { GLYPH_STATE, type GlyphState, glyphStateWords } from "@repo/features/glyph-state";
import { FailedMark as FailedRowMark, Tooltip, WorkingMark } from "@repo/ui";
import type { ReactNode } from "react";

export function StateGlyph({
  glyph,
  state,
}: {
  glyph?: ReactNode;
  state: GlyphState;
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
      <WorkingMark />
    </span>
  );
}

function FailedMark({ hinted }: { hinted: boolean }): React.JSX.Element {
  return hinted ? (
    <Tooltip label={glyphStateWords(GLYPH_STATE.FAILED, false)}>
      <FailedRowMark />
    </Tooltip>
  ) : (
    <FailedRowMark />
  );
}

export function failedUnderMark(words: string): React.JSX.Element {
  return (
    <Tooltip label={words}>
      <FailedRowMark />
    </Tooltip>
  );
}

export function stateEndMark(state: GlyphState, hinted: boolean): React.JSX.Element | undefined {
  return state === GLYPH_STATE.FAILED ? <FailedMark hinted={hinted} /> : undefined;
}
