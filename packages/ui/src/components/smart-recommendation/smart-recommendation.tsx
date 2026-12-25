import { type KeyboardEvent, type ReactNode, useCallback, useRef, useState } from "react";
import { usePressAway } from "../anchored-popover/press-away.js";
import { ANNOUNCE, useAnnounce } from "../announcer/announcer.js";
import { ONE_LINE_END, OneLine } from "../one-line/one-line.js";
import {
  focusRovingStop,
  ROVING_STOP,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";

export const RECOMMENDATION_SIGNAL = {
  WEAK: 1,
  GOOD: 2,
  STRONG: 3,
} as const;

export type RecommendationSignal =
  (typeof RECOMMENDATION_SIGNAL)[keyof typeof RECOMMENDATION_SIGNAL];

export interface Recommendation {
  readonly id: string;
  readonly label: string;
  readonly reason: ReactNode;
  readonly signal: RecommendationSignal;
  readonly signalText: string;
  readonly acceptText: string;
  readonly disabled?: boolean | undefined;
}

const BARS = Object.values(RECOMMENDATION_SIGNAL);

export function SmartRecommendation({
  title,
  options,
  accepting,
  accepted,
  onAccept,
  onUndo,
  defaultOpen = true,
}: {
  title: string;
  options: readonly Recommendation[];
  accepting?: string | undefined;
  accepted?: string | undefined;
  onAccept: (option: Recommendation) => void;
  onUndo: (option: Recommendation) => void;
  defaultOpen?: boolean | undefined;
}): React.JSX.Element | null {
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState(defaultOpen);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const shown = accepted ?? accepting ?? chosen;

  const at = Math.max(
    0,
    options.findIndex((option) => option.id === shown),
  );

  const current = options[at];
  const done = current !== undefined && accepted === current.id;
  const busy = current !== undefined && !done && accepting === current.id;
  useAnnounce(ANNOUNCE.POLITE, done ? `${current.label} added` : "");

  usePressAway(menuRef, () => undefined, {
    onPressAway: menu ? () => setMenu(false) : undefined,
  });

  if (current === undefined) return null;

  const closeMenu = () => {
    setMenu(false);
    triggerRef.current?.focus();
  };

  return (
    <section className="ui-sr" aria-label={title} data-accepted={done || undefined}>
      <button
        type="button"
        className="ui-sr__head"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <SparkMark />
        <OneLine end={ONE_LINE_END.ELLIPSIS} className="ui-sr__title">
          {title}
        </OneLine>
        {at === 0 ? null : <span className="ui-sr__pill">Alternative</span>}
        <span className="ui-sr__chevron">
          <Icon d="m4.5 6.25 3.5 3.5 3.5-3.5" />
        </span>
      </button>
      <div className="ui-sr__body" data-open={open || undefined} inert={!open}>
        <p className="ui-sr__reason" key={current.id} dir="auto">
          {current.reason}
        </p>
      </div>

      <footer className="ui-sr__foot">
        <span className="ui-sr__signal">
          <span className="ui-sr__bars" data-level={current.signal} aria-hidden="true">
            <SignalBars signal={current.signal} />
          </span>
          {current.signalText}
        </span>

        <div className="ui-sr__actions">
          {options.length > 1 && !done ? (
            <div className="ui-sr__alt" ref={menuRef}>
              <button
                ref={triggerRef}
                type="button"
                className="ui-sr__btn ui-sr__btn--icon"
                aria-haspopup="menu"
                aria-expanded={menu}
                disabled={busy}
                onClick={() => setMenu((was) => !was)}
              >
                <Icon d="M5 12.5v-9M2.75 5.75 5 3.5l2.25 2.25M11 3.5v9M8.75 10.25 11 12.5l2.25-2.25" />
                Alternatives
              </button>
              {menu ? (
                <OptionsMenu
                  options={options}
                  at={at}
                  onChoose={(id) => {
                    setChosen(id);
                    setOpen(true);
                    closeMenu();
                  }}
                  onEscape={closeMenu}
                  onLeave={() => setMenu(false)}
                />
              ) : null}
            </div>
          ) : null}
          {done ? (
            <span className="ui-sr__done">
              <Icon d="m3.5 8.5 3 3 6-7" />
              <OneLine end={ONE_LINE_END.ELLIPSIS} className="ui-sr__done-text">
                {`${current.label} added`}
              </OneLine>
            </span>
          ) : null}
          <button
            key="act"
            type="button"
            className={done ? "ui-sr__btn ui-sr__btn--icon" : "ui-sr__btn ui-sr__btn--primary"}
            aria-description={current.label}
            aria-busy={busy || undefined}
            aria-disabled={busy || undefined}
            disabled={!done && current.disabled === true}
            onClick={() => {
              if (busy) return;
              setMenu(false);

              if (done) {
                onUndo(current);

                return;
              }

              setChosen(current.id);
              onAccept(current);
            }}
          >
            {done ? (
              <>
                <Icon d="M3.5 6.5h6.25a2.75 2.75 0 0 1 0 5.5H8M5.75 4.25 3.5 6.5l2.25 2.25" />
                Undo
              </>
            ) : (
              current.acceptText
            )}
          </button>
        </div>
      </footer>
    </section>
  );
}

function OptionsMenu({
  options,
  at,
  onChoose,
  onEscape,
  onLeave,
}: {
  options: readonly Recommendation[];
  at: number;
  onChoose: (id: string) => void;
  onEscape: () => void;
  onLeave: () => void;
}): React.JSX.Element {
  const {
    onKeyDown: rove,
    ref,
    ...roving
  } = useRovingKeys<HTMLDivElement>({
    stop: ROVING_STOP.CHOSEN,
  });

  const arrive = useCallback(
    (menu: HTMLDivElement | null) => {
      const leave = ref(menu);

      if (menu !== null) focusRovingStop(menu);

      return leave;
    },
    [ref],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      onLeave();

      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onEscape();

      return;
    }

    rove(event);
  };

  return (
    <div {...roving} ref={arrive} className="ui-sr__menu" role="menu" onKeyDown={onKeyDown}>
      {options.map((option, index) => (
        <button
          key={option.id}
          {...rovingItem()}
          type="button"
          role="menuitemradio"
          aria-checked={index === at}
          className="ui-sr__option"
          onClick={() => onChoose(option.id)}
        >
          <span className="ui-sr__option-label">
            <OneLine end={ONE_LINE_END.ELLIPSIS} className="ui-sr__option-name">
              {option.label}
            </OneLine>
            {index === 0 ? <span className="ui-sr__tag">Recommended</span> : null}
          </span>
          <span
            className="ui-sr__mini"
            role="img"
            data-level={option.signal}
            aria-label={option.signalText}
          >
            <SignalBars signal={option.signal} />
          </span>
        </button>
      ))}
    </div>
  );
}

