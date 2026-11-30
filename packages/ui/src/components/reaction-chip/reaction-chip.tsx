import { formatCount } from "@repo/features/number-format";
import type { ReactNode } from "react";
import { Badge } from "../badge/badge.js";
import { CHIP_LOOK, CHIP_SIZE, Chip } from "../chip/chip.js";
import { HoverCard } from "../hover-card/hover-card.js";
import { GAP, Inline, LAYOUT_ELEMENT } from "../layout/layout.js";
import { Tooltip } from "../tooltip/hint.js";

/**
 * reaction-chip.tsx -- the reactions something wears, under its words: each its emoji and how many gave it, lit where the reader did, a press that gives the reader's own or takes it back.
 *
 * A reaction is a compact chip (`CHIP_LOOK.REACTION`): on the chip's
 * face at rest, in a soft accent tint, outline, and words where the reader gave it (`aria-pressed`), as a
 * pull request's and a Manager chat's reactions both stand. Its emoji and
 * count are drawn alone, and what it says to a reader and in its tooltip
 * is its caller's words (`label`), who gave it. Where its caller says who
 * gave it apart from what they did (`card`), resting on it hangs a card in
 * the pill's place, as Slack's does: the emoji large, then who gave it, the
 * reader as "You", and what they did ("reacted with :tada:"). One that may not be pressed
 * is a `Badge` in the same box, lit where it is the reader's. A busy one,
 * whose change is out, pulses until it is answered (`Chip`'s `busy`).
 *
 * The chips stand in one row of their own (`ReactionRow`), a list named
 * Reactions, each chip its item; a control the row ends in, such as Add
 * reaction, stands in an item of its own beside them.
 */

/** What a reaction row is named, to a reader. */
const REACTIONS_WORDS = "Reactions";

/** A reaction's card: its emoji large over its words, each centered, as Slack's card stands them. */
const CARD = "ui-reaction-card flex flex-col items-center gap-1 text-center";
const CARD_EMOJI = "ui-reaction-card-emoji text-reaction-card";
const CARD_WORDS = "ui-reaction-card-words m-0 text-caption wrap-anywhere";
const CARD_WHO = "font-label text-foreground";
const CARD_WHAT = "text-muted-foreground";

/** What a reaction's card says under its emoji: who gave it, the reader as "You", and what they did. */
export interface ReactionCardWords {
  /** Who gave it: "You, Ada Lovelace, and 2 others". */
  readonly who: string;
  /** What they did: "reacted with :tada:". */
  readonly what: string;
}

export interface ReactionChipProps {
  /** The reaction's emoji, drawn alone. */
  emoji: string;
  /** How many gave it. */
  count: number;
  /** Who gave it, in words, said to a reader and in its tooltip: "You and Release manager reacted with thumbs up". */
  label: string;
  /** Whether the reader gave it, which lights it. */
  reacted: boolean;
  /** Who gave it apart from what they did, which a card says in the tooltip's place; the tooltip alone where absent. */
  card?: ReactionCardWords | undefined;
  /** Gives the reader's own or takes it back; none where it may not be pressed. */
  onPress?: (() => void) | undefined;
  /** Whether its change is out, which it pulses for. */
  busy?: boolean | undefined;
  /** Whether it waits on another change before it may be pressed. */
  disabled?: boolean | undefined;
}

/** A reaction's card: its emoji large, then who gave it and what they did. */
function ReactionCard({
  emoji,
  words,
}: {
  emoji: string;
  words: ReactionCardWords;
}): React.JSX.Element {
  return (
    <HoverCard data-reaction-card="">
      <div className={CARD}>
        <span className={CARD_EMOJI} aria-hidden="true">
          {emoji}
        </span>
        <p className={CARD_WORDS}>
          <span className={CARD_WHO}>{words.who}</span>{" "}
          <span className={CARD_WHAT}>{words.what}</span>
        </p>
      </div>
    </HoverCard>
  );
}

/** One reaction, an item of its `ReactionRow`: a press where it may be changed, a badge where it may not. */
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
      <span aria-hidden="true">{emoji}</span>
      <span className="tabular-nums" aria-hidden="true">
        {formatCount(count)}
      </span>
    </>
  );

  return (
    <li>
      <Tooltip
        label={label}
        card={card === undefined ? undefined : <ReactionCard emoji={emoji} words={card} />}
      >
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

/** The row a thing's reactions stand in, under its words: a list named Reactions of `ReactionChip`s, and any control it ends in, each in an item of its own. */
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
