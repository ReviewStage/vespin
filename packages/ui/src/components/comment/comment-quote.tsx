import { useId, useState } from "react";
import { QUOTE_CLASS } from "../../quote-face.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { useClipped } from "../../use-clipped.js";
import { LINE_BUTTON_LOOK, LineButton } from "../line-button/line-button.js";
import { WordsFold } from "../show-more-row/words-fold.js";
import { Tooltip } from "../tooltip/hint.js";

const FRAME = "ui-comment-quote mb-control-gap flex flex-col items-start gap-tight-gap";

const QUOTE = `${QUOTE_CLASS} self-stretch data-[struck=true]:line-through data-[struck=true]:decoration-quote-strike`;

const WORDS = `ui-comment-quote-words ${REPLAY_PRIVATE} block data-[folded=true]:line-clamp-3`;

export function CommentQuote({
  words,
  struck = false,
  show,
}: {
  words: string;
  struck?: boolean | undefined;
  show?: { readonly label: string; readonly onShow: () => void } | undefined;
}): React.JSX.Element {
  const id = useId();
  const [folded, setFolded] = useState(true);
  const [measured, clipped] = useClipped(words);

  const drawn = (
    <span ref={measured} id={id} className={WORDS} data-folded={folded}>
      {words}
    </span>
  );

  return (
    <div className={FRAME}>
      <blockquote className={QUOTE} data-struck={struck}>
        {show === undefined ? (
          drawn
        ) : (
          <Tooltip label={show.label}>
            <LineButton look={LINE_BUTTON_LOOK.QUOTE} onClick={show.onShow}>
              {drawn}
            </LineButton>
          </Tooltip>
        )}
      </blockquote>
      {folded && !clipped ? null : (
        <WordsFold folded={folded} controls={id} onToggle={() => setFolded((was) => !was)} />
      )}
    </div>
  );
}
