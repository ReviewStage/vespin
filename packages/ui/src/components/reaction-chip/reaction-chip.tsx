import { formatCount } from "@repo/features/number-format";
import { andListParts } from "@repo/features/words";
import { Fragment, type ReactNode, useState } from "react";
import { Badge } from "../badge/badge.js";
import { CHIP_LOOK, CHIP_SIZE, Chip } from "../chip/chip.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import { GAP, Inline, LAYOUT_ELEMENT } from "../layout/layout.js";
import { RollingNumber } from "../rolling-number/rolling-number.js";
import { Tooltip } from "../tooltip/hint.js";

const REACTIONS_WORDS = "Reactions";

export interface ReactionCardWords {
  readonly who: string;
  readonly what: string;
  readonly reactors?: readonly ReactNode[] | undefined;
}

export interface ReactionChipProps {
  emoji: string;
  count: number;
  label: string;
  reacted: boolean;
  card?: ReactionCardWords | undefined;
  onPress?: (() => void) | undefined;
  busy?: boolean | undefined;
  disabled?: boolean | undefined;
}

function ReactorWords({ reactors }: { reactors: readonly ReactNode[] }): React.JSX.Element {
  return (
    <>
      {andListParts(reactors.length).map((part, at) => (
        <Fragment key={at}>{"words" in part ? part.words : reactors[part.item]}</Fragment>
      ))}
    </>
  );
}

function ReactionCard({ words }: { words: ReactionCardWords }): React.JSX.Element {
  const { reactors } = words;

  return (
    <HoverCard data-reaction-card="">
      <HoverCardHead
        name={
          reactors === undefined || reactors.length === 0 ? (
            words.who
          ) : (
            <ReactorWords reactors={reactors} />
          )
        }
        sub={<span>{words.what}</span>}
      />
    </HoverCard>
  );
}

function ReactionEmoji({ emoji, reacted }: { emoji: string; reacted: boolean }): React.JSX.Element {
  const [shown, setShown] = useState({ reacted, turn: 0 });

  if (reacted !== shown.reacted) setShown({ reacted, turn: shown.turn + 1 });

  return (
    <span
      key={shown.turn}
      className="ui-reaction-emoji inline-block font-emoji"
      data-pop={shown.turn > 0 ? "" : undefined}
      aria-hidden="true"
    >
      {emoji}
    </span>
  );
}

export function ReactionChip({
  emoji,
  count,
  label,
  reacted,
  card,
  onPress,
  busy = false,
  disabled = false,
}: ReactionChipProps): React.JSX.Element {
  const face = (
    <>
      <ReactionEmoji emoji={emoji} reacted={reacted} />
      <span aria-hidden="true">
        <RollingNumber value={count} text={formatCount(count)} />
      </span>
    </>
  );

  return (
    <li>
      <Tooltip label={label} card={card === undefined ? undefined : <ReactionCard words={card} />}>
        {onPress === undefined ? (
          <span className="flex" role="img" aria-label={label}>
            <Badge lit={reacted}>{face}</Badge>
          </span>
        ) : (
          <Chip
            look={CHIP_LOOK.REACTION}
            size={CHIP_SIZE.COMPACT}
            aria-label={label}
            aria-pressed={reacted}
            busy={busy}
            disabled={disabled}
            onClick={onPress}
          >
            {face}
          </Chip>
        )}
      </Tooltip>
    </li>
  );
}

export function ReactionRow({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Inline
      as={LAYOUT_ELEMENT.UL}
      gap={GAP.TIGHT}
      className="ui-reactions"
      aria-label={REACTIONS_WORDS}
    >
      {children}
    </Inline>
  );
}
