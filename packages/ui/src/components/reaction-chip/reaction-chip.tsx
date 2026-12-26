import { Fragment, type ReactNode } from "react";
import { countText } from "../../number-text.js";
import { STATUS_TONE } from "../../status-tone.js";
import { Badge } from "../badge/badge.js";
import { CHIP_LOOK, CHIP_SIZE, Chip } from "../chip/chip.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import { GAP, Inline, LAYOUT_ELEMENT } from "../layout/layout.js";
import { Tooltip } from "../tooltip/hint.js";

const AND = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" });

type ListPart = { readonly item: number } | { readonly words: string };

function listParts(count: number): readonly ListPart[] {
  return AND.formatToParts(Array.from({ length: count }, (_, at) => String(at))).map((part) =>
    part.type === "element" ? { item: Number(part.value) } : { words: part.value },
  );
}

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
      {listParts(reactors.length).map((part, at) => (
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
      <span className="font-emoji" aria-hidden="true">
        {emoji}
      </span>
      <span className="tabular-nums" aria-hidden="true">
        {countText(count)}
      </span>
    </>
  );

  return (
    <li>
      <Tooltip label={label} card={card === undefined ? undefined : <ReactionCard words={card} />}>
        {onPress === undefined ? (
          <span className="flex" role="img" aria-label={label}>
            <Badge tone={reacted ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL}>{face}</Badge>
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
