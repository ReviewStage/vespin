import { type ComponentPropsWithRef, Fragment, type ReactNode, useState } from "react";
import { compactText } from "../../number-text.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import { RollingNumber } from "../rolling-number/rolling-number.js";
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

const COMPACT_FROM = 1000;

function Count({ value }: { value: number }): React.JSX.Element {
  return (
    <span className="tabular-nums" aria-hidden="true">
      {value < COMPACT_FROM ? <RollingNumber value={value} countsIn={false} /> : compactText(value)}
    </span>
  );
}

export interface ReactionButtonProps
  extends Omit<ComponentPropsWithRef<"button">, "children" | "className" | "style" | "type"> {
  icon: ReactNode;
  label: string;
}

export function ReactionButton({ icon, label, ...button }: ReactionButtonProps): React.JSX.Element {
  return (
    <button type="button" {...button} className="ui-rb__btn" aria-label={label}>
      <span className="ui-rb__icon">{icon}</span>
    </button>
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
  const [popped, setPopped] = useState(0);

  const face = (
    <>
      <span
        key={popped}
        className="ui-rb__icon font-emoji"
        data-pop={popped > 0 ? "" : undefined}
        aria-hidden="true"
      >
        {emoji}
      </span>
      <Count value={count} />
    </>
  );

  return (
    <Tooltip label={label} card={card === undefined ? undefined : <ReactionCard words={card} />}>
      {onPress === undefined ? (
        <span
          className="ui-rb__btn"
          role="img"
          aria-label={label}
          data-reacted={reacted ? "" : undefined}
        >
          {face}
        </span>
      ) : (
        <button
          type="button"
          className="ui-rb__btn"
          aria-pressed={reacted}
          aria-label={label}
          aria-busy={busy ? true : undefined}
          disabled={disabled}
          onClick={() => {
            setPopped(popped + 1);
            onPress();
          }}
        >
          {face}
        </button>
      )}
    </Tooltip>
  );
}

export function ReactionRow({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a message's reactions are presses on it, not a form's fields, so they are no `<fieldset>`.
    <div className="ui-rb" role="group" aria-label={REACTIONS_WORDS}>
      {children}
    </div>
  );
}
