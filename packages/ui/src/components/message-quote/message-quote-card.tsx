import { type ReactNode, useId, useState } from "react";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { useClipped } from "../../use-clipped.js";
import {
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_HOVER,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
} from "../card/card.js";
import { CARD_PRESS_CORNER, CARD_PRESS_REACH, CardPress } from "../card-press/card-press.js";
import { SKELETON_KIND, Skeleton, SkeletonRegion } from "../skeleton/skeleton.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";
import { TIME_LOOK, Time } from "../time/time.js";

export const MESSAGE_QUOTE_WORDS = {
  FROM: "From",
  MORE: "Show more",
  LESS: "Show less",
  OPEN: "Open the message",
  LOADING: "Loading the linked message",
} as const;

const SKELETON_LINES = ["60%", "90%", "75%"] as const;

function QuoteFrame({
  quote,
  children,
}: {
  quote: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-message-quote-place my-block-gap max-w-full">
      <Card
        as={CARD_ELEMENT.ARTICLE}
        look={CARD_LOOK.OUTLINE}
        corner={CARD_CORNER.MENU}
        padding={CARD_PADDING.SNUG}
        shadow={CARD_SHADOW.NONE}
        hover={CARD_HOVER.WASH}
        data-message-quote={quote}
      >
        <div className="ui-message-quote relative flex min-w-0 flex-col gap-tight-gap">
          {children}
        </div>
      </Card>
    </div>
  );
}

function QuoteHead({
  face,
  name,
  at,
  source,
}: {
  face: ReactNode;
  name: ReactNode;
  at: ReactNode;
  source: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-message-quote-head flex min-w-0 items-start gap-icon-gap text-start">
      <span className="ui-message-quote-face flex flex-none">{face}</span>
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-ui-4">
          <span className="ui-message-quote-name font-label text-label text-foreground">
            {name}
          </span>
          <span className="text-caption text-muted-foreground">{at}</span>
        </span>
        <span className="ui-message-quote-source text-caption text-muted-foreground">{source}</span>
      </span>
    </span>
  );
}

export function MessageQuoteCard({
  face,
  name,
  at,
  source,
  words,
  onOpen,
  children,
}: {
  face: ReactNode;
  name: string;
  at: number;
  source: string;
  words: string;
  onOpen: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const id = useId();
  const [folded, setFolded] = useState(true);
  const [measured, clipped] = useClipped(words);

  return (
    <QuoteFrame quote="read">
      <CardPress
        reach={CARD_PRESS_REACH.CARD}
        corner={CARD_PRESS_CORNER.MENU}
        label={MESSAGE_QUOTE_WORDS.OPEN}
        onPress={onOpen}
      >
        <QuoteHead
          face={face}
          name={name}
          at={<Time at={at} look={TIME_LOOK.DAY} />}
          source={
            <>
              <ReplayUnmask>{MESSAGE_QUOTE_WORDS.FROM}</ReplayUnmask> {source}
            </>
          }
        />
      </CardPress>
      <div
        ref={measured}
        id={id}
        className="ui-message-quote-words min-w-0 data-[folded=true]:line-clamp-6"
        data-folded={folded}
      >
        {children}
      </div>
      {folded && !clipped ? null : (
        <span className="ui-message-quote-fold text-caption">
          <TextButton
            tone={TEXT_BUTTON_TONE.QUIET}
            aria-expanded={!folded}
            aria-controls={id}
            onClick={() => setFolded((was) => !was)}
          >
            <ReplayUnmask>
              {folded ? MESSAGE_QUOTE_WORDS.MORE : MESSAGE_QUOTE_WORDS.LESS}
            </ReplayUnmask>
          </TextButton>
        </span>
      )}
    </QuoteFrame>
  );
}

export function MessageQuoteCardSkeleton(): React.JSX.Element {
  return (
    <QuoteFrame quote="loading">
      <SkeletonRegion label={MESSAGE_QUOTE_WORDS.LOADING}>
        <QuoteHead
          face={<Skeleton kind={SKELETON_KIND.CIRCLE} />}
          name={<Skeleton width="8em" />}
          at={null}
          source={<Skeleton width="12em" />}
        />
        {SKELETON_LINES.map((width) => (
          <Skeleton key={width} width={width} />
        ))}
      </SkeletonRegion>
    </QuoteFrame>
  );
}
