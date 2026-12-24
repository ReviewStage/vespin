import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cssCustomProperties } from "../../css.js";
import { onFontsSettled } from "../../fonts-settled.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { ClippedLine, ONE_LINE_ELEMENT, ONE_LINE_END } from "../one-line/clipped-line.js";
import { Tooltip, wholeWordsHint } from "../tooltip/hint.js";

export const BREADCRUMB_POPUP = {
  DIALOG: "dialog",
  MENU: "menu",
} as const;

export type BreadcrumbPopup = (typeof BREADCRUMB_POPUP)[keyof typeof BREADCRUMB_POPUP];

export interface Crumb {
  readonly label: string;
  readonly labelReplayMasked?: boolean | undefined;
  readonly onPress?: ((opener: HTMLElement) => void) | undefined;
  readonly icon?: ReactNode;
  readonly hint?: string | undefined;
  readonly card?: ReactNode;
  readonly current?: boolean | undefined;
  readonly popup?: BreadcrumbPopup | undefined;
  readonly expanded?: boolean | undefined;
}

export function Breadcrumbs({
  label,
  crumbs: items,
  end,
  separator = "chevron",
  maxItems = 4,
}: {
  label: string;
  crumbs: readonly Crumb[];
  end?: ReactNode;
  separator?: "slash" | "chevron" | undefined;
  maxItems?: number | undefined;
}): React.JSX.Element | null {
  const list = useRef<HTMLOListElement>(null);
  const n = items.length;
  const empty = n === 0;
  const byCount = n > Math.max(2, maxItems) ? n - Math.max(2, maxItems) : 0;
  const [extra, setExtra] = useState(0);
  const [measure, setMeasure] = useState(0);
  const sig = `${items.map((item) => item.label).join("\u0000")}|${maxItems}`;
  const [seen, setSeen] = useState(sig);

  if (seen !== sig) {
    setSeen(sig);
    setExtra(0);
  }

  const most = n > 2 ? n - 1 : 0;
  const hidden = Math.min(most, byCount + extra);
  const from = hidden > n - 2 ? 0 : 1;
  const folded = items.slice(from, from + hidden);

  useLayoutEffect(() => {
    const ol = list.current;

    if (ol === null || hidden >= most) return;

    if (need(ol) > ol.clientWidth + 1) setExtra((was) => was + 1);
  }, [hidden, most, sig, measure]);

  useEffect(() => {
    const ol = list.current;

    if (empty || ol === null || typeof ResizeObserver === "undefined") return undefined;
    let width = ol.clientWidth;

    const again = () => {
      setExtra(0);
      setMeasure((was) => was + 1);
    };

    const observer = new ResizeObserver(() => {
      if (Math.abs(ol.clientWidth - width) < 1) return;
      width = ol.clientWidth;
      again();
    });

    observer.observe(ol);
    const stopFonts = onFontsSettled(again);

    return () => {
      observer.disconnect();
      stopFonts();
    };
  }, [empty]);

  if (empty) return null;

  const sep = (key: string) => (
    <li key={key} className="ui-bcr__sep" role="presentation" aria-hidden="true">
      {separator === "slash" ? "/" : <ChevronIcon />}
    </li>
  );

  const nodes: ReactNode[] = [];

  items.forEach((item, i) => {
    if (i >= from && i < from + hidden) {
      if (i === from) {
        if (i > 0) nodes.push(sep("s-more"));
        nodes.push(
          <li key="more" className="ui-bcr__item">
            <More items={folded} />
          </li>,
        );
      }

      return;
    }

    if (i > 0) nodes.push(sep(`s-${i}`));
    const last = end === undefined && i === n - 1;
    nodes.push(
      <li key={`${i}-${item.label}`} className="ui-bcr__item" data-current={last || undefined}>
        <CrumbControl item={item} current={item.current ?? (last && item.onPress === undefined)} />
      </li>,
    );
  });

  if (end !== undefined) {
    nodes.push(sep("s-end"));
    nodes.push(
      <li key="end" className="ui-bcr__item" data-current="true">
        <span className="ui-bcr__current">{end}</span>
      </li>,
    );
  }

  return (
    <nav aria-label={label} className="ui-bcr" data-pair={n === 2 ? "" : undefined}>
      <ol ref={list} className="ui-bcr__list">
        {nodes}
      </ol>
    </nav>
  );
}

