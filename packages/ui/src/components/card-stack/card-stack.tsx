import { type ReactNode, useEffect, useRef } from "react";
import type { ShortcutKeys } from "../../shortcut-keys.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { PAGER_AXIS, PAGER_COUNT, Pager, type PagerStep } from "../pager/pager.js";
import { Tooltip } from "../tooltip/hint.js";
import { type CardFling, flingCardOut } from "./card-fling.js";

export { CARD_FLING, type CardFling } from "./card-fling.js";

const MOST_BEHIND = 2;

export const CARD_STACK_LOOK = {
  PAGE: "page",
  PHONE: "phone",
} as const;

export type CardStackLook = (typeof CARD_STACK_LOOK)[keyof typeof CARD_STACK_LOOK];

const CHOICE_INPUT = 'input:is([type="radio"], [type="checkbox"])';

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
  readonly keys?: ShortcutKeys | undefined;
  readonly primary?: boolean | undefined;
  readonly fling?: CardFling | undefined;
  readonly onAct: () => void;
}

export interface CardStackPlace {
  readonly at: number;
  readonly total: number;
  readonly within?: string | undefined;
}

function stackStepOf(event: KeyboardEvent): StackStep | undefined {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return undefined;

  if (event.shiftKey) return undefined;
  const target = event.target;

  const skipsFromChoice =
    event.key === "Escape" && target instanceof Element && target.matches(CHOICE_INPUT);

  if (!skipsFromChoice && target instanceof Element && target.closest(TYPED_INTO) !== null) {
    return undefined;
  }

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
    <Tooltip label={act.label} keys={act.keys}>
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
  holdsKeys,
  lead,
  look = CARD_STACK_LOOK.PAGE,
  children,
}: {
  label: string;
  cardKey: string;
  place: CardStackPlace | undefined;
  previous: PagerStep;
  next: PagerStep;
  acts: readonly CardStackAct[];
  holdsKeys: () => boolean;
  lead?: ReactNode;
  look?: CardStackLook | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const card = useRef<HTMLDivElement | null>(null);

  const behind =
    place === undefined ? 0 : Math.min(MOST_BEHIND, Math.max(0, place.total - place.at));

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
      data-look={look}
      aria-label={label}
      aria-roledescription="card stack"
    >
      {look === CARD_STACK_LOOK.PHONE ? null : (
        <div className="ui-card-stack-bar">
          <div className="ui-card-stack-lead">{lead}</div>
          <Pager
            axis={PAGER_AXIS.HORIZONTAL}
            place={place}
            count={PAGER_COUNT.BETWEEN}
            previous={previous}
            next={next}
          />
        </div>
      )}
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
