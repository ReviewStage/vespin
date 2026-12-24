import { formatCompact } from "@repo/features/number-format";
import { andListParts } from "@repo/features/words";
import { type ComponentPropsWithRef, Fragment, type ReactNode, useState } from "react";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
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

function Digit({ digit, rolls }: { digit: string; rolls: boolean }): React.JSX.Element {
  const [rolled] = useState(rolls);

  return (
    <span className="ui-rb__digit" data-roll={rolled ? "" : undefined}>
      {digit}
    </span>
  );
}

function Count({ value }: { value: number }): React.JSX.Element {
  const text = formatCompact(value);
  const [shown, setShown] = useState({ text, changed: false });

  if (text !== shown.text) setShown({ text, changed: true });

  return (
    <span className="ui-rb__count" aria-hidden="true">
      <span className="ui-rb__digits">
        {[...text].map((digit, i) => (
          <Digit key={`${text.length - i}-${digit}`} digit={digit} rolls={shown.changed} />
        ))}
      </span>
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
