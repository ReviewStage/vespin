import { MOTION_DELAY_MS } from "@repo/brand";
import {
  cloneElement,
  type FocusEventHandler,
  type PointerEventHandler,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../cn.js";
import { hintedControlOf, stand, takeDownOver, unstand } from "../components/tooltip/standing.js";
import { isComposingKey } from "../composing-key.js";

type Side = "bottom" | "top" | "right" | "left";

type Align = "start" | "center" | "end";

export interface AnchorBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface HoverCardDoor {
  readonly show: () => void;
  readonly hide: () => void;
  readonly settle: () => void;
  readonly close: () => void;
}

interface TriggerProps {
  readonly onPointerEnter?: PointerEventHandler<HTMLElement> | undefined;
  readonly onPointerLeave?: PointerEventHandler<HTMLElement> | undefined;
  readonly onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  readonly onFocus?: FocusEventHandler<HTMLElement> | undefined;
  readonly onBlur?: FocusEventHandler<HTMLElement> | undefined;
}

export interface HoverCardProps {
  id?: string;
  content: ReactNode;
  children: ReactElement<TriggerProps>;
  trigger: RefObject<HTMLElement | null>;
  region?: RefObject<HTMLElement | null> | undefined;
  at?: (() => AnchorBox | undefined) | undefined;
  door?: RefObject<HoverCardDoor | null>;
  side?: Side;
  align?: Align;
  offset?: number;
  openDelay?: number;
  closeDelay?: number;
  width?: number | string;
  disabled?: boolean;
  className?: string;
}

const CHOICE = "button, a[href]";

export function HoverCard({
  id,
  content,
  children,
  trigger,
  region,
  at,
  door,
  side = "bottom",
  align = "start",
  offset = 8,
  openDelay = MOTION_DELAY_MS.CARD_OPEN,
  closeDelay = MOTION_DELAY_MS.CARD_CLOSE,
  width,
  disabled = false,
  className,
}: HoverCardProps): React.JSX.Element {
  const card = useRef<HTMLDivElement | null>(null);
  const timer = useRef(0);
  const corridor = useRef<readonly Point[] | null>(null);
  const blocked = useRef(false);
  const [shown, setShown] = useState(false);
  const empty = content === null || content === undefined || content === "";
  const open = !disabled && !empty && shown;
  const isOpen = useRef(open);
  isOpen.current = open;

  const change = (v: boolean) => {
    window.clearTimeout(timer.current);
    corridor.current = null;
    setShown(v);
  };

  const show = () => {
    window.clearTimeout(timer.current);

    if (disabled || empty || blocked.current || isOpen.current) return;
    timer.current = window.setTimeout(() => {
      const el = trigger.current;

      if (el !== null && getComputedStyle(el).visibility !== "hidden") change(true);
    }, openDelay);
  };

  const hide = () => {
    window.clearTimeout(timer.current);

    if (!isOpen.current) return;
    timer.current = window.setTimeout(() => change(false), closeDelay);
  };

  const stay = () => {
    window.clearTimeout(timer.current);
    corridor.current = null;
  };

  const holds = (node: EventTarget | null) => {
    let on = node instanceof Node ? node : undefined;

    while (on !== undefined) {
      if (card.current?.contains(on) === true) return true;

      if ((region?.current ?? trigger.current)?.contains(on) === true) return true;
      on = hintedControlOf(on);
    }

    return false;
  };

  const leave = (
    e: Pick<PointerEvent, "pointerType" | "relatedTarget" | "clientX" | "clientY">,
    fromTrigger: boolean,
  ) => {
    blocked.current = false;

    if (e.pointerType === "touch") return;

    if (!isOpen.current) {
      window.clearTimeout(timer.current);

      return;
    }

    if (holds(e.relatedTarget)) {
      stay();

      return;
    }

    const r = card.current?.getBoundingClientRect();
    corridor.current = null;

    if (fromTrigger && r !== undefined) {
      const path = hull([
        { x: e.clientX, y: e.clientY },
        { x: r.left, y: r.top },
        { x: r.right, y: r.top },
        { x: r.right, y: r.bottom },
        { x: r.left, y: r.bottom },
      ]);

      if (inHull(path, e.clientX, e.clientY)) {
        window.clearTimeout(timer.current);
        corridor.current = path;

        return;
      }
    }

    hide();
  };

  const latest = useRef({ change, show, hide, stay, holds, leave, at });
  useLayoutEffect(() => {
    latest.current = { change, show, hide, stay, holds, leave, at };
  });

  useLayoutEffect(() => {
    if (door === undefined) return undefined;
    door.current = {
      show: () => latest.current.show(),
      hide: () => latest.current.hide(),
      settle: () => {
        if (!isOpen.current) window.clearTimeout(timer.current);
      },
      close: () => latest.current.change(false),
    };

    return () => {
      door.current = null;
    };
  }, [door]);

  useEffect(() => {
    if (disabled || empty) latest.current.change(false);
  }, [disabled, empty]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    const el = card.current;
    const anchor = trigger.current;

    if (!open || el === null || anchor === null) return undefined;
    const row = region?.current ?? undefined;

    const own = {
      anchor,
      region: row,
      hide: () => latest.current.change(false),
      holds: (node: Node) => el.contains(node),
    };

    stand(own);

    const update = () => {
      const beside = row ?? anchor;
      place(el, latest.current.at?.() ?? beside.getBoundingClientRect(), beside, {
        side,
        align,
        gap: offset,
      });
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const ro = new ResizeObserver(update);
    ro.observe(el);

    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      ro.disconnect();
      takeDownOver(own);
      unstand(own);
    };
  }, [open, trigger, region, side, align, offset]);

  useEffect(() => {
    if (!open) return undefined;

    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isComposingKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      blocked.current = true;
      const back = card.current?.contains(document.activeElement) === true;
      latest.current.change(false);

      if (back) trigger.current?.focus({ preventScroll: true });
    };

    const move = (e: PointerEvent) => {
      const c = corridor.current;

      if (c === null || e.pointerType === "touch") return;

      if (!inHull(c, e.clientX, e.clientY)) {
        corridor.current = null;
        latest.current.hide();
      }
    };

    const down = (e: PointerEvent) => {
      if (!latest.current.holds(e.target)) latest.current.change(false);
    };

    window.addEventListener("keydown", key, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down, true);

    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down, true);
    };
  }, [open, trigger]);

  useEffect(() => {
    const row = region?.current;

    if (!open || row === null || row === undefined) return undefined;
    const out = (e: PointerEvent) => latest.current.leave(e, true);
    const back = () => latest.current.stay();

    const down = () => {
      blocked.current = true;
      latest.current.change(false);
    };

    row.addEventListener("pointerleave", out);
    row.addEventListener("pointerenter", back);
    row.addEventListener("pointerdown", down);

    return () => {
      row.removeEventListener("pointerleave", out);
      row.removeEventListener("pointerenter", back);
      row.removeEventListener("pointerdown", down);
    };
  }, [open, region]);

  const own = children.props;

  const wrap =
    <E extends SyntheticEvent>(theirs: ((e: E) => void) | undefined, mine: (e: E) => void) =>
    (e: E) => {
      theirs?.(e);

      if (!e.defaultPrevented) mine(e);
    };

  const trig = cloneElement(children, {
    onPointerEnter: wrap(own.onPointerEnter, (e) => {
      if (e.pointerType === "touch") return;

      if (isOpen.current) stay();
      else show();
    }),
    onPointerLeave: wrap(own.onPointerLeave, (e) => leave(e, true)),
    onPointerDown: wrap(own.onPointerDown, () => {
      blocked.current = true;
      change(false);
    }),
    onFocus: wrap(own.onFocus, (e) => {
      if (e.target === e.currentTarget && document.documentElement.dataset.keyboard === "true")
        show();
    }),
    onBlur: wrap(own.onBlur, (e) => {
      blocked.current = false;

      if (card.current?.contains(e.relatedTarget) === true) return;
      change(false);
    }),
  });

  return (
    <>
      {trig}
      {open
        ? createPortal(
            // biome-ignore lint/a11y/useKeyWithClickEvents: a key pressed on a button or link the card holds arrives here as its click.
            <div
              ref={card}
              id={id}
              role="tooltip"
              className={cn("ui-hvc", className)}
              data-side={side}
              data-align={align}
              style={width === undefined ? undefined : { width }}
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch") stay();
              }}
              onPointerLeave={(e) => leave(e.nativeEvent, false)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();

                if (e.target instanceof Element && e.target.closest(CHOICE) !== null) change(false);
              }}
              onBlur={(e) => {
                if (!holds(e.relatedTarget)) change(false);
              }}
            >
              {content}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function chain(points: readonly Point[]): readonly Point[] {
  const line: Point[] = [];

  for (const q of points) {
    for (let a = line.at(-2), b = line.at(-1); a && b && cross(a, b, q) <= 0; ) {
      line.pop();
      a = line.at(-2);
      b = line.at(-1);
    }

    line.push(q);
  }

  return line.slice(0, -1);
}

