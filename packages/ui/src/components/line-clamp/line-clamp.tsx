/**
 * line-clamp.tsx -- words stopped after a few lines with Show more, as a feed stops a long message, and whole again with Show less.
 *
 * It measures whether its words run past their lines, so words that fit
 * offer no Show more and stand whole, and it draws the press in the words'
 * own line under them (`TextButton`), in the accent's ink. Pressing it
 * stands the words whole with Show less under them, which stops them again.
 *
 * It is drawn in the Tailwind theme's utilities.
 */

import { SHOW_LESS_WORDS, SHOW_MORE_WORDS } from "@repo/features/words";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";

/** How many lines the words stand at before Show more. */
export const LINE_CLAMP_LINES = {
  SIX: "six",
} as const;

export type LineClampLines = (typeof LINE_CLAMP_LINES)[keyof typeof LINE_CLAMP_LINES];

const CLAMP_CLASS: Record<LineClampLines, string> = {
  [LINE_CLAMP_LINES.SIX]: "line-clamp-6",
};

/** Whether a clamped box's words run past its lines. */
function runsPast(element: HTMLElement): boolean {
  return element.scrollHeight > element.clientHeight + 1;
}

/** Words stopped at `lines` with Show more where they run longer; whole once it is pressed, with Show less. */
export function LineClamp({
  lines = LINE_CLAMP_LINES.SIX,
  children,
}: {
  /** How many lines the words stand at before Show more; six where none is asked. */
  lines?: LineClampLines | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const [whole, setWhole] = useState(false);
  const [runsOver, setRunsOver] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Note that we measure only while the words are stopped, because whole words have nothing to run past; a resize can make them fit or run over again.
  useLayoutEffect(() => {
    const element = box.current;

    if (element === null || whole) return undefined;
    const watching = new ResizeObserver(() => setRunsOver(runsPast(element)));
    watching.observe(element);

    return () => watching.disconnect();
  }, [whole]);

  // Note that we measure again after every draw too, because new words under the same clamped box resize nothing the observer sees.
  useLayoutEffect(() => {
    const element = box.current;

    if (element === null || whole) return;
    setRunsOver(runsPast(element));
  });

  return (
    <div className="ui-line-clamp flex min-w-0 flex-col items-start">
      <div ref={box} className={whole ? "min-w-0" : `min-w-0 ${CLAMP_CLASS[lines]}`}>
        {children}
      </div>
      {runsOver || whole ? (
        <TextButton
          tone={TEXT_BUTTON_TONE.ACCENT}
          aria-expanded={whole}
          onClick={() => setWhole((was) => !was)}
        >
          <ReplayUnmask>{whole ? SHOW_LESS_WORDS : SHOW_MORE_WORDS}</ReplayUnmask>
        </TextButton>
      ) : null}
    </div>
  );
}
