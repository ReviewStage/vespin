import {
  type ComponentPropsWithRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import { afterPaint } from "../../after-paint.js";
import { cn } from "../../cn.js";
import { isComposingKey } from "../../composing-key.js";
import { escapeDismisses } from "../../escape-dismisses.js";
import { ReplayWords } from "../../session-replay-marks.js";
import {
  askedStyleWidth,
  POPOVER_BOUNDS,
  type PopoverWidth,
  roomAround,
} from "../anchored-popover/anchored-popover.js";
import { clipsAround } from "../anchored-popover/clip-room.js";
import type { Box } from "../anchored-popover/popover-place.js";
import { usePressAway } from "../anchored-popover/press-away.js";

export const POPOVER_CLOSE = {
  ESCAPE: "escape",
  AWAY: "away",
} as const;

export type PopoverClose = (typeof POPOVER_CLOSE)[keyof typeof POPOVER_CLOSE];

type Side = "bottom" | "top" | "right" | "left";

type Align = "start" | "center" | "end";

export interface PopoverAnchor {
  readonly getBoundingClientRect: () => Box | undefined;
}

export type PopoverProps = Omit<
  ComponentPropsWithRef<"div">,
  "title" | "children" | "ref" | "role"
> & {
  open: boolean;
  onClose: (by: PopoverClose) => void;
  children?: ReactNode;
  side?: Side | undefined;
  align?: Align | undefined;
  offset?: number | undefined;
  anchor?: RefObject<PopoverAnchor | null> | undefined;
  title?: string | React.JSX.Element | undefined;
  description?: string | React.JSX.Element | undefined;
  replayUnmasked?: boolean | undefined;
  width?: number | PopoverWidth | undefined;
  focusOnOpen?: boolean | undefined;
  initialFocus?: RefObject<HTMLElement | null> | undefined;
  unstyled?: boolean | undefined;
};

export function Popover({
  open,
  onClose,
  children,
  side = "bottom",
  align = "start",
  offset = 6,
  anchor,
  title,
  description,
  replayUnmasked = false,
  width,
  focusOnOpen = true,
  initialFocus,
  unstyled,
  className,
  style,
  onKeyDown,
  ...rest
}: PopoverProps): React.JSX.Element | null {
  const uid = useId();
  const titleId = `${uid}-title`;
  const descId = `${uid}-desc`;
  const panel = useRef<HTMLDivElement | null>(null);

  const anchorAt = () => anchor?.current ?? panel.current?.parentElement ?? null;

  const anchorEl = () => {
    const at = anchorAt();

    return at instanceof HTMLElement ? at : null;
  };

  const inside = (n: Node | null) =>
    n !== null &&
    (panel.current?.contains(n) === true ||
      anchorEl()?.contains(n) === true ||
      openedOver(n, panel.current));

  const latest = useRef({ onClose, anchorAt, anchorEl, inside, focusOnOpen, initialFocus });
  latest.current = { onClose, anchorAt, anchorEl, inside, focusOnOpen, initialFocus };

  useLayoutEffect(() => {
    const el = panel.current;

    if (!open || el === null) return undefined;
    const clips = clipsAround(el);

    const update = () => {
      const r = latest.current.anchorAt()?.getBoundingClientRect();

      if (r !== undefined) {
        place(el, r, roomAround(el, POPOVER_BOUNDS.ROOM, clips), side, align, offset);
      }
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    window.visualViewport?.addEventListener("resize", update);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    ro?.observe(el);

    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      window.visualViewport?.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, [open, side, align, offset]);

  useEffect(() => {
    const el = panel.current;

    if (!open || el === null) return undefined;
    const own = latest.current;

    if (own.focusOnOpen && !el.contains(document.activeElement)) {
      const first = own.initialFocus === undefined ? firstControl(el) : own.initialFocus.current;
      (first ?? el).focus({ preventScroll: true });
    }

    const trigger = triggerOf(own.anchorEl(), el);
    let within = el.contains(document.activeElement);

    const into = () => {
      within = true;
    };

    const away = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Node) within = el.contains(e.relatedTarget);
    };

    el.addEventListener("focusin", into);
    el.addEventListener("focusout", away);

    return () => {
      el.removeEventListener("focusin", into);
      el.removeEventListener("focusout", away);

      if (within) refocus(trigger);
    };
  }, [open]);

  usePressAway(panel, anchorEl, {
    onPressAway: open ? () => onClose(POPOVER_CLOSE.AWAY) : undefined,
    holds: (target) => openedOver(target, panel.current),
  });

  useEffect(() => {
    if (!open) return undefined;

    const key = (e: KeyboardEvent) => {
      if (escapeDismisses(e)) latest.current.onClose(POPOVER_CLOSE.ESCAPE);
    };

    const out = (e: FocusEvent) => {
      const from = e.target;
      const to = e.relatedTarget;
      const own = latest.current;

      if (from instanceof Node && to instanceof Node && own.inside(from) && !own.inside(to)) {
        own.onClose(POPOVER_CLOSE.AWAY);
      }
    };

    window.addEventListener("keydown", key);
    document.addEventListener("focusout", out);

    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("focusout", out);
    };
  }, [open]);

  if (!open) return null;
  const hasHead = shows(title) || shows(description);

  return (
    <div
      {...rest}
      ref={panel}
      className={cn("ui-pop", className)}
      data-unstyled={unstyled === true ? "" : undefined}
      data-sized={width === undefined ? undefined : ""}
      role="dialog"
      aria-labelledby={shows(title) ? titleId : rest["aria-labelledby"]}
      aria-describedby={shows(description) ? descId : rest["aria-describedby"]}
      tabIndex={-1}
      data-side={side}
      data-align={align}
      style={width === undefined ? style : { ...style, width: askedStyleWidth(width) }}
      onKeyDown={(event) => {
        onKeyDown?.(event);

        if (event.key !== "Escape" || event.defaultPrevented || isComposingKey(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const trigger = triggerOf(anchorEl(), panel.current);
        onClose(POPOVER_CLOSE.ESCAPE);
        trigger?.focus({ preventScroll: true });
      }}
    >
      {hasHead ? (
        <div className="ui-pop-head">
          {shows(title) ? (
            <p className="ui-pop-title" id={titleId}>
              <ReplayWords masked={!replayUnmasked}>{title}</ReplayWords>
            </p>
          ) : null}
          {shows(description) ? (
            <p className="ui-pop-desc" id={descId}>
              <ReplayWords masked={!replayUnmasked}>{description}</ReplayWords>
            </p>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

const shows = (v: PopoverProps["title"]) => v !== undefined && v !== "";

const CONTROLS = "button, [href], input, [tabindex]";

const firstControl = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>(`${CONTROLS}, textarea, select`)].find(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(":disabled") &&
      (!("checkVisibility" in el) || el.checkVisibility()),
  );

function triggerOf(anchor: HTMLElement | null, panel: HTMLElement | null): HTMLElement | null {
  if (anchor === null) return null;

  if (anchor.matches(CONTROLS)) return anchor;

  for (const el of anchor.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (panel?.contains(el) !== true) return el;
  }

  return null;
}

const OVER = '[role="menu"], [role="alertdialog"]';

function openedOver(target: Node, panel: HTMLElement | null): boolean {
  const layer = target instanceof Element ? target.closest(OVER) : null;

  return layer !== null && !layer.contains(panel);
}

const refocus = (trigger: HTMLElement | null) =>
  afterPaint(() => {
    const at = document.activeElement;

    if (trigger?.isConnected === true && (at === null || at === document.body)) {
      trigger.focus({ preventScroll: true });
    }
  });

const PAD = 8;

const LEAST_HEIGHT = 120;

const FLIP = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;

function place(el: HTMLElement, r: Box, within: Box, side: Side, align: Align, gap: number): void {
  el.style.setProperty("--ui-popover-most", `${within.right - within.left - 2 * PAD}px`);
  const w = el.offsetWidth;
  const h = Math.max(el.offsetHeight, el.scrollHeight);

  const room = {
    bottom: within.bottom - r.bottom - gap - PAD,
    top: r.top - within.top - gap - PAD,
    right: within.right - r.right - gap - PAD,
    left: r.left - within.left - gap - PAD,
  };

  const low = { left: within.left + PAD, top: within.top + PAD };
  const high = { right: within.right - PAD, bottom: within.bottom - PAD };
  let s = side;
  let a = align;

  if (room[s] < (s === "top" || s === "bottom" ? h : w) && room[FLIP[s]] > room[s]) s = FLIP[s];

  if ((s === "left" || s === "right") && room[s] < w) {
    s = room.bottom >= room.top ? "bottom" : "top";
  }

  let top: number;
  let left: number;
  let most: number;

  if (s === "top" || s === "bottom") {
    most = Math.max(LEAST_HEIGHT, room[s]);
    top = s === "bottom" ? r.bottom + gap : r.top - gap - Math.min(h, most);
    left = { start: r.left, center: (r.left + r.right - w) / 2, end: r.right - w }[a];

    if (a === "start" && left + w > high.right && r.right - w >= low.left) {
      a = "end";
      left = r.right - w;
    } else if (a === "end" && left < low.left && r.left + w <= high.right) {
      a = "start";
      left = r.left;
    }

    left = Math.min(Math.max(low.left, left), high.right - w);
  } else {
    most = high.bottom - low.top;
    left = s === "right" ? r.right + gap : r.left - gap - w;
    top = { start: r.top, center: (r.top + r.bottom - h) / 2, end: r.bottom - h }[a];

    if (a === "start" && top + h > high.bottom && r.bottom - h >= low.top) {
      a = "end";
      top = r.bottom - h;
    } else if (a === "end" && top < low.top && r.top + h <= high.bottom) {
      a = "start";
      top = r.top;
    }

    top = Math.min(Math.max(low.top, top), Math.max(low.top, high.bottom - h));
  }

  const frame = el.offsetParent;
  const own = frame?.getBoundingClientRect();
  const x = left - (own?.left ?? 0) - (frame?.clientLeft ?? 0) + (frame?.scrollLeft ?? 0);
  const y = top - (own?.top ?? 0) - (frame?.clientTop ?? 0) + (frame?.scrollTop ?? 0);
  el.style.setProperty("--ui-popover-room", `${most}px`);
  el.style.top = `${Math.round(y)}px`;
  el.style.left = `${Math.round(x)}px`;
  el.dataset.side = s;
  el.dataset.align = a;
}
