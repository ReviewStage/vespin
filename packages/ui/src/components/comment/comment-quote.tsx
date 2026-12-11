import { useId, useState } from "react";
import { QUOTE_CLASS } from "../../quote-face.js";
import { REPLAY_PRIVATE, ReplayUnmask } from "../../session-replay-marks.js";
import { useClipped } from "../../use-clipped.js";
import { LINE_BUTTON_LOOK, LineButton } from "../line-button/line-button.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";
import { Tooltip } from "../tooltip/hint.js";

const QUOTE_FOLD_WORDS = {
  MORE: "Show more",
  LESS: "Show less",
} as const;

const FRAME = "ui-comment-quote mb-control-gap flex flex-col items-start gap-tight-gap";

const QUOTE = `${QUOTE_CLASS} self-stretch data-[struck=true]:line-through data-[struck=true]:decoration-quote-strike`;

const WORDS = `ui-comment-quote-words ${REPLAY_PRIVATE} block data-[folded=true]:line-clamp-3`;

const FOLD = "ui-comment-quote-fold text-caption text-muted-foreground";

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
        <span className={FOLD}>
          <TextButton
            tone={TEXT_BUTTON_TONE.QUIET}
            aria-expanded={!folded}
            aria-controls={id}
            onClick={() => setFolded((was) => !was)}
          >
            <ReplayUnmask>{folded ? QUOTE_FOLD_WORDS.MORE : QUOTE_FOLD_WORDS.LESS}</ReplayUnmask>
          </TextButton>
        </span>
      )}
    </div>
  );
}
