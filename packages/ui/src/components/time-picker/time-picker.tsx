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
import {
  POPOVER_ALIGN,
  POPOVER_GAP,
  POPOVER_SIDE,
  popoverPlace,
} from "../anchored-popover/popover-place.js";
import { usePressAway } from "../anchored-popover/press-away.js";

export type TimePickerProps = {
  value?: string | null | undefined;
  defaultValue?: string | null | undefined;
  onChange?: ((value: string | null) => void) | undefined;
  step?: number | undefined;
  min?: string | undefined;
  max?: string | undefined;
  hourCycle?: 12 | 24 | undefined;
  locale?: string | undefined;
  placeholder?: string | undefined;
  label?: ReactNode | undefined;
  hint?: ReactNode | undefined;
  error?: ReactNode | undefined;
  optional?: boolean | undefined;
  size?: "sm" | "md" | "lg" | undefined;
  disabled?: boolean | undefined;
  name?: string | undefined;
  required?: boolean | undefined;
  id?: string | undefined;
  className?: string | undefined;
  "aria-label"?: string | undefined;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: boolean | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
};

const DAY = 24 * 60;
const pad = (n: number) => String(n).padStart(2, "0");

const fromValue = (v?: string | null) => {
  const m = v?.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);

  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);

  return h < 24 && mi < 60 ? h * 60 + mi : null;
};

