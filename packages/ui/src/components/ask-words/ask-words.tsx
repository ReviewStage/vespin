import type { CSSProperties } from "react";
import { ReplayMask } from "../../session-replay-marks.js";
import { STATUS_TONE } from "../../status-tone.js";
import { OneLine } from "../one-line/one-line.js";

export const ASK_WORDS_FIT = {
  LINE: "line",
  CELL: "cell",
} as const;

export type AskWordsFit = (typeof ASK_WORDS_FIT)[keyof typeof ASK_WORDS_FIT];

const CELL_MOST: CSSProperties = { maxWidth: "32ch" };

const FIT_STYLE: Record<AskWordsFit, CSSProperties | undefined> = {
  [ASK_WORDS_FIT.LINE]: undefined,
  [ASK_WORDS_FIT.CELL]: CELL_MOST,
};

export function AskWords({
  words,
  fit = ASK_WORDS_FIT.LINE,
}: {
  words: string;
  fit?: AskWordsFit | undefined;
}): React.JSX.Element {
  return (
    <span
      className="ui-ask-words flex min-w-0 text-tone-ink"
      data-tone={STATUS_TONE.ATTENTION}
      data-ask-words=""
      style={FIT_STYLE[fit]}
    >
      <ReplayMask>
        <OneLine words={words}>{words}</OneLine>
      </ReplayMask>
    </span>
  );
}
