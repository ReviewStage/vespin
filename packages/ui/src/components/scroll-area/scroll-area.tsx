import {
  type ComponentPropsWithRef,
  type PointerEvent as ReactPointerEvent,
  type UIEventHandler,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { joinRefs } from "../../join-refs.js";
import { motionHeld } from "../../motion-timing.js";
import { wheelPixels } from "../../wheel-pixels.js";

export const SCROLL_AXIS = {
  VERTICAL: "vertical",
  HORIZONTAL: "horizontal",
  BOTH: "both",
} as const;

export type ScrollAxis = (typeof SCROLL_AXIS)[keyof typeof SCROLL_AXIS];

export const SCROLL_BAR = {
  HOVER: "hover",
  SCROLL: "scroll",
  ALWAYS: "always",
} as const;

export type ScrollBarShown = (typeof SCROLL_BAR)[keyof typeof SCROLL_BAR];

export const SCROLL_SIZE = {
  FILL: "fill",
  CONTENT: "content",
  ROWS: "rows",
} as const;

export type ScrollSize = (typeof SCROLL_SIZE)[keyof typeof SCROLL_SIZE];

export const SCROLL_OVERSCROLL = {
  CONTAIN: "contain",
  CHAIN: "chain",
} as const;

export type ScrollOverscroll = (typeof SCROLL_OVERSCROLL)[keyof typeof SCROLL_OVERSCROLL];

export type ScrollAreaProps = Omit<
  ComponentPropsWithRef<"div">,
  "className" | "style" | "dangerouslySetInnerHTML"
> & {
  axis?: ScrollAxis | undefined;
  type?: ScrollBarShown | undefined;
  fade?: boolean | undefined;
  size?: ScrollSize | undefined;
  overscroll?: ScrollOverscroll | undefined;
};

const SIZE_CLASS = {
  [SCROLL_SIZE.FILL]: "flex-1 block-full",
  [SCROLL_SIZE.CONTENT]: "flex-initial max-block-full",
  [SCROLL_SIZE.ROWS]: "flex-initial max-h-scroll-rows",
} as const satisfies Record<ScrollSize, string>;

const AXES = ["y", "x"] as const;

type Axis = (typeof AXES)[number];

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";

export function ScrollArea({
  axis: orientation = SCROLL_AXIS.VERTICAL,
  type = SCROLL_BAR.HOVER,
  fade = false,
  size: boxSize = SCROLL_SIZE.FILL,
  overscroll = SCROLL_OVERSCROLL.CONTAIN,
  onScroll,
  children,
  ref,
  ...rest
}: ScrollAreaProps): React.JSX.Element {
  const root = useRef<HTMLDivElement | null>(null);
  const view = useRef<HTMLDivElement | null>(null);
  const thumbs = useRef<Record<Axis, HTMLDivElement | null>>({ y: null, x: null });
  const idle = useRef(0);
  const drag = useRef<{ axis: Axis; from: number; start: number; per: number } | null>(null);
  const [scrolls, setScrolls] = useState(false);
  const wantY = orientation !== SCROLL_AXIS.HORIZONTAL;
  const wantX = orientation !== SCROLL_AXIS.VERTICAL;

  const update = useCallback(() => {
    const v = view.current;
    const r = root.current;

    if (!v || !r) return;
    const cs = getComputedStyle(r);
    const rtl = cs.direction === "rtl";
    const cap = Number.parseFloat(cs.getPropertyValue("--ui-sa-fade")) || 24;

    const has = {
      y: wantY && v.scrollHeight - v.clientHeight > 1,
      x: wantX && v.scrollWidth - v.clientWidth > 1,
    };

    for (const axis of AXES) {
      r.toggleAttribute(`data-scroll-${axis}`, has[axis]);
      const t = thumbs.current[axis];
      const bar = t?.parentElement;

      if (!has[axis] || !t || !bar) {
        v.style.setProperty(`--ui-sa-${axis}-start`, "0px");
        v.style.setProperty(`--ui-sa-${axis}-end`, "0px");
        continue;
      }

      const size = axis === "y" ? v.clientHeight : v.clientWidth;
      const full = axis === "y" ? v.scrollHeight : v.scrollWidth;
      const pos = Math.abs(axis === "y" ? v.scrollTop : v.scrollLeft);
      const track = axis === "y" ? bar.clientHeight : bar.clientWidth;
      const len = Math.max(Math.min(24, track), Math.round((track * size) / full));
      const at = ((track - len) * Math.min(pos, full - size)) / (full - size);

      if (axis === "y") {
        t.style.height = `${len}px`;
        t.style.transform = `translate3d(0, ${at}px, 0)`;
      } else {
        t.style.width = `${len}px`;
        t.style.transform = `translate3d(${rtl ? -at : at}px, 0, 0)`;
      }

      const end = full - size - pos;
      v.style.setProperty(`--ui-sa-${axis}-start`, `${Math.min(pos, cap)}px`);
      v.style.setProperty(`--ui-sa-${axis}-end`, `${Math.min(Math.max(end, 0), cap)}px`);
    }

    setScrolls((has.x || has.y) && v.querySelector(FOCUSABLE) === null);
  }, [wantX, wantY]);

  useLayoutEffect(() => {
    const v = view.current;

    if (!v) return undefined;
    const ro = new ResizeObserver(() => update());

    const watch = () => {
      ro.disconnect();
      ro.observe(v);

      for (const child of v.children) ro.observe(child);
      update();
    };

    const mo = new MutationObserver(watch);
    mo.observe(v, { childList: true });
    watch();

    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [update]);

  useEffect(() => () => window.clearTimeout(idle.current), []);

  useEffect(() => {
    const r = root.current;
    const v = view.current;

    if (!r || !v) return undefined;

    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || (e.target instanceof Node && v.contains(e.target))) return;
      e.preventDefault();
      v.dispatchEvent(
        new WheelEvent("wheel", { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode }),
      );
      v.scrollBy({
        left: wheelPixels(e, e.deltaX, v.clientWidth),
        top: wheelPixels(e, e.deltaY, v.clientHeight),
        behavior: "instant",
      });
    };

    r.addEventListener("wheel", wheel, { passive: false });

    return () => r.removeEventListener("wheel", wheel);
  }, []);

  const scrolled: UIEventHandler<HTMLDivElement> = (e) => {
    update();
    const r = root.current;

    if (r) {
      r.setAttribute("data-scrolling", "");
      window.clearTimeout(idle.current);
      idle.current = window.setTimeout(() => r.removeAttribute("data-scrolling"), 800);
    }

    onScroll?.(e);
  };

  const grab = (axis: Axis) => (e: ReactPointerEvent<HTMLDivElement>) => {
    const v = view.current;
    const t = thumbs.current[axis];
    const bar = t?.parentElement;

    if (e.button !== 0 || !v || !t || !bar) return;
    const rect = bar.getBoundingClientRect();

    const scale =
      axis === "y" ? rect.height / (bar.offsetHeight || 1) : rect.width / (bar.offsetWidth || 1);

    const track = axis === "y" ? bar.clientHeight : bar.clientWidth;
    const len = axis === "y" ? t.offsetHeight : t.offsetWidth;
    const room = axis === "y" ? v.scrollHeight - v.clientHeight : v.scrollWidth - v.clientWidth;
    drag.current = {
      axis,
      from: axis === "y" ? e.clientY : e.clientX,
      start: axis === "y" ? v.scrollTop : v.scrollLeft,
      per: room / Math.max(1, track - len) / (scale || 1),
    };
    t.setPointerCapture(e.pointerId);
    root.current?.setAttribute("data-dragging", "");
  };

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const v = view.current;

    if (!d || !v) return;
    const by = ((d.axis === "y" ? e.clientY : e.clientX) - d.from) * d.per;

    if (d.axis === "y") v.scrollTop = d.start + by;
    else v.scrollLeft = d.start + by;
  };

  const drop = () => {
    drag.current = null;
    root.current?.removeAttribute("data-dragging");
  };

  const page = (axis: Axis) => (e: ReactPointerEvent<HTMLDivElement>) => {
    const v = view.current;
    const t = thumbs.current[axis];

    if (e.button !== 0 || !v || !t) return;
    v.dispatchEvent(new PointerEvent("pointerdown", { button: e.button }));

    if (e.target === t) return;
    const tr = t.getBoundingClientRect();
    const rtl = axis === "x" && getComputedStyle(v).direction === "rtl";

    const before =
      axis === "y" ? e.clientY < tr.top : rtl ? e.clientX > tr.right : e.clientX < tr.left;

    const step = (axis === "y" ? v.clientHeight : v.clientWidth) * 0.9 * (before ? -1 : 1);
    v.scrollBy({
      [axis === "y" ? "top" : "left"]: step * (rtl ? -1 : 1),
      behavior: motionHeld() ? "auto" : "smooth",
    });
  };

  const setView = useMemo(() => joinRefs(view, ref), [ref]);

  const bar = (axis: Axis) => (
    <div
      className="ui-sa__bar"
      data-axis={axis}
      aria-hidden="true"
      onPointerDown={page(axis)}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div
        className="ui-sa__thumb"
        ref={(el) => {
          thumbs.current[axis] = el;
        }}
        onPointerDown={grab(axis)}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
      />
    </div>
  );

  return (
    <div
      ref={root}
      className={cn("ui-sa", SIZE_CLASS[boxSize])}
      data-orientation={orientation}
      data-type={type}
      data-fade={fade ? "" : undefined}
    >
      <div
        role={rest["aria-label"] || rest["aria-labelledby"] ? "region" : undefined}
        tabIndex={scrolls ? 0 : undefined}
        {...rest}
        ref={setView}
        className="ui-sa__viewport"
        data-overscroll={overscroll}
        onScroll={scrolled}
      >
        {children}
      </div>
      {wantY && bar("y")}
      {wantX && bar("x")}
    </div>
  );
}