const toValue = (t: number) => `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
const norm = (s: string) => s.toLowerCase().replace(/[.\s\u00a0\u202f]/g, "");

const ZEROS = [
  0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20,
  0x1040, 0x17e0, 0x1810, 0xff10,
];

const latinDigits = (s: string) =>
  s.replace(/\p{Nd}/gu, (c) => {
    const cp = c.codePointAt(0) ?? 0;
    const zero = ZEROS.find((z) => cp >= z && cp <= z + 9);

    return zero == null ? c : String(cp - zero);
  });

function safeLocale(locale?: string) {
  if (!locale) return undefined;

  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return undefined;
  }
}

function parseTime(text: string, am: Set<string>, pm: Set<string>): number | null {
  const t = latinDigits(text).trim().toLowerCase();

  if (!t) return null;
  let pre = "";
  let post = "";
  let h: number;
  let mi = 0;
  const a = t.match(/^(\D*?)\s*(\d{1,2})(?:\s*[:.h]\s*(\d{2}))?\s*(\D*)$/);
  const b = a ? null : t.match(/^(\D*?)\s*(\d{3,4})\s*(\D*)$/);

  if (a) {
    [, pre = "", , , post = ""] = a;
    h = Number(a[2]);
    mi = a[3] ? Number(a[3]) : 0;
  } else if (b) {
    [, pre = "", , post = ""] = b;
    h = Number(b[2]?.slice(0, -2));
    mi = Number(b[2]?.slice(-2));
  } else return null;
  const before = norm(pre);
  const after = norm(post);

  if (before && after) return null;
  const word = before || after;
  const period = !word ? null : am.has(word) ? "am" : pm.has(word) ? "pm" : undefined;

  if (period === undefined || mi > 59) return null;

  if (period) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (period === "pm" ? 12 : 0);
  } else if (h === 24 && mi === 0) h = 0;
  else if (h > 23) return null;

  return h * 60 + mi;
}

export function TimePicker({
  value: valueProp,
  defaultValue = null,
  onChange,
  step: stepProp = 15,
  min,
  max,
  hourCycle,
  locale,
  placeholder,
  label,
  hint,
  error,
  optional = false,
  size = "md",
  disabled = false,
  name,
  required,
  id,
  className,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  "aria-invalid": ariaInvalid,
  ref,
}: TimePickerProps): React.JSX.Element {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const labelId = `${autoId}-label`;
  const messageId = `${autoId}-message`;
  const optionId = (i: number) => `${autoId}-option-${i}`;

  const loc = safeLocale(locale);

  const { format, am, pm } = useMemo(() => {
    const twelve =
      hourCycle === 12 || hourCycle === 24
        ? hourCycle === 12
        : /h1[12]/.test(
            new Intl.DateTimeFormat(loc, { hour: "numeric" }).resolvedOptions().hourCycle ?? "",
          );

    const f = new Intl.DateTimeFormat(loc, {
      hour: twelve ? "numeric" : "2-digit",
      minute: "2-digit",
      hourCycle: twelve ? "h12" : "h23",
    });

    const period = (h: number) => {
      const part = new Intl.DateTimeFormat(loc, { hour: "numeric", hourCycle: "h12" })
        .formatToParts(new Date(2000, 0, 1, h))
        .find((p) => p.type === "dayPeriod");

      return part ? norm(part.value) : "";
    };

    return {
      format: (t: number) => f.format(new Date(2000, 0, 1, Math.floor(t / 60), t % 60)),
      am: new Set(["a", "am", period(1)].filter(Boolean)),
      pm: new Set(["p", "pm", period(13)].filter(Boolean)),
    };
  }, [loc, hourCycle]);

  const step = Number.isFinite(stepProp) ? Math.min(DAY, Math.max(1, Math.round(stepProp))) : 15;
  const minT = fromValue(min) ?? 0;
  const maxRaw = fromValue(max);
  const maxT = maxRaw != null && maxRaw >= minT ? maxRaw : DAY - 1;

  const times = useMemo(() => {
    const out: number[] = [];

    for (let t = minT; t <= maxT; t += step) out.push(t);

    return out;
  }, [minT, maxT, step]);

  const [own, setOwn] = useState<number | null>(() => fromValue(defaultValue));
  const value = valueProp !== undefined ? fromValue(valueProp) : own;
  const shown = value != null ? format(value) : "";

  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [glow, setGlow] = useState<{ top: number; height: number } | null>(null);
  const navigated = useRef(false);
  const before = useRef<number | null>(null);
  const center = useRef(false);

  const input = useRef<HTMLInputElement | null>(null);
  const inputRef = useMemo(() => joinRefs(input, ref), [ref]);
  const box = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const fieldText = editing ? text : shown;
  const invalid = Boolean(error) || ariaInvalid === true;
  const message = shows(error) ? error : shows(hint) ? hint : null;
  const scale = SIZES.includes(size) ? size : "md";

  const nearest = (t: number) => {
    const i = times.findIndex((x) => x >= t);

    return i < 0 ? times.length - 1 : i;
  };

  const now = () => {
    const d = new Date();

    return d.getHours() * 60 + d.getMinutes();
  };

  const show = (at?: number) => {
    if (disabled || !times.length) return;
    const exact = value != null ? times.indexOf(value) : -1;
    setActive(at ?? (exact >= 0 ? exact : nearest(value ?? now())));
    navigated.current = false;
    center.current = true;
    setOpen(true);
  };

  const hide = () => {
    setOpen(false);
    setGlow(null);
  };

  const report = (t: number | null) => {
    if (valueProp === undefined) setOwn(t);

    if (t !== value) onChange?.(t == null ? null : toValue(t));
  };

  const commit = (t: number | null) => {
    report(t);
    setEditing(false);
  };

  const pick = (i: number) => {
    const t = times[i];

    if (t === undefined) return;
    commit(t);
    hide();
  };

  const settle = () => {
    if (!editing) return;
    const t = text.trim() ? parseTime(text, am, pm) : null;

    if (!text.trim()) commit(null);
    else if (t != null && t >= minT && t <= maxT) commit(t);
    else setEditing(false);
  };

  const type = (next: string) => {
    if (!editing) before.current = value;
    setText(next);
    setEditing(true);
    navigated.current = false;

    if (!times.length) return;
    const t = next.trim() ? parseTime(next, am, pm) : null;
    report(t != null && t >= minT && t <= maxT ? t : before.current);
    const q = norm(latinDigits(next));

    const hit =
      t != null
        ? nearest(t)
        : q
          ? times.findIndex((x) => norm(latinDigits(format(x))).startsWith(q))
          : -1;

    if (!open) {
      center.current = true;
      setOpen(true);
    }

    if (hit >= 0) setActive(hit);
  };

  useLayoutEffect(() => {
    const el = list.current;

    if (!open || !el) return;

    if ("showPopover" in el && !el.matches(":popover-open")) el.showPopover();

    const update = (e?: Event) => {
      if (e?.type === "scroll" && e.target instanceof Node && el.contains(e.target)) return;

      if (box.current) place(el, box.current);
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
    if (!open || active < 0) return;
    const el = list.current;
    const row = el?.querySelector<HTMLElement>(`[data-index="${active}"]`);

    if (!el || !row) return;
    setGlow({ top: row.offsetTop, height: row.offsetHeight });

    if (center.current) {
      el.scrollTop = row.offsetTop - (el.clientHeight - row.offsetHeight) / 2;
      center.current = false;
    } else row.scrollIntoView({ block: "nearest" });
  }, [active, open]);
  usePressAway(list, () => box.current, { onPressAway: open ? hide : undefined });

  const move = (by: number) => {
    if (!open) return show();
    navigated.current = true;
    setActive((a) => Math.min(times.length - 1, Math.max(0, (a < 0 ? 0 : a) + by)));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    const page = Math.max(1, Math.round(60 / step));

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();

        if (e.altKey && !open) show();
        else move(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        move(-1);
        break;
      case "PageDown":
        if (!open) return;
        e.preventDefault();
        move(page);
        break;
      case "PageUp":
        if (!open) return;
        e.preventDefault();
        move(-page);
        break;
      case "Enter":
        if (open && navigated.current && active >= 0) {
          e.preventDefault();
          pick(active);
        } else if (editing || open) {
          e.preventDefault();
          settle();
          hide();
        }

        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          e.stopPropagation();
          hide();
        } else if (editing) {
          e.preventDefault();
          e.stopPropagation();
          commit(before.current);
        }

        break;
      case "Tab":
        hide();
        break;
    }
  };

  const ph = placeholder ?? format(9 * 60);

  return (
    <div
      className={["ui-tpk", className].filter(Boolean).join(" ")}
      data-size={scale}
      data-open={open || undefined}
      data-invalid={invalid || undefined}
      data-disabled={disabled || undefined}
    >
      {label != null && (
        <div className="ui-tpk__head">
          <label className="ui-tpk__label" id={labelId} htmlFor={inputId}>
            {label}
          </label>
          {optional && <span className="ui-tpk__optional">Optional</span>}
        </div>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a press on the box focuses its input. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the input reads the keys. */}
      <div ref={box} className="ui-tpk__box" onClick={() => input.current?.focus()}>
        <span className="ui-tpk__icon" aria-hidden="true">
          <ClockIcon />
        </span>
        <input
          ref={inputRef}
          id={inputId}
          className="ui-tpk__input"
          type="text"
          role="combobox"
          inputMode="text"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
          aria-label={ariaLabel}
          aria-describedby={message ? messageId : describedBy}
          aria-invalid={invalid || undefined}
          aria-required={required || undefined}
          placeholder={ph}
          disabled={disabled}
          value={fieldText}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          onPointerDown={() => !open && show()}
          onBlur={() => {
            settle();
            hide();
          }}
        />
        <button
          type="button"
          className="ui-tpk__toggle"
          tabIndex={-1}
          aria-label={open ? "Hide times" : "Show times"}
          disabled={disabled}
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            input.current?.focus();

            if (open) hide();
            else show();
          }}
        >
          <ChevronIcon />
        </button>
      </div>
      {name && <input type="hidden" name={name} value={value != null ? toValue(value) : ""} />}
      {open && (
        <div
          ref={list}
          id={listId}
          className="ui-tpk__list"
          role="listbox"
          aria-labelledby={label != null ? labelId : undefined}
          aria-label={label == null ? (ariaLabel ?? "Times") : undefined}
          popover="manual"
        >
          {glow && (
            <span
              className="ui-tpk__glow"
              aria-hidden="true"
              style={{ transform: `translateY(${glow.top}px)`, height: glow.height }}
            />
          )}
          {times.map((t, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the input reads the keys and names this option active.
            <div
              key={t}
              id={optionId(i)}
              className="ui-tpk__option"
              role="option"
              tabIndex={-1}
              data-index={i}
              aria-selected={t === value}
              data-active={i === active || undefined}
              onPointerMove={() => {
                navigated.current = true;

                if (i !== active) setActive(i);
              }}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              <span className="ui-tpk__time">{format(t)}</span>
              <span className="ui-tpk__check" aria-hidden="true">
                {t === value && <CheckIcon />}
              </span>
            </div>
          ))}
        </div>
      )}
      {message && (
        <p
          className="ui-tpk__message"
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

const LEAST_WIDTH = 120;
const LEAST_HEIGHT = 120;
const MOST_HEIGHT = 264;
const TURN_HEIGHT = 160;

function place(el: HTMLElement, field: HTMLElement) {
  const { left, top, right, bottom } = field.getBoundingClientRect();
  const wide = Math.max(right - left, LEAST_WIDTH);
  const asWideAsList = { left, top, right: left + wide, bottom };
  const want = Math.min(el.scrollHeight, MOST_HEIGHT);

  const { side, inset, width, room } = popoverPlace({
    anchor: asWideAsList,
    room: {
      left: 0,
      top: 0,
      right: document.documentElement.clientWidth || window.innerWidth,
      bottom: window.innerHeight,
    },
    width: wide,
    height: Math.min(want, TURN_HEIGHT),
    align: POPOVER_ALIGN.START,
    side: POPOVER_SIDE.BELOW,
  });

  const up = side === POPOVER_SIDE.ABOVE;
  const most = Math.max(LEAST_HEIGHT, Math.min(MOST_HEIGHT, room));
  el.style.width = `${width}px`;
  el.style.maxHeight = `${most}px`;
  el.style.left = `${Math.round(left + inset)}px`;
  el.style.top = `${Math.round(up ? top - POPOVER_GAP - Math.min(want, most) : bottom + POPOVER_GAP)}px`;
  el.toggleAttribute("data-up", up);
}

function ClockIcon() {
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
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8V12L14 14" />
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

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path className="ui-tpk__tick" d="M5 14L8.5 17.5L19 6.5" pathLength={1} />
    </svg>
  );
}