function hull(points: readonly Point[]): readonly Point[] {
  const p = points.toSorted((a, b) => a.x - b.x || a.y - b.y);

  return [...chain(p), ...chain(p.toReversed())];
}

function inHull(poly: readonly Point[], x: number, y: number): boolean {
  if (poly.length < 3) return false;

  return poly.every((a, i) => {
    const b = poly[(i + 1) % poly.length] ?? a;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;

    return cross(a, b, { x, y }) / len >= -4;
  });
}

const FLIP = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;

const FLIP_ALIGN = { start: "end", center: "center", end: "start" } as const;

function place(
  el: HTMLElement,
  r: AnchorBox,
  trigger: HTMLElement,
  { side, align, gap }: { readonly side: Side; readonly align: Align; readonly gap: number },
): void {
  const pad = 8;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  el.style.maxHeight = "";
  const w = el.offsetWidth;
  const h = el.offsetHeight;

  const room = {
    bottom: vh - r.bottom - gap - pad,
    top: r.top - gap - pad,
    right: vw - r.right - gap - pad,
    left: r.left - gap - pad,
  };

  let s = side;

  if (room[s] < (s === "top" || s === "bottom" ? h : w) && room[FLIP[s]] > room[s]) s = FLIP[s];

  if ((s === "left" || s === "right") && room[s] < w)
    s = room.bottom >= room.top ? "bottom" : "top";
  const rtl = getComputedStyle(trigger).direction === "rtl";
  let a = (s === "top" || s === "bottom") && rtl ? FLIP_ALIGN[align] : align;
  let top: number;
  let left: number;

  if (s === "top" || s === "bottom") {
    const fit = Math.min(h, Math.max(120, room[s]));
    top = s === "bottom" ? r.bottom + gap : r.top - gap - fit;

    if (a === "start" && r.left + w > vw - pad && r.right - w >= pad) a = "end";
    else if (a === "end" && r.right - w < pad && r.left + w <= vw - pad) a = "start";
    left = { start: r.left, center: (r.left + r.right - w) / 2, end: r.right - w }[a];
    left = Math.min(Math.max(pad, left), vw - pad - w);

    if (h > fit) el.style.maxHeight = `${fit}px`;
  } else {
    left = s === "right" ? r.right + gap : r.left - gap - w;
    top = { start: r.top, center: (r.top + r.bottom - h) / 2, end: r.bottom - h }[a];
    top = Math.min(Math.max(pad, top), Math.max(pad, vh - pad - h));

    if (h > vh - 2 * pad) el.style.maxHeight = `${vh - 2 * pad}px`;
  }

  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
  el.dataset.side = s;
  el.dataset.align = a;
}
