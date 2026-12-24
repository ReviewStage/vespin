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
      <div className="ui-sr__card">
        <button
          type="button"
          className="ui-sr__head"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        >
          <SparkIcon />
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
                className="ui-sr__btn"
                aria-haspopup="menu"
                aria-expanded={menu}
                disabled={busy}
                onClick={() => setMenu((was) => !was)}
              >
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
              <Icon d="m3.5 8.5 3 3 6-7" size={14} />
              <OneLine end={ONE_LINE_END.ELLIPSIS} className="ui-sr__done-text">
                {`${current.label} added`}
              </OneLine>
            </span>
          ) : null}
          <button
            key="act"
            type="button"
            className={done ? "ui-sr__btn" : "ui-sr__btn ui-sr__btn--primary"}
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
            {done ? "Undo" : current.acceptText}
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

function SparkIcon(): React.JSX.Element {
  return (
    <svg
      className="ui-sr__spark"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V8" />
      <path d="M12.5 1.5v4M10.5 3.5h4" />
    </svg>
  );
}

function Icon({ d, size = 16 }: { d: string; size?: number }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
