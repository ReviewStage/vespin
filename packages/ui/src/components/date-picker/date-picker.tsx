// biome-ignore-all lint/a11y/useSemanticElements: the APG's date grid, drawn with roles so a week can be a CSS grid.
// biome-ignore-all lint/a11y/useFocusableInteractive: the focus stands on the day buttons, never on a row, a cell or a heading.
import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { joinRefs } from "../../join-refs.js";
import { POPOVER_ALIGN, POPOVER_SIDE, popoverPlace } from "../anchored-popover/popover-place.js";
import { usePressAway } from "../anchored-popover/press-away.js";
import { ANNOUNCE, useAnnounce } from "../announcer/announcer.js";

export type DatePickerProps = {
  value?: Date | null;

  defaultValue?: Date | null;

  onChange?: (date: Date) => void;

  min?: Date;

  max?: Date;

  isDateDisabled?: (date: Date) => boolean;

  locale?: string;

  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;

  placeholder?: string;

  label?: ReactNode;

  hint?: ReactNode;

  error?: ReactNode;

  optional?: boolean;

  required?: boolean;

  size?: "sm" | "md" | "lg";
  disabled?: boolean;

  name?: string;

  today?: Date;

  defaultOpen?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: boolean | undefined;
  ref?: Ref<HTMLButtonElement>;
};

const valid = (d?: Date | null): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

const addMonths = (d: Date, n: number) =>
  new Date(
    d.getFullYear(),
    d.getMonth() + n,
    Math.min(d.getDate(), daysIn(d.getFullYear(), d.getMonth() + n)),
  );

const same = (a?: Date | null, b?: Date | null) => !!a && !!b && a.getTime() === b.getTime();

const sameMonth = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();

const clamp = (d: Date, min?: Date, max?: Date) =>
  min && d < min ? min : max && d > max ? max : d;

const pad = (n: number) => String(n).padStart(2, "0");