function SignalBars({ signal }: { signal: RecommendationSignal }): React.JSX.Element {
  return (
    <>
      {BARS.map((bar) => (
        <span key={bar} data-on={signal >= bar || undefined} />
      ))}
    </>
  );
}

function SparkMark(): React.JSX.Element {
  return (
    <svg className="ui-sr__mark" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6.5 2.2c.2 0 .36.14.4.33.53 2.6 1.4 3.48 4 4.02a.4.4 0 0 1 0 .79c-2.6.53-3.47 1.4-4 4a.4.4 0 0 1-.8 0c-.53-2.6-1.4-3.47-4-4a.4.4 0 0 1 0-.79c2.6-.54 3.47-1.42 4-4.02a.4.4 0 0 1 .4-.33Z" />
      <path d="M12 9.6c.12 0 .22.08.25.2.28 1.3.72 1.75 2.03 2.03a.25.25 0 0 1 0 .49c-1.31.28-1.75.72-2.03 2.03a.25.25 0 0 1-.5 0c-.28-1.31-.72-1.75-2.03-2.03a.25.25 0 0 1 0-.49c1.31-.28 1.75-.73 2.03-2.03a.25.25 0 0 1 .25-.2Z" />
    </svg>
  );
}

function Icon({ d }: { d: string }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
