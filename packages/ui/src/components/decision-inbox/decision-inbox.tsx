import type { ReactNode } from "react";
import { cn } from "../../cn.js";
import { throughNested } from "../choice-list/choice-list.js";
import {
  ROVING_ORIENTATION,
  ROVING_STOP,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";

export interface DecisionAnswer {
  readonly value: string;
  readonly label: ReactNode;
  readonly detail?: ReactNode;
  readonly note?: string | undefined;
}

export function DecisionActions({
  legend,
  answers,
  value,
  many = false,
  numbered = false,
  disabled = false,
  readOnly = false,
  onChange,
}: {
  legend: string;
  answers: readonly DecisionAnswer[];
  value: readonly string[];
  many?: boolean | undefined;
  numbered?: boolean | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onChange?: ((value: readonly string[]) => void) | undefined;
}): React.JSX.Element {
  const stacked = answers.some(({ detail }) => detail !== undefined);
  const leads = !many && !stacked && !readOnly && value.length === 0;

  const roving = useRovingKeys<HTMLDivElement>({
    orientation: ROVING_ORIENTATION.BOTH,
    stop: many ? ROVING_STOP.NONE : ROVING_STOP.CHOSEN,
    moveTo: (item) => {
      item.focus();
      const landed = item.dataset.value;

      if (!many && !readOnly && landed !== undefined) onChange?.([landed]);
    },
  });

  const decide = (answer: string) => {
    if (value.includes(answer)) onChange?.(value.filter((each) => each !== answer));
    else onChange?.(many ? [...value, answer] : [answer]);
  };

  const group = { role: many ? "group" : "radiogroup", "aria-label": legend };

  return (
    <div {...group} className="ui-di__actions" data-stacked={stacked || undefined} {...roving}>
      {answers.map((answer, at) => {
        const picked = value.includes(answer.value);
        const number = numbered && at < 9 ? String(at + 1) : undefined;

        const choice = { role: many ? "checkbox" : "radio", "aria-checked": picked };

        return (
          <button
            key={answer.value}
            type="button"
            {...choice}
            aria-disabled={readOnly || undefined}
            aria-keyshortcuts={number}
            data-value={answer.value}
            disabled={disabled}
            className={cn("ui-di__btn", (picked || (leads && at === 0)) && "ui-di__btn--primary")}
            onClick={(event) => {
              if (!readOnly && !throughNested(event)) decide(answer.value);
            }}
            {...rovingItem()}
          >
            <span className="ui-di__label">
              {picked ? <DoneIcon /> : null}
              <span>{answer.label}</span>
              {answer.note === undefined ? null : (
                <span className="ui-di__detail">{answer.note}</span>
              )}
              {number === undefined ? null : (
                <span className="ui-di__detail ui-di__key" aria-hidden="true">
                  {number}
                </span>
              )}
            </span>
            {answer.detail === undefined ? null : (
              <span className="ui-di__detail">{answer.detail}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function DecisionDone({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="ui-di__done" role="status">
      <DoneIcon />
      <span dir="auto">{children}</span>
    </span>
  );
}

export function DecisionState({
  clear = false,
  children,
}: {
  clear?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-di__state" data-clear={clear || undefined}>
      {clear ? <DoneIcon /> : <AlertIcon />}
      <span>{children}</span>
    </span>
  );
}

const AlertIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path
      d="M6.7 2.3a1.5 1.5 0 0 1 2.6 0l5.4 9.4A1.5 1.5 0 0 1 13.4 14H2.6a1.5 1.5 0 0 1-1.3-2.3Z"
      fill="currentColor"
    />
    <path d="M8 5.6v3.6" stroke="var(--ui-color-on-veil)" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="8" cy="11.4" r="0.85" fill="var(--ui-color-on-veil)" />
  </svg>
);

const DoneIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <circle cx="8" cy="8" r="7" fill="currentColor" />
    <path
      d="m5 8.2 2 2 4-4.2"
      fill="none"
      stroke="var(--ui-color-on-veil)"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
