import type { KeyedCommand } from "@repo/settings/shortcuts";
import { type ReactNode, useEffect, useRef } from "react";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { PAGER_AXIS, Pager, type PagerStep } from "../pager/pager.js";
import { PROGRESS_SIZE, PROGRESS_WIDTH, Progress } from "../progress/progress.js";
import { Tooltip } from "../tooltip/hint.js";
import { CARD_FLING, type CardFling, flingCardOut, useCardFling } from "./use-card-fling.js";

export { CARD_FLING, type CardFling } from "./use-card-fling.js";

const MOST_BEHIND = 2;

const TYPED_INTO = 'input, textarea, select, [contenteditable="true"], [role="textbox"]';

const STACK_STEP = {
  PREVIOUS: "previous",
  NEXT: "next",
} as const;

type StackStep = (typeof STACK_STEP)[keyof typeof STACK_STEP];

const STACK_KEYS: ReadonlyMap<string, StackStep> = new Map([
  ["ArrowLeft", STACK_STEP.PREVIOUS],
  ["ArrowRight", STACK_STEP.NEXT],
  ["Escape", STACK_STEP.NEXT],
]);

export interface CardStackAct {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly command?: KeyedCommand | undefined;
  readonly primary?: boolean | undefined;
  readonly fling?: CardFling | undefined;
  readonly onAct: () => void;
}

export interface CardStackPlace {
  readonly at: number;
  readonly total: number;
  readonly settled: number;
  readonly whole: number;
}

export interface CardStackFlings {
  readonly [CARD_FLING.BACK]: { readonly label: string; readonly onFling: () => void };
  readonly [CARD_FLING.ON]: { readonly label: string; readonly onFling: () => void };
}

function stackStepOf(event: KeyboardEvent): StackStep | undefined {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return undefined;

  if (event.shiftKey) return undefined;
  const target = event.target;

  if (target instanceof Element && target.closest(TYPED_INTO) !== null) return undefined;

  return STACK_KEYS.get(event.key);
}

function useStackKeys(
  holdsKeys: () => boolean,
  steps: Readonly<Record<StackStep, PagerStep>>,
): void {
  const latest = useRef({ steps, holdsKeys });
  latest.current = { steps, holdsKeys };

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const stepping = stackStepOf(event);

      if (stepping === undefined || !latest.current.holdsKeys()) return;
      const step = latest.current.steps[stepping].onStep;

      if (step === undefined) return;
      event.preventDefault();
      step();
    };

    window.addEventListener("keydown", press);

    return () => window.removeEventListener("keydown", press);
  }, []);
}

function StackAct({
  act,
  card,
}: {
  act: CardStackAct;
  card: React.RefObject<HTMLDivElement | null>;
}): React.JSX.Element {
  const press = () => {
    const { fling } = act;

    if (fling === undefined) act.onAct();
    else flingCardOut(card.current, fling, act.onAct);
  };

  return (
    <Tooltip label={act.label} command={act.command}>
      <Button
        variant={act.primary === true ? BUTTON_VARIANT.PRIMARY : BUTTON_VARIANT.OUTLINE}
        icon={act.icon}
        onClick={press}
      >
        {act.label}
      </Button>
    </Tooltip>
  );
}

export function CardStack({
  label,
  cardKey,
  place,
  previous,
  next,
  acts,
  flings,
  holdsKeys,
  lead,
  children,
}: {
  label: string;
  cardKey: string;
  place: CardStackPlace;
  previous: PagerStep;
  next: PagerStep;
  acts: readonly CardStackAct[];
  flings: CardStackFlings;
  holdsKeys: () => boolean;
  lead?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const card = useRef<HTMLDivElement | null>(null);
  const behind = Math.min(MOST_BEHIND, Math.max(0, place.total - place.at));
  const flingsHeld = useRef(flings);
  flingsHeld.current = flings;

  useCardFling({
    enabled: true,
    card,
    cardKey,
    onFling: (fling) => flingsHeld.current[fling].onFling,
  });

  const stack = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const scroller = stack.current;

    if (scroller !== null && cardKey !== "") scroller.scrollTop = 0;
  }, [cardKey]);

  useStackKeys(holdsKeys, { previous, next });

  return (
    <section
      ref={stack}
      className="ui-card-stack"
      aria-label={label}
      aria-roledescription="card stack"
    >
      {lead === undefined ? null : <div className="ui-card-stack-lead">{lead}</div>}
      <div className="ui-card-stack-bar">
        <span className="ui-card-stack-meter">
          <Progress
            value={place.whole === 0 ? 100 : (place.settled / place.whole) * 100}
            label={`${String(place.settled)} of ${String(place.whole)} handled`}
            size={PROGRESS_SIZE.THIN}
            width={PROGRESS_WIDTH.FILL}
          />
        </span>
        <Pager
          axis={PAGER_AXIS.HORIZONTAL}
          place={{ at: place.at, total: place.total }}
          previous={previous}
          next={next}
        />
      </div>
      <div className="ui-card-stack-deck" data-behind={String(behind)}>
        {Array.from({ length: behind }, (_, index) => (
          <span
            key={String(index + 1)}
            className="ui-card-stack-behind"
            data-depth={String(index + 1)}
            aria-hidden="true"
          />
        ))}
        <div key={cardKey} ref={card} className="ui-card-stack-card">
          <span className="ui-card-stack-hint" data-side={CARD_FLING.BACK} aria-hidden="true">
            {flings[CARD_FLING.BACK].label}
          </span>
          <span className="ui-card-stack-hint" data-side={CARD_FLING.ON} aria-hidden="true">
            {flings[CARD_FLING.ON].label}
          </span>
          {children}
        </div>
      </div>
      <div className="ui-card-stack-acts">
        {acts.map((act) => (
          <StackAct key={act.label} act={act} card={card} />
        ))}
      </div>
    </section>
  );
}
