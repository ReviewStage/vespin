import {
  type ComponentPropsWithRef,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { joinRefs } from "../../join-refs.js";

type TextAreaFrameProps = {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean | undefined;
  counter?: boolean | undefined;
  length: number;
  maxLength?: number | undefined;
  invalid?: boolean | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  expandable?: boolean | undefined;
  expanded?: boolean | undefined;
  onToggle?: (() => void) | undefined;
  inputId: string;
  messageId?: string | undefined;
  counterId?: string | undefined;
  className?: string | undefined;
  boxRef?: Ref<HTMLDivElement> | undefined;
  children: ReactNode;
};

type TextAreaProps = Omit<ComponentPropsWithRef<"textarea">, "rows"> &
  Pick<
    TextAreaFrameProps,
    "label" | "hint" | "error" | "optional" | "counter" | "expandable" | "expanded"
  > & {
    minRows?: number | undefined;
    maxRows?: number | undefined;
    expandedRows?: number | undefined;
    onExpandedChange?: ((expanded: boolean) => void) | undefined;
    onSubmitShortcut?: ((value: string) => void) | undefined;
    inputClassName?: string | undefined;
  };

export function TextArea({
  label,
  hint,
  error,
  optional = false,
  counter = false,
  minRows = 3,
  maxRows = 10,
  expandable = false,
  expandedRows = 16,
  expanded: expandedProp,
  onExpandedChange,
  onSubmitShortcut,
  className,
  inputClassName,
  id,
  value,
  defaultValue,
  onChange,
  onKeyDown,
  disabled,
  readOnly,
  maxLength,
  ref,
  "aria-describedby": describedBy,
  ...rest
}: TextAreaProps): React.JSX.Element {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const messageId = `${autoId}-message`;
  const counterId = `${autoId}-count`;
  const area = useRef<HTMLTextAreaElement | null>(null);

  const [own, setOwn] = useState(String(defaultValue ?? ""));
  const text = value !== undefined && value !== null ? String(value) : own;

  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = expandable && (expandedProp ?? ownExpanded);

  const invalid =
    Boolean(error) || rest["aria-invalid"] === true || rest["aria-invalid"] === "true";

  const message = shows(error) || shows(hint);
  const showCount = counter && maxLength !== undefined;

  const fallbackName =
    label == null && !rest["aria-label"] && !rest["aria-labelledby"] ? rest.placeholder : undefined;

  const fitHeight = useCallback(() => {
    const el = area.current;

    if (!el) return;
    const cs = getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || 20;
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const min = (expanded ? Math.max(expandedRows, minRows) : minRows) * line + pad;

    const max =
      (expanded ? Math.max(expandedRows, maxRows) : Math.max(maxRows, minRows)) * line + pad;

    el.style.height = "auto";
    const needed = el.scrollHeight;
    el.style.height = `${Math.min(Math.max(needed, min), max)}px`;
    el.style.overflowY = needed > max + 1 ? "auto" : "hidden";
  }, [expanded, minRows, maxRows, expandedRows]);

  useLayoutEffect(fitHeight, [fitHeight, text]);

  useEffect(() => {
    const el = area.current;

    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;

    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitHeight();
    });

    const mq = window.matchMedia("(pointer: coarse)");
    mq.addEventListener("change", fitHeight);
    ro.observe(el);

    return () => {
      ro.disconnect();
      mq.removeEventListener("change", fitHeight);
    };
  }, [fitHeight]);

  useEffect(() => {
    const form = area.current?.form;

    if (!form || value !== undefined) return;
    const onReset = () => window.setTimeout(() => setOwn(area.current?.value ?? ""));
    form.addEventListener("reset", onReset);

    return () => form.removeEventListener("reset", onReset);
  }, [value]);

  const toggle = () => {
    const next = !expanded;

    if (expandedProp === undefined) setOwnExpanded(next);
    onExpandedChange?.(next);
  };

  return (
    <TextAreaFrame
      label={label}
      hint={hint}
      error={error}
      optional={optional}
      counter={counter}
      length={text.length}
      maxLength={maxLength}
      invalid={invalid}
      disabled={disabled}
      readOnly={readOnly}
      expandable={expandable}
      expanded={expanded}
      onToggle={toggle}
      inputId={inputId}
      messageId={messageId}
      counterId={counterId}
      className={className}
    >
      <textarea
        {...rest}
        ref={joinRefs(area, ref)}
        id={inputId}
        className={["ui-ta__input", inputClassName].filter(Boolean).join(" ")}
        rows={minRows}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        dir={rest.dir ?? "auto"}
        aria-label={rest["aria-label"] ?? fallbackName}
        aria-invalid={invalid || undefined}
        aria-describedby={
          [describedBy, message ? messageId : null, showCount ? counterId : null]
            .filter(Boolean)
            .join(" ") || undefined
        }
        aria-keyshortcuts={
          onSubmitShortcut ? "Meta+Enter Control+Enter" : rest["aria-keyshortcuts"]
        }
        onChange={(e) => {
          if (value === undefined) setOwn(e.target.value);
          onChange?.(e);
        }}
        onKeyDown={(e) => {
          if (
            onSubmitShortcut &&
            e.key === "Enter" &&
            (e.metaKey || e.ctrlKey) &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            onSubmitShortcut(e.currentTarget.value);
          }

          onKeyDown?.(e);
        }}
      />
    </TextAreaFrame>
  );
}

