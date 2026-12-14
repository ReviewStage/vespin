import { type ReactNode, useId, useState } from "react";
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
import {
  CARD_PRESS_CARD,
  CARD_PRESS_CORNER,
  CARD_PRESS_REACH,
  CARD_PRESS_REACH_ATTRIBUTE,
  CardPress,
} from "../card-press/card-press.js";
import { WordsFold } from "../show-more-row/words-fold.js";
import { SKELETON_KIND, Skeleton, SkeletonRegion } from "../skeleton/skeleton.js";
import { TextButton } from "../text-button/text-button.js";
import { TIME_LOOK, Time } from "../time/time.js";

export const MESSAGE_QUOTE_WORDS = {
  OPEN: "Open the message",
  OPEN_AUTHOR: (name: string) => `Open ${name}`,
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
        <div
          className="ui-message-quote relative flex min-w-0 flex-col gap-tight-gap"
          {...{ [CARD_PRESS_REACH_ATTRIBUTE]: "" }}
        >
          {children}
        </div>
      </Card>
    </div>
  );
}

function QuoteHead({
  face,
  named,
  source,
}: {
  face: ReactNode;
  named: ReactNode;
  source: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-message-quote-head flex min-w-0 items-start gap-icon-gap text-start">
      <span className="ui-message-quote-face flex flex-none">{face}</span>
      <span className="flex min-w-0 flex-col items-start gap-tight-gap">
        {named}
        <span className="ui-message-quote-source flex min-w-0 max-w-full flex-wrap items-center gap-x-ui-4 text-caption text-muted-foreground">
          {source}
        </span>
      </span>
    </div>
  );
}

function QuoteNamed({ name, at }: { name: ReactNode; at: ReactNode }): React.JSX.Element {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-ui-4">
      <span className="ui-message-quote-name font-label text-label text-foreground">{name}</span>
      <span className="text-caption text-muted-foreground">{at}</span>
    </span>
  );
}

function QuoteOpen({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  return (
    <CardPress
      reach={CARD_PRESS_REACH.CARD}
      reachCard={CARD_PRESS_CARD.MARKED}
      corner={CARD_PRESS_CORNER.MENU}
      label={MESSAGE_QUOTE_WORDS.OPEN}
      onPress={onOpen}
    >
      {children}
    </CardPress>
  );
}

function QuoteAuthorNamed({
  name,
  at,
  onAuthor,
  onOpen,
}: {
  name: string;
  at: number;
  onAuthor: (() => void) | undefined;
  onOpen: () => void;
}): React.JSX.Element {
  const time = <Time at={at} look={TIME_LOOK.DAY} />;

  if (onAuthor === undefined) {
    return (
      <QuoteOpen onOpen={onOpen}>
        <QuoteNamed name={name} at={time} />
      </QuoteOpen>
    );
  }

  return (
    <QuoteNamed
      name={
        <TextButton aria-label={MESSAGE_QUOTE_WORDS.OPEN_AUTHOR(name)} onClick={onAuthor}>
          {name}
        </TextButton>
      }
      at={<QuoteOpen onOpen={onOpen}>{time}</QuoteOpen>}
    />
  );
}

export function MessageQuoteCard({
  face,
  name,
  at,
  source,
  words,
  onOpen,
  onAuthor,
  children,
}: {
  face: ReactNode;
  name: string;
  at: number;
  source: ReactNode;
  words: string;
  onOpen: () => void;
  onAuthor?: (() => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const id = useId();
  const [folded, setFolded] = useState(true);
  const [measured, clipped] = useClipped(words);

  return (
    <QuoteFrame quote="read">
      <QuoteHead
        face={face}
        named={<QuoteAuthorNamed name={name} at={at} onAuthor={onAuthor} onOpen={onOpen} />}
        source={source}
      />
      <div
        ref={measured}
        id={id}
        className="ui-message-quote-words min-w-0 data-[folded=true]:line-clamp-6"
        data-folded={folded}
      >
        {children}
      </div>
      {folded && !clipped ? null : (
        <WordsFold folded={folded} controls={id} onToggle={() => setFolded((was) => !was)} />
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
          named={<Skeleton width="8em" />}
          source={<Skeleton width="12em" />}
        />
        {SKELETON_LINES.map((width) => (
          <Skeleton key={width} width={width} />
        ))}
      </SkeletonRegion>
    </QuoteFrame>
  );
}
