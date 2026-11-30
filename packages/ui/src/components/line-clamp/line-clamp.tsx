/**
 * line-clamp.tsx -- words stopped after a few lines with Show more, as a feed stops a long message, and whole again with Show less.
 *
 * It measures whether its words run past their lines, so words that fit
 * offer no Show more and stand whole, and it draws the press in the words'
 * own line under them (`TextButton`), in the accent's ink. Pressing it
 * stands the words whole with Show less under them, which stops them again.
 * While an app's find looks through what holds them (`DisclosureFind`),
 * they stand whole, so the find covers and shows every word, and are
 * stopped again once it closes.
 *
 * It is drawn in the Tailwind theme's utilities.
 */

import { SHOW_LESS_WORDS, SHOW_MORE_WORDS } from "@repo/features/words";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { useDisclosureFinding } from "../disclosure/disclosure.js";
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
  const finding = useDisclosureFinding();
  const stopped = !whole && !finding;

  // Note that we measure only while the words are stopped, because whole words have nothing to run past, and only as the box resizes or its words change, never after each draw, because a measure lays out the whole window, which a feed of many clamps cannot pay once for each.
  useLayoutEffect(() => {
    const element = box.current;

    if (element === null || !stopped) return undefined;
    const measure = () => setRunsOver(runsPast(element));
    const resized = new ResizeObserver(measure);
    // New words under the same clamped box resize nothing the resize observer sees.
    const rewritten = new MutationObserver(measure);
    resized.observe(element);
    rewritten.observe(element, { childList: true, subtree: true, characterData: true });

    return () => {
      resized.disconnect();
      rewritten.disconnect();
    };
  }, [stopped]);

  return (
    <div className="ui-line-clamp flex min-w-0 flex-col items-start">
      <div ref={box} className={stopped ? `min-w-0 ${CLAMP_CLASS[lines]}` : "min-w-0"}>
        {children}
      </div>
      {(stopped && runsOver) || whole ? (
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
