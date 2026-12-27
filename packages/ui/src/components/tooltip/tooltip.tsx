import {
  createContext,
  type PointerEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { ReplayWords } from "../../session-replay-marks.js";
import { HoverCard, HoverCardContent } from "../../shadcn/hover-card.js";
import { Tooltip, TooltipContent } from "../../shadcn/tooltip.js";
import { INLINE_REF_FIT, InlineRefFitScope } from "../inline-ref/inline-ref-fit.js";

const CARD_CHOICE = "button, a[href]";

const CardChoiceContext = createContext<(() => void) | undefined>(undefined);

export function useCardChoice(): (() => void) | undefined {
  return useContext(CardChoiceContext);
}

const HINT_COLLISION = { side: "flip", align: "shift", fallbackAxisSide: "none" } as const;

const BESIDE_COLLISION = { ...HINT_COLLISION, fallbackAxisSide: "end" } as const;

export const TOOLTIP_SIDE = {
  ABOVE: "top",
  BELOW: "bottom",
} as const;

export type TooltipSide = (typeof TOOLTIP_SIDE)[keyof typeof TOOLTIP_SIDE];

export const TOOLTIP_CHORD =
  "ui-tooltip-chord -my-1 -me-1 h-4 min-w-4 rounded-(--ui-space-4) bg-tooltip-edge shadow-none [--ui-kbd-ink:var(--ui-color-tooltip-chord)]";

interface TooltipBase {
  id: string;
  anchor: HTMLElement;
  leaving?: boolean | undefined;
  ref?: ((element: HTMLElement | null) => void) | undefined;
}

function hintMarks(base: TooltipBase) {
  return {
    id: base.id,
    ref: base.ref,
    "data-leaving": base.leaving === true ? "" : undefined,
    inert: base.leaving === true,
  } as const;
}

export function TooltipPill({
  label,
  shortcut,
  fixedCopy = false,
  instant = false,
  side = TOOLTIP_SIDE.BELOW,
  onHover,
  ...base
}: TooltipBase & {
  label: string;
  shortcut?: ReactNode;
  fixedCopy?: boolean | undefined;
  instant?: boolean | undefined;
  side?: TooltipSide | undefined;
  onHover?: ((over: boolean) => void) | undefined;
}): React.JSX.Element {
  const told = useRef<Event | undefined>(undefined);

  const hover = (over: boolean, event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || event.nativeEvent === told.current) return;
    told.current = event.nativeEvent;
    onHover?.(over);
  };

  return (
    <Tooltip open>
      <TooltipContent
        anchor={base.anchor}
        side={side}
        collisionAvoidance={HINT_COLLISION}
        role="tooltip"
        data-instant={instant ? "" : undefined}
        {...hintMarks(base)}
        onPointerEnter={(event) => hover(true, event)}
        onPointerLeave={(event) => hover(false, event)}
      >
        <span className="[text-box:trim-both_cap_alphabetic]" dir="auto">
          <ReplayWords masked={!fixedCopy}>{label}</ReplayWords>
        </span>
        {shortcut}
      </TooltipContent>
    </Tooltip>
  );
}

export interface CardBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export function TooltipCard({
  beside = false,
  at,
  onHover,
  onPress,
  onChoice,
  children,
  ...base
}: TooltipBase & {
  beside?: boolean;
  at?: (() => CardBox | undefined) | undefined;
  onHover?: (over: boolean) => void;
  onPress?: () => void;
  onChoice?: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const told = useRef<Event | undefined>(undefined);
  const { anchor } = base;
  const latestAt = useRef(at);
  useLayoutEffect(() => {
    latestAt.current = at;
  });
  const boxed = at !== undefined;

  const hung = useMemo(
    () =>
      !boxed
        ? anchor
        : {
            contextElement: anchor,
            getBoundingClientRect: () => {
              const box = latestAt.current?.();

              return box === undefined
                ? anchor.getBoundingClientRect()
                : new DOMRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
            },
          },
    [anchor, boxed],
  );

  const hover = (over: boolean, event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || event.nativeEvent === told.current) return;
    told.current = event.nativeEvent;
    onHover?.(over);
  };

  return (
    <HoverCard open>
      <HoverCardContent
        anchor={hung}
        side={beside ? "inline-end" : "bottom"}
        collisionAvoidance={beside ? BESIDE_COLLISION : HINT_COLLISION}
        role="tooltip"
        {...hintMarks(base)}
        onPointerEnter={(event) => hover(true, event)}
        onPointerLeave={(event) => hover(false, event)}
        onPointerDown={(event) => {
          event.stopPropagation();
          onPress?.();
        }}
        onClick={(event) => {
          event.stopPropagation();

          if (event.target instanceof Element && event.target.closest(CARD_CHOICE) !== null) {
            onChoice?.();
          }
        }}
      >
        <CardChoiceContext.Provider value={onChoice}>
          <InlineRefFitScope fit={INLINE_REF_FIT.LINE}>{children}</InlineRefFitScope>
        </CardChoiceContext.Provider>
      </HoverCardContent>
    </HoverCard>
  );
}
