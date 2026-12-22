import { type ReactNode, useState } from "react";
import { FIND_SKIP_ATTRIBUTE } from "../../find-skip.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { useClipped } from "../../use-clipped.js";

const DECORATION = { "aria-hidden": true, [FIND_SKIP_ATTRIBUTE]: "" } as const;

interface Shown {
  readonly words: string;
  readonly leaving: string | undefined;
  readonly flip: number;
}

export function LiveStatus({
  words,
  after,
}: {
  words: string;
  after?: ReactNode;
}): React.JSX.Element {
  const [shown, setShown] = useState<Shown>({ words, leaving: undefined, flip: 0 });

  const [measured, clipped] = useClipped(shown.words);

  if (words !== shown.words) {
    setShown({ words, leaving: shown.words, flip: shown.flip + 1 });
  }

  const left = () => setShown((current) => ({ ...current, leaving: undefined }));

  return (
    <span className="ui-live-status">
      <ReplayPrivate>
        <span className="ui-live-status-frame" data-overflow={String(clipped)}>
          <span
            key={shown.flip}
            className="ui-live-status-line"
            data-flipped={shown.flip === 0 ? undefined : ""}
          >
            <span ref={measured} className="ui-live-status-words">
              {shown.words}
            </span>
            <span className="ui-live-status-light" {...DECORATION}>
              <span className="ui-live-status-light-words">{shown.words}</span>
            </span>
          </span>
          {shown.leaving === undefined ? null : (
            <span
              key={`leaving-${shown.flip}`}
              className="ui-live-status-leaving"
              onAnimationEnd={left}
              {...DECORATION}
            >
              {shown.leaving}
            </span>
          )}
        </span>
      </ReplayPrivate>
      {after === undefined || after === null ? null : (
        <span className="ui-live-status-after">{after}</span>
      )}
    </span>
  );
}