export function TextAreaFrame({
  label,
  hint,
  error,
  optional = false,
  counter = false,
  length,
  maxLength,
  invalid = false,
  disabled = false,
  readOnly = false,
  expandable = false,
  expanded = false,
  onToggle,
  inputId,
  messageId,
  counterId,
  className,
  boxRef,
  children,
}: TextAreaFrameProps): React.JSX.Element {
  const message = shows(error) ? error : shows(hint) ? hint : null;

  return (
    <div
      className={["ui-ta", className].filter(Boolean).join(" ")}
      data-invalid={invalid || undefined}
      data-disabled={disabled || undefined}
      data-readonly={readOnly || undefined}
      data-expandable={expandable || undefined}
      data-expanded={expanded || undefined}
    >
      {label != null && (
        <div className="ui-ta__head">
          <label className="ui-ta__label" htmlFor={inputId}>
            {label}
          </label>
          {optional && <span className="ui-ta__optional">Optional</span>}
        </div>
      )}
      <div ref={boxRef} className="ui-ta__box">
        {children}
        {expandable && !disabled && (
          <button
            type="button"
            className="ui-ta__expand"
            aria-label={expanded ? "Less room" : "More room"}
            aria-pressed={expanded}
            aria-controls={inputId}
            onClick={onToggle}
          >
            <span className="ui-ta__swap" key={expanded ? "less" : "more"}>
              {expanded ? <CollapseIcon /> : <ExpandIcon />}
            </span>
          </button>
        )}
      </div>
      {(message || (counter && maxLength !== undefined)) && (
        <div className="ui-ta__foot">
          <p
            className="ui-ta__message"
            id={messageId}
            key={shows(error) ? "error" : "hint"}
            dir="auto"
            aria-live={shows(error) ? "polite" : undefined}
          >
            {message}
          </p>
          {counter && maxLength !== undefined && (
            <span
              className="ui-ta__count"
              id={counterId}
              data-full={length === maxLength || undefined}
              data-over={length > maxLength || undefined}
            >
              {length.toLocaleString()}/{maxLength.toLocaleString()}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

const shows = (v: ReactNode) => v != null && v !== true && v !== false && v !== "";

function ExpandIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16.5 3h4.5v4.5M21 3l-6 6M7.5 21H3v-4.5M3 21l6-6" />
    </svg>
  );
}

function CollapseIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14.5 5v4.5H19M14.5 9.5 20 4M9.5 19v-4.5H5M9.5 14.5 4 20" />
    </svg>
  );
}
