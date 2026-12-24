import { Predicate } from "effect";
import {
  type ComponentPropsWithRef,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { joinRefs } from "../../join-refs.js";
import { MOTION_TOKEN, tokenTiming } from "../../motion-timing.js";

export type NumberInputProps = Omit<
  ComponentPropsWithRef<"input">,
  "type" | "size" | "prefix" | "value" | "defaultValue" | "onChange" | "min" | "max" | "step"
> & {
  value?: number | null;
  defaultValue?: number | null;
  onValueChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  largeStep?: number;
  unit?: ReactNode;
  prefix?: ReactNode;
  locale?: string;
  formatOptions?: Intl.NumberFormatOptions;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  size?: "sm" | "md" | "lg";
  inputClassName?: string;
};

export function NumberInput({
  value,
  defaultValue = null,
  onValueChange,
  min,
  max,
  step = 1,
  largeStep,
  unit,
  prefix,
  locale,
  formatOptions,
  label,
  hint,
  error,
  optional = false,
  size = "md",
  className,
  inputClassName,
  id,
  name,
  form,
  disabled,
  readOnly,
  placeholder,
  onKeyDown,
  onBlur,
  ref,
  "aria-describedby": describedBy,
  ...rest
}: NumberInputProps) {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const messageId = `${autoId}-message`;
  const input = useRef<HTMLInputElement | null>(null);

  const [own, setOwn] = useState<number | null>(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? value : own;
  const num = current != null && Number.isFinite(current) ? current : null;
  const [draft, setDraft] = useState<string | null>(null);

  const stepSize = step > 0 && Number.isFinite(step) ? step : 1;
  const bigStep = largeStep && largeStep > 0 ? largeStep : stepSize * 10;
  const lo = min ?? -Infinity;
  const hi = max ?? Infinity;

  const fmt = useMemo(() => {
    try {
      return new Intl.NumberFormat(locale, formatOptions);
    } catch {
      return new Intl.NumberFormat(undefined, formatOptions);
    }
  }, [locale, formatOptions]);

  const percent = formatOptions?.style === "percent";
  const marks = useMemo(() => separators(fmt), [fmt]);

  const shown = draft ?? (num === null ? "" : fmt.format(num));

  const invalid =
    Boolean(error) || rest["aria-invalid"] === true || rest["aria-invalid"] === "true";

  const message = shows(error) ? error : shows(hint) ? hint : null;
  const scale = SIZES.includes(size) ? size : "md";

  const fallbackName =
    label == null &&
    !rest["aria-label"] &&
    !rest["aria-labelledby"] &&
    Predicate.isString(placeholder)
      ? placeholder
      : undefined;

  const clamp = (v: number) => Math.min(hi, Math.max(lo, v));

  const set = (next: number | null) => {
    if (!controlled) setOwn(next);

    if (next !== num) onValueChange?.(next);
  };

  const read = (text: string): number | null => {
    let t = text.replace(/[\s  ]/g, "");

    if (t === "") return null;

    if (marks.group) t = t.split(marks.group).join("");

    if (marks.decimal !== ".") t = t.split(marks.decimal).join(".");
    const negative = /^[-−]|[-−]$|^\(.*\)$/.test(t);
    t = t.replace(/[^\d.]/g, "");

    if (t === "" || t === "." || (t.match(/\./g)?.length ?? 0) > 1) return NaN;
    const n = Number(t) * (negative ? -1 : 1);

    return percent ? n / 100 : n;
  };

  const commit = () => {
    if (draft === null) return;
    const parsed = read(draft);
    setDraft(null);

    if (parsed === null) return set(null);

    if (!Number.isFinite(parsed)) return;
    set(clamp(round(parsed, stepSize)));
  };

  const nudge = (dir: 1 | -1, by = stepSize) => {
    if (disabled || readOnly) return;
    const typed = draft !== null ? read(draft) : num;
    const base = typed !== null && Number.isFinite(typed) ? typed : null;
    const origin = Number.isFinite(lo) ? lo : 0;
    let next: number;

    if (base === null) next = clamp(Number.isFinite(lo) ? lo : 0);
    else if (by !== stepSize)
      next = clamp(
        round(origin + Math.round((base + dir * by - origin) / stepSize) * stepSize, stepSize),
      );
    else {
      const k = (base - origin) / by;
      const snapped = dir > 0 ? Math.floor(k + 1e-9) + 1 : Math.ceil(k - 1e-9) - 1;
      next = clamp(round(origin + snapped * by, by));
    }

    setDraft(null);

    if (next === base) {
      if (draft !== null) set(next);

      return;
    }

    set(next);
    roll(input.current, dir);
  };

  const atMin = num !== null && num <= lo;
  const atMax = num !== null && num >= hi;
  const hold = useRef<{ timer: number; dir: 1 | -1 } | null>(null);

  const stop = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };

  const nudgeRef = useRef(nudge);
  nudgeRef.current = nudge;

  const press = (dir: 1 | -1) => {
    stop();
    nudgeRef.current(dir);

    const tick = (delay: number) => {
      hold.current = {
        dir,
        timer: window.setTimeout(() => {
          nudgeRef.current(dir);
          tick(delay >= 400 ? 120 : Math.max(40, delay * 0.9));
        }, delay),
      };
    };

    tick(400);
  };

  useEffect(() => stop, []);
  useEffect(() => {
    if (hold.current && ((hold.current.dir > 0 && atMax) || (hold.current.dir < 0 && atMin)))
      stop();
  }, [atMax, atMin]);

  const unitText = Predicate.isString(unit) ? unit : "";

  const valueText =
    num === null
      ? undefined
      : `${Predicate.isString(prefix) ? prefix : ""}${fmt.format(num)}${unitText ? ` ${unitText}` : ""}`;

  const stepper = (dir: 1 | -1) => {
    const blocked = disabled || readOnly || (dir > 0 ? atMax : atMin);

    return (
      <button
        type="button"
        className="ui-number-input__step"
        tabIndex={-1}
        aria-label={dir > 0 ? "Increase" : "Decrease"}
        aria-controls={inputId}
        aria-disabled={blocked || undefined}
        disabled={disabled}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();

          if (!blocked) press(dir);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (e.detail === 0 && !blocked) nudge(dir);
        }}
      >
        {dir > 0 ? <PlusIcon /> : <MinusIcon />}
      </button>
    );
  };

  return (
    <div
      className={["ui-number-input", className].filter(Boolean).join(" ")}
      data-size={scale}
      data-invalid={invalid || undefined}
      data-disabled={disabled || undefined}
      data-readonly={readOnly || undefined}
    >
      {label != null && (
        <div className="ui-number-input__head">
          <label className="ui-number-input__label" htmlFor={inputId}>
            {label}
          </label>
          {optional && <span className="ui-number-input__optional">Optional</span>}
        </div>
      )}
      <div
        className="ui-number-input__box"
        onPointerDown={(e) => {
          if (
            e.target === input.current ||
            (e.target instanceof Element && e.target.closest("button"))
          )
            return;
          e.preventDefault();
          input.current?.focus();
        }}
      >
        {prefix != null && (
          <span className="ui-number-input__affix" data-side="start">
            {prefix}
          </span>
        )}
        <input
          {...rest}
          ref={joinRefs(input, ref)}
          id={inputId}
          className={["ui-number-input__input", inputClassName].filter(Boolean).join(" ")}
          type="text"
          inputMode={
            lo < 0
              ? "text"
              : !Number.isInteger(stepSize) || marks.decimals || percent
                ? "decimal"
                : "numeric"
          }
          role="spinbutton"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={shown}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          form={form}
          aria-label={rest["aria-label"] ?? fallbackName}
          aria-valuenow={num ?? undefined}
          aria-valuemin={Number.isFinite(lo) ? lo : undefined}
          aria-valuemax={Number.isFinite(hi) ? hi : undefined}
          aria-valuetext={valueText}
          aria-invalid={invalid || undefined}
          aria-describedby={
            [describedBy, message ? messageId : null].filter(Boolean).join(" ") || undefined
          }
          style={{
            width: `calc(${Math.max(2, (shown || placeholder || "").length)}ch + 2px)`,
            ...rest.style,
          }}
          onChange={(e) => setDraft(e.target.value.replace(ALLOWED, ""))}
          onBlur={(e) => {
            commit();
            onBlur?.(e);
          }}
          onKeyDown={(e) => {
            onKeyDown?.(e);

            if (e.defaultPrevented || e.nativeEvent.isComposing) return;

            const keys = new Map<string, () => void>([
              ["ArrowUp", () => nudge(1)],
              ["ArrowDown", () => nudge(-1)],
              ["PageUp", () => nudge(1, bigStep)],
              ["PageDown", () => nudge(-1, bigStep)],
              ["Enter", () => commit()],
              ["Escape", () => setDraft(null)],
            ]);

            if (Number.isFinite(lo))
              keys.set("Home", () => {
                setDraft(null);
                set(lo);
                roll(input.current, -1);
              });

            if (Number.isFinite(hi))
              keys.set("End", () => {
                setDraft(null);
                set(hi);
                roll(input.current, 1);
              });

            const run = keys.get(e.key);

            if (!run || readOnly) return;

            if (e.key === "Escape" && draft === null) return;

            if (e.key !== "Enter") e.preventDefault();

            if (e.key === "Escape") e.stopPropagation();
            run();
          }}
        />
        {unit != null && (
          <span className="ui-number-input__affix" data-side="end">
            {unit}
          </span>
        )}
        <span className="ui-number-input__steps">
          {stepper(-1)}
          {stepper(1)}
        </span>
      </div>
      {name && (
        <input type="hidden" name={name} form={form} value={num ?? ""} disabled={disabled} />
      )}
      {message && (
        <p
          className="ui-number-input__message"
          id={messageId}
          key={shows(error) ? "error" : "hint"}
          dir="auto"
          aria-live={shows(error) ? "polite" : undefined}
        >
          {message}
        </p>
      )}
    </div>
  );
}