export const dayOfDate = (d: Date) =>
  `${String(d.getFullYear()).padStart(4, "0")}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function dateOfDay(words: string): Date {
  return new Date(`${words}T00:00:00`);
}

function weeks(month: Date, weekStart: number) {
  const first = startOfMonth(month);
  const start = addDays(first, -((first.getDay() - weekStart + 7) % 7));

  return Array.from({ length: 6 }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)),
  );
}

function safeLocale(locale?: string) {
  if (!locale) return undefined;

  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return undefined;
  }
}

const SUNDAY_FIRST = new Set([
  "US",
  "CA",
  "MX",
  "BR",
  "JP",
  "KR",
  "TW",
  "HK",
  "IL",
  "PH",
  "IN",
  "ZA",
  "SA",
  "PE",
  "CO",
  "VE",
  "GT",
  "PR",
]);

function localeWeekStart(locale?: string): number {
  try {
    type WeekLocale = Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };

    // SAFETY: both members are optional, and every read of them is guarded.
    const loc = new Intl.Locale(
      locale ?? new Intl.DateTimeFormat().resolvedOptions().locale,
    ) as WeekLocale;

    const info = loc.getWeekInfo?.() ?? loc.weekInfo;

    if (info && info.firstDay >= 1 && info.firstDay <= 7) return info.firstDay % 7;
    const region = loc.maximize().region;

    return region && SUNDAY_FIRST.has(region) ? 0 : 1;
  } catch {
    return 1;
  }
}

export function DatePicker({
  value: valueProp,
  defaultValue = null,
  onChange,
  min,
  max,
  isDateDisabled,
  locale,
  weekStartsOn,
  placeholder = "Pick a date",
  label,
  hint,
  error,
  optional = false,
  required = false,
  size = "md",
  disabled = false,
  name,
  today: todayProp,
  defaultOpen = false,
  id,
  className,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  "aria-invalid": ariaInvalid = false,
  ref,
}: DatePickerProps) {
  const autoId = useId();
  const triggerId = id ?? `${autoId}-trigger`;
  const panelId = `${autoId}-panel`;
  const labelId = `${autoId}-label`;
  const titleId = `${autoId}-title`;
  const messageId = `${autoId}-message`;

  const loc = safeLocale(locale);

  const fmt = useMemo(() => {
    const f = (o: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(loc, { ...o, calendar: "gregory" });

    return {
      value: f({ weekday: "short", month: "short", day: "numeric", year: "numeric" }),
      month: f({ month: "long", year: "numeric" }),
      long: f({ weekday: "long", month: "long", day: "numeric", year: "numeric" }),

      day: (d: Date) =>
        f({ day: "numeric" })
          .formatToParts(d)
          .find((p) => p.type === "day")?.value ?? String(d.getDate()),
      wdShort: f({ weekday: "short" }),
      wdNarrow: f({ weekday: "narrow" }),
      wdLong: f({ weekday: "long" }),
    };
  }, [loc]);

  const wso =
    weekStartsOn != null && weekStartsOn >= 0 && weekStartsOn <= 6
      ? Math.floor(weekStartsOn)
      : localeWeekStart(loc);

  const todayTime = valid(todayProp) ? day(todayProp).getTime() : undefined;

  const today = useMemo(
    () => (todayTime != null ? new Date(todayTime) : day(new Date())),
    [todayTime],
  );

  const minDay = valid(min) ? day(min) : undefined;
  const maxDay = valid(max) && (!minDay || day(max) >= minDay) ? day(max) : undefined;

  const blocked = (d: Date) =>
    (!!minDay && d < minDay) || (!!maxDay && d > maxDay) || !!isDateDisabled?.(d);

  const [own, setOwn] = useState<Date | null>(() =>
    valid(defaultValue) ? day(defaultValue) : null,
  );

  const value = valueProp !== undefined ? (valid(valueProp) ? day(valueProp) : null) : own;

  const startDay = () => clamp(value ?? today, minDay, maxDay);
  const [open, setOpen] = useState(defaultOpen && !disabled);
  const [focus, setFocus] = useState<Date>(startDay);
  const [month, setMonth] = useState<Date>(() => startOfMonth(startDay()));
  const [dir, setDir] = useState<1 | -1>(1);

  const trigger = useRef<HTMLButtonElement | null>(null);
  const joined = useMemo(() => joinRefs(trigger, ref), [ref]);
  const panel = useRef<HTMLDivElement | null>(null);
  const moveFocus = useRef(false);

  const invalid = ariaInvalid || shows(error);
  const message = shows(error) ? error : shows(hint) ? hint : null;
  const scale = SIZES.includes(size) ? size : "md";

  const show = () => {
    if (disabled) return;
    const d = startDay();
    setFocus(d);
    setMonth(startOfMonth(d));
    moveFocus.current = true;
    setOpen(true);
  };

  const hide = (focusBack = true) => {
    setOpen(false);
    moveFocus.current = false;

    if (focusBack) trigger.current?.focus({ preventScroll: true });
  };

  const pick = (d: Date) => {
    if (blocked(d)) return;

    if (valueProp === undefined) setOwn(d);

    if (!same(d, value)) onChange?.(d);
    hide();
  };

  const goMonth = (next: Date) => {
    const m = startOfMonth(next);

    if (m.getTime() !== month.getTime()) {
      setDir(m > month ? 1 : -1);
      setMonth(m);
    }
  };

  const shift = (n: number) => {
    moveFocus.current = false;
    const m = new Date(month.getFullYear(), month.getMonth() + n, 1);
    setFocus(clamp(addMonths(focus, n), minDay, maxDay));
    setDir(n > 0 ? 1 : -1);
    setMonth(m);
  };

  const canPrev = !minDay || startOfMonth(minDay) < month;
  const canNext = !maxDay || startOfMonth(maxDay) > month;

  useLayoutEffect(() => {
    const el = panel.current;

    if (!open || !el) return;

    if ("showPopover" in el && !el.matches(":popover-open")) el.showPopover();

    const update = () => {
      const t = trigger.current;

      if (t) place(el, t);
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);

    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);

      if ("hidePopover" in el && el.isConnected && el.matches(":popover-open")) el.hidePopover();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !moveFocus.current) return;
    panel.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${dayOfDate(focus)}"]`)
      ?.focus({ preventScroll: true });
  }, [open, focus, month]);

  usePressAway(panel, () => trigger.current, { onPressAway: open ? () => hide(false) : undefined });
  useAnnounce(ANNOUNCE.POLITE, fmt.month.format(month));

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const side = rtl ? -1 : 1;
    let next: Date | null = null;

    switch (e.key) {
      case "ArrowLeft":
        next = addDays(focus, -side);
        break;
      case "ArrowRight":
        next = addDays(focus, side);
        break;
      case "ArrowUp":
        next = addDays(focus, -7);
        break;
      case "ArrowDown":
        next = addDays(focus, 7);
        break;
      case "PageUp":
        next = addMonths(focus, e.shiftKey ? -12 : -1);
        break;
      case "PageDown":
        next = addMonths(focus, e.shiftKey ? 12 : 1);
        break;
      case "Home":
        next = addDays(focus, -((focus.getDay() - wso + 7) % 7));
        break;
      case "End":
        next = addDays(focus, 6 - ((focus.getDay() - wso + 7) % 7));
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        pick(focus);

        return;
      default:
        return;
    }

    e.preventDefault();
    next = clamp(next, minDay, maxDay);
    moveFocus.current = true;
    setFocus(next);
    goMonth(next);
  };

  const rows = weeks(month, wso);
  const visible = rows.flat();

  const tabDay = visible.some((d) => same(d, focus))
    ? focus
    : (visible.find((d) => sameMonth(d, month) && !blocked(d)) ??
      visible.find((d) => sameMonth(d, month)) ??
      focus);

  const heads = visible.slice(0, 7).map((d) => {
    const short = fmt.wdShort.format(d).replace(/\.$/, "");

    const text = /^\p{Script=Latin}/u.test(short)
      ? short.slice(0, 2)
      : short.length > 3
        ? fmt.wdNarrow.format(d)
        : short;

    return { key: d.getDay(), text, long: fmt.wdLong.format(d) };
  });

  return (
    <div
      className={["ui-dpk", className].filter(Boolean).join(" ")}
      data-size={scale}
      data-open={open || undefined}
      data-invalid={invalid || undefined}
      data-disabled={disabled || undefined}
    >
      {label != null && (
        <div className="ui-dpk__head">
          <label className="ui-dpk__label" id={labelId} htmlFor={triggerId}>
            {label}
          </label>
          {optional && <span className="ui-dpk__optional">Optional</span>}
        </div>
      )}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the trigger button is the date field's control and exposes aria-required. */}
      <button
        ref={joined}
        id={triggerId}
        type="button"
        className="ui-dpk__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={
          ariaLabel ? `${ariaLabel}, ${value ? fmt.long.format(value) : placeholder}` : undefined
        }
        aria-labelledby={
          ariaLabel ? undefined : label != null ? `${labelId} ${triggerId}` : undefined
        }
        aria-describedby={
          [describedBy, message ? messageId : undefined].filter(Boolean).join(" ") || undefined
        }
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (open ? hide() : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            show();
          } else if (open && e.key === "Escape") {
            e.preventDefault();
            hide();
          }
        }}
      >
        <span className="ui-dpk__icon" aria-hidden="true">
          <CalendarIcon />
        </span>
        <span
          className="ui-dpk__value"
          data-empty={value ? undefined : ""}
          key={value ? value.getTime() : "empty"}
        >
          {value ? fmt.value.format(value) : placeholder}
        </span>
        <span className="ui-dpk__chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
      </button>
      {name && <input type="hidden" name={name} value={value ? dayOfDate(value) : ""} />}

      {open && (
        <div
          ref={panel}
          id={panelId}
          className="ui-dpk__panel"
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          popover="manual"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              hide();
            }
          }}
          onBlur={(e) => {
            const to = e.relatedTarget;

            if (
              to instanceof Node &&
              !panel.current?.contains(to) &&
              !trigger.current?.contains(to)
            )
              hide(false);
          }}
        >
          <div className="ui-dpk__nav">
            <button
              type="button"
              className="ui-dpk__arrow"
              aria-label="Previous month"
              aria-disabled={!canPrev || undefined}
              onClick={() => canPrev && shift(-1)}
            >
              <ArrowIcon d="M15 6C15 6 9 10.42 9 12C9 13.58 15 18 15 18" />
            </button>
            <div className="ui-dpk__title" id={titleId}>
              <span key={month.getTime()} data-dir={dir}>
                {fmt.month.format(month)}
              </span>
            </div>
            <button
              type="button"
              className="ui-dpk__arrow"
              aria-label="Next month"
              aria-disabled={!canNext || undefined}
              onClick={() => canNext && shift(1)}
            >
              <ArrowIcon d="M9 6C9 6 15 10.42 15 12C15 13.58 9 18 9 18" />
            </button>
          </div>

          <div
            role="grid"
            aria-labelledby={titleId}
            className="ui-dpk__grid"
            onKeyDown={onGridKey}
            onPointerDown={() => (moveFocus.current = false)}
          >
            <div role="row" className="ui-dpk__weekdays">
              {heads.map((h) => (
                <span
                  key={h.key}
                  role="columnheader"
                  aria-label={h.long}
                  className="ui-dpk__weekday"
                >
                  <abbr title={h.long}>{h.text}</abbr>
                </span>
              ))}
            </div>
            <div className="ui-dpk__weeks" key={month.getTime()} data-dir={dir}>
              {rows.map((week, wi) => (
                <div role="row" key={wi} className="ui-dpk__week">
                  {week.map((d) => {
                    const chosen = same(d, value);
                    const off = blocked(d);

                    return (
                      <span
                        key={d.getTime()}
                        role="gridcell"
                        aria-selected={chosen}
                        className="ui-dpk__cell"
                      >
                        <button
                          type="button"
                          className="ui-dpk__day"
                          data-day={dayOfDate(d)}
                          data-outside={!sameMonth(d, month) || undefined}
                          data-chosen={chosen || undefined}
                          tabIndex={same(d, tabDay) ? 0 : -1}
                          aria-label={fmt.long.format(d)}
                          aria-current={same(d, today) ? "date" : undefined}
                          aria-disabled={off || undefined}
                          onClick={() => pick(d)}
                          onFocus={() => same(d, focus) || setFocus(d)}
                        >
                          {fmt.day(d)}
                        </button>
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {message && (
        <p
          className="ui-dpk__message"
          id={messageId}
          key={shows(error) ? "error" : "hint"}
          aria-live={shows(error) ? "polite" : undefined}
        >
          {message}
        </p>
      )}
    </div>
  );
}

const SIZES = ["sm", "md", "lg"];

const shows = (v: ReactNode) => v != null && v !== true && v !== false && v !== "";

const PANEL_GAP = 6;

const PANEL_EDGE = 8;

function place(el: HTMLElement, trigger: HTMLElement) {
  const r = trigger.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  const rtl = getComputedStyle(trigger).direction === "rtl";
  const start = rtl ? r.right - width : r.left;

  const panelWideAnchor = { left: start, right: start + width, top: r.top, bottom: r.bottom };

  const { side, inset } = popoverPlace({
    anchor: panelWideAnchor,
    room: {
      left: 0,
      top: 0,
      right: document.documentElement.clientWidth || window.innerWidth,
      bottom: window.innerHeight,
    },
    width,
    height,
    align: POPOVER_ALIGN.START,
    side: POPOVER_SIDE.BELOW,
    gap: PANEL_GAP,
  });

  const up = side === POPOVER_SIDE.ABOVE;
  const top = up ? Math.max(PANEL_EDGE, r.top - PANEL_GAP - height) : r.bottom + PANEL_GAP;
  el.style.left = `${Math.round(start + inset)}px`;
  el.style.top = `${Math.round(top)}px`;
  el.toggleAttribute("data-up", up);
}

function CalendarIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 2V6M8 2V6" />
      <path d="M13 4H11C7.23 4 5.34 4 4.17 5.17C3 6.34 3 8.23 3 12V14C3 17.77 3 19.66 4.17 20.83C5.34 22 7.23 22 11 22H13C16.77 22 18.66 22 19.83 20.83C21 19.66 21 17.77 21 14V12C21 8.23 21 6.34 19.83 5.17C18.66 4 16.77 4 13 4Z" />
      <path d="M3 10H21" />
      <path d="M12 14H12.01M12 18H12.01M7.5 14H7.51M7.5 18H7.51M16.5 14H16.51" strokeWidth="2" />
    </svg>
  );
}

function ArrowIcon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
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

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 9C18 9 13.58 15 12 15C10.42 15 6 9 6 9" />
    </svg>
  );
}