export function BreadcrumbBar({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="flex min-w-0 flex-auto items-center gap-[inherit]">{children}</div>;
}

function CrumbControl({ item, current }: { item: Crumb; current: boolean }): React.JSX.Element {
  const { onPress } = item;
  const hinted = item.hint !== undefined || item.card !== undefined;
  const className = current ? "ui-bcr__current" : "ui-bcr__link";

  const inner = (
    <>
      {item.icon === undefined ? null : (
        <span className="ui-bcr__icon" aria-hidden="true">
          {item.icon}
        </span>
      )}
      <ClippedLine
        className="ui-bcr__label"
        as={ONE_LINE_ELEMENT.SPAN}
        end={ONE_LINE_END.ELLIPSIS}
        hint={hinted ? undefined : wholeWordsHint(item.label)}
        words={item.label}
      >
        <ReplayWords masked={item.labelReplayMasked}>
          <bdi>{item.label}</bdi>
        </ReplayWords>
      </ClippedLine>
    </>
  );

  const control =
    onPress === undefined ? (
      <span
        className={className}
        data-static={current ? undefined : ""}
        aria-current={current ? "page" : undefined}
      >
        {inner}
      </span>
    ) : (
      <button
        type="button"
        className={className}
        aria-current={current ? "page" : undefined}
        aria-haspopup={item.popup}
        aria-expanded={item.popup === undefined ? undefined : item.expanded === true}
        onClick={(event) => onPress(event.currentTarget)}
      >
        {inner}
      </button>
    );

  return hinted ? (
    <Tooltip label={item.hint} card={item.card}>
      {control}
    </Tooltip>
  ) : (
    control
  );
}

function need(ol: HTMLElement): number {
  let sum = 0;

  for (const li of ol.children) {
    const label = li.querySelector(".ui-bcr__label");
    const box = li.getBoundingClientRect().width;
    sum +=
      label === null
        ? box
        : box - label.getBoundingClientRect().width + Math.min(label.scrollWidth, CAP);
  }

  return sum;
}

const CAP = 200;

function More({ items }: { items: readonly Crumb[] }): React.JSX.Element {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const standing = items.find((item) => item.expanded === true);

  const rows = () => [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  const close = (refocus: boolean) => {
    setOpen(false);

    if (refocus) button.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const el = panel.current;
    const b = button.current;

    if (!open || el === null || b === null) return undefined;

    if ("showPopover" in el && !el.matches(":popover-open")) el.showPopover();
    const update = () => place(el, b.getBoundingClientRect());
    update();
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);

    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);

      if ("hidePopover" in el && el.isConnected && el.matches(":popover-open")) el.hidePopover();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;

    const down = (event: PointerEvent) => {
      const { target } = event;

      if (!(target instanceof Node)) return;

      if (panel.current?.contains(target) !== true && button.current?.contains(target) !== true) {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", down, true);

    return () => document.removeEventListener("pointerdown", down, true);
  }, [open]);

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = rows();
    const at = all.findIndex((row) => row.matches(":focus"));
    const go = (i: number) => all[(i + all.length) % all.length]?.focus();

    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(all.length - 1);
    else if (event.key === "Escape") close(true);
    else if (event.key === "Tab") {
      setOpen(false);

      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const pick = (item: Crumb) => {
    const opener = button.current;
    close(true);

    if (opener !== null) item.onPress?.(opener);
  };

  return (
    <>
      <Tooltip label={items.map((item) => item.label).join(" / ")}>
        <button
          ref={button}
          type="button"
          className="ui-bcr__more"
          aria-label={items.length === 1 ? "Show 1 more crumb" : `Show ${items.length} more crumbs`}
          aria-haspopup={standing?.popup ?? "menu"}
          aria-expanded={open || standing !== undefined}
          aria-controls={open ? `${uid}-menu` : undefined}
          onClick={(event) => {
            if (standing?.onPress === undefined) setOpen((was) => !was);
            else standing.onPress(event.currentTarget);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && !open) {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          <MoreIcon />
        </button>
      </Tooltip>
      {open ? (
        <div
          ref={panel}
          id={`${uid}-menu`}
          className="ui-bcr__menu"
          role="menu"
          aria-label="More crumbs"
          tabIndex={-1}
          popover="manual"
          onKeyDown={onKey}
        >
          {items.map((item, i) => (
            <button
              key={`${i}-${item.label}`}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="ui-bcr__menu-item"
              style={cssCustomProperties({ "--ui-bcr-depth": String(Math.min(i, 3)) })}
              aria-disabled={item.onPress === undefined ? true : undefined}
              onClick={item.onPress === undefined ? undefined : () => pick(item)}
            >
              <span className="ui-bcr__menu-icon" aria-hidden="true">
                {item.icon ?? <NestIcon />}
              </span>
              <ClippedLine as={ONE_LINE_ELEMENT.SPAN} end={ONE_LINE_END.ELLIPSIS}>
                <ReplayWords masked={item.labelReplayMasked}>
                  <bdi>{item.label}</bdi>
                </ReplayWords>
              </ClippedLine>
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

function place(el: HTMLElement, r: DOMRect): void {
  const pad = 8;
  const gap = 6;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  el.style.maxHeight = "";
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const below = vh - r.bottom - gap - pad;
  const above = r.top - gap - pad;
  const down = below >= h || below >= above;
  const fit = Math.max(120, Math.min(h, down ? below : above));
  const rtl = getComputedStyle(el).direction === "rtl";
  const left = Math.min(Math.max(pad, rtl ? r.right - w : r.left - 4), vw - pad - w);
  el.style.top = `${Math.round(down ? r.bottom + gap : r.top - gap - fit)}px`;
  el.style.left = `${Math.round(left)}px`;

  if (h > fit) el.style.maxHeight = `${fit}px`;
  el.dataset.side = down ? "bottom" : "top";
}

const STROKE = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "1.5",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  focusable: "false",
} as const;

function ChevronIcon(): React.JSX.Element {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M9 6s6 4.42 6 6-6 6-6 6" />
    </svg>
  );
}

function MoreIcon(): React.JSX.Element {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M6 12.5V12m12 .5V12m-6 .5V12m-5 .5a1 1 0 1 0-2 0 1 1 0 0 0 2 0Zm12 0a1 1 0 1 0-2 0 1 1 0 0 0 2 0Zm-6 0a1 1 0 1 0-2 0 1 1 0 0 0 2 0Z" />
    </svg>
  );
}

function NestIcon(): React.JSX.Element {
  return (
    <svg {...STROKE} aria-hidden="true">
      <path d="M19 15h-7c-3.77 0-5.66 0-6.83-1.17C4 12.66 4 10.77 4 7V4" />
      <path d="M15 20s5-3.68 5-5-5-5-5-5" />
    </svg>
  );
}