const SIZES = ["sm", "md", "lg"];
const ALLOWED = /[^\d.,'’\s  \-−%]/g;
const shows = (v: ReactNode) => v != null && !Predicate.isBoolean(v) && v !== "";

function separators(fmt: Intl.NumberFormat) {
  const parts = fmt.formatToParts(-12345.6789);

  return {
    group: parts.find((p) => p.type === "group")?.value ?? "",
    decimal: parts.find((p) => p.type === "decimal")?.value ?? ".",
    decimals: (fmt.resolvedOptions().minimumFractionDigits ?? 0) > 0,
  };
}

function round(v: number, step: number) {
  const places = Math.max(10, (String(step).split(".")[1] ?? "").length);

  return Number(v.toFixed(Math.min(places, 15)));
}

function roll(el: HTMLInputElement | null, dir: 1 | -1) {
  if (!el) return;
  const timing = tokenTiming(el, MOTION_TOKEN.DURATION_PANE, "--ui-number-input-ease");

  if (timing === undefined) return;
  el.animate(
    [
      { transform: `translateY(${dir * 5}px)`, opacity: 0.35, filter: "blur(1.5px)" },
      { transform: "none", opacity: 1, filter: "none" },
    ],
    timing,
  );
}

function MinusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M20 12H4" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 4v16M20 12H4" />
    </svg>
  );
}
