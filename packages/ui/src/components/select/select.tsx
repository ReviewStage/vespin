import {
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { joinRefs } from "../../join-refs.js";
import { REPLAY_PRIVATE, ReplayWords } from "../../session-replay-marks.js";
import {
  POPOVER_ALIGN,
  POPOVER_GAP,
  POPOVER_SIDE,
  popoverPlace,
} from "../anchored-popover/popover-place.js";
import { usePressAway } from "../anchored-popover/press-away.js";
import { usePhoneSettingsRows } from "../settings-row/settings-rows-look.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";

export type SelectOption = {
  value: string;
  label: string;
  description?: string | undefined;
  icon?: ReactNode;
  disabled?: boolean | undefined;
  masked?: boolean | undefined;
  act?: string | undefined;
};

type SelectSize = "sm" | "md" | "lg";

export type SelectTriggerProps = Omit<ComponentPropsWithRef<"button">, "type" | "value"> & {
  size?: SelectSize | undefined;
  icon?: ReactNode;
  empty?: boolean | undefined;
};

export function SelectTrigger({
  size = "md",
  icon,
  empty = false,
  className,
  children,
  ...button
}: SelectTriggerProps): React.JSX.Element {
  return (
    <button
      type="button"
      {...button}
      className={cn("ui-select__trigger", className)}
      data-size={size}
    >
      {icon != null && (
        <span className="ui-select__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="ui-select__value" data-empty={empty ? "" : undefined}>
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate className="block">
          {children}
        </Text>
      </span>
      <span className="ui-select__chevron" aria-hidden="true">
        <ChevronIcon />
      </span>
    </button>
  );
}

export type SelectProps = Omit<
  SelectTriggerProps,
  "children" | "defaultValue" | "empty" | "icon" | "onChange" | "onClick" | "onKeyDown" | "role"
> & {
  options: readonly SelectOption[];
  value?: string | null | undefined;
  defaultValue?: string | null | undefined;
  onChange?: ((value: string, option: SelectOption) => void) | undefined;
  placeholder?: string | undefined;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean | undefined;
  locked?: string | undefined;
  required?: boolean | undefined;
};

export function Select({
  options,
  value: valueProp,
  defaultValue = null,
  onChange,
  placeholder = "Choose",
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
  locked,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
  "aria-invalid": ariaInvalid,
  ref,
  ...button
}: SelectProps): React.JSX.Element {
  const autoId = useId();
  const triggerId = id ?? `${autoId}-trigger`;
  const listId = `${autoId}-list`;
  const labelId = `${autoId}-label`;
  const messageId = `${autoId}-message`;
  const optionId = (i: number) => `${autoId}-option-${i}`;

  const [own, setOwn] = useState<string | null>(defaultValue);
  const value = valueProp !== undefined ? valueProp : own;
  const chosen = options.find((o) => o.value === value) ?? null;

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const [place, setPlace] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    up: boolean;
  } | null>(null);

  const [glow, setGlow] = useState<{ top: number; height: number } | null>(null);

  const trigger = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const typed = useRef({ text: "", at: 0 });

  const message = shows(error) ? error : shows(hint) ? hint : null;
  const inert = disabled || locked !== undefined;
  const phone = usePhoneSettingsRows();
  const narrowest = options.some((o) => o.description) ? 280 : phone ? 220 : 180;
  const enabled = (i: number) => options[i] !== undefined && !options[i].disabled;

  const first = () => options.findIndex((o) => !o.disabled);

  const last = () => {
    for (let i = options.length - 1; i >= 0; i--) if (enabled(i)) return i;

    return -1;
  };

  const step = (from: number, dir: 1 | -1) => {
    for (let i = from + dir; i >= 0 && i < options.length; i += dir) if (enabled(i)) return i;

    return from;
  };

  const show = (at?: number) => {
    if (inert || !options.length) return;
    const chosenAt = options.findIndex((o) => o.value === value);
    setActive(at ?? (enabled(chosenAt) ? chosenAt : first()));
    setOpen(true);
  };

  const hide = (focusBack = true) => {
    setOpen(false);
    setGlow(null);
    setPlace(null);

    if (focusBack) trigger.current?.focus({ preventScroll: true });
  };

  const pick = (i: number) => {
    const o = options[i];

    if (!o || o.disabled) return;

    if (valueProp === undefined) setOwn(o.value);

    if (o.value !== value || o.act !== undefined) onChange?.(o.value, o);
    hide();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const el = list.current;

    if (el && "showPopover" in el && !el.matches(":popover-open")) el.showPopover();

    const measure = () => {
      const t = trigger.current;

      if (!t) return;
      const r = t.getBoundingClientRect();
      const width = Math.max(r.width, narrowest);
      const want = Math.min(list.current?.scrollHeight ?? 280, 288);

      const fieldAsWideAsList = {
        left: r.left,
        top: r.top,
        right: r.left + width,
        bottom: r.bottom,
      };

      const next = popoverPlace({
        anchor: fieldAsWideAsList,
        room: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
        width,
        height: Math.min(want, 160),
        align: POPOVER_ALIGN.START,
        side: POPOVER_SIDE.BELOW,
      });

      const up = next.side === POPOVER_SIDE.ABOVE;
      setPlace({
        top: up ? r.top - POPOVER_GAP : r.bottom + POPOVER_GAP,
        left: r.left + next.inset,
        width: next.width,
        maxHeight: Math.max(120, Math.min(288, next.room)),
        up,
      });
    };

    measure();

    const update = (e: Event) => {
      if (!(e.target instanceof Node && el?.contains(e.target))) measure();
    };

    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);

    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);

      if (el && "hidePopover" in el && el.matches(":popover-open")) el.hidePopover();
    };
  }, [open, narrowest]);

  usePressAway(list, () => trigger.current, { onPressAway: open ? () => hide(false) : undefined });

  useLayoutEffect(() => {
    if (!open || active < 0) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);

    if (!row) return;
    setGlow({ top: row.offsetTop, height: row.offsetHeight });
    row.scrollIntoView({ block: "nearest" });
  }, [active, open, place]);

  const typeahead = (e: KeyboardEvent) => {
    e.stopPropagation();
    const { key } = e;
    const now = Date.now();
    typed.current.text = now - typed.current.at > 700 ? key : typed.current.text + key;
    typed.current.at = now;
    const q = typed.current.text.toLowerCase();
    const start = open ? active : options.findIndex((o) => o.value === value);

    const order = [...options.keys()].map(
      (k) => (k + start + (q.length === 1 ? 1 : 0) + options.length) % options.length,
    );

    const hit = order.find((i) => enabled(i) && options[i]?.label.toLowerCase().startsWith(q));

    if (hit === undefined) return;

    if (open) setActive(hit);
    else if (options[hit]?.act !== undefined) show(hit);
    else pick(hit);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (inert) return;

    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        show();
      } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) typeahead(e);

      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => step(a, 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((a) => step(a, -1));
        break;
      case "Home":
      case "PageUp":
        e.preventDefault();
        setActive(first());
        break;
      case "End":
      case "PageDown":
        e.preventDefault();
        setActive(last());
        break;
      case "Enter":
      case " ":
        e.preventDefault();

        if (e.key === " " && Date.now() - typed.current.at < 700) typeahead(e);
        else pick(active);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        hide();
        break;
      case "Tab":
        hide(false);
        break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) typeahead(e);
    }
  };

  return (
    <div className={cn("ui-select", className)}>
      {label != null && (
        <div className="ui-select__head">
          <label className="ui-select__label" id={labelId} htmlFor={triggerId}>
            {label}
          </label>
          {optional && <span className="ui-select__optional">Optional</span>}
        </div>
      )}
      <Tooltip label={open ? undefined : locked}>
        <SelectTrigger
          {...button}
          ref={joinRefs(trigger, ref)}
          id={triggerId}
          size={size}
          icon={chosen?.icon}
          empty={!chosen}
          title={chosen?.masked ? undefined : chosen?.label}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
          aria-label={ariaLabel}
          aria-labelledby={
            ariaLabel ? undefined : label != null ? `${labelId} ${triggerId}` : undefined
          }
          aria-describedby={cn(describedBy, message ? messageId : undefined) || undefined}
          aria-invalid={shows(error) || ariaInvalid || undefined}
          aria-required={required || undefined}
          aria-disabled={locked === undefined ? undefined : true}
          disabled={disabled}
          onClick={() => (open ? hide() : show())}
          onKeyDown={onKeyDown}
        >
          <ReplayWords masked={chosen?.masked}>{chosen ? chosen.label : placeholder}</ReplayWords>
        </SelectTrigger>
      </Tooltip>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      {open && (
        <div
          ref={list}
          id={listId}
          className="ui-select__list"
          role="listbox"
          aria-labelledby={label != null ? labelId : undefined}
          aria-label={label == null ? (ariaLabel ?? placeholder) : undefined}
          popover="manual"
          data-up={place?.up || undefined}
          style={
            place
              ? {
                  top: place.up ? undefined : place.top,
                  bottom: place.up ? window.innerHeight - place.top : undefined,
                  left: place.left,
                  width: place.width,
                  maxHeight: place.maxHeight,
                }
              : undefined
          }
          onPointerLeave={() => setActive(-1)}
        >
          {glow && (
            <span
              className="ui-select__glow"
              aria-hidden="true"
              style={{ transform: `translateY(${glow.top}px)`, height: glow.height }}
            />
          )}
          {options.map((o, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps the focus and reads the keys.
            // biome-ignore lint/a11y/useFocusableInteractive: the field names the active option through aria-activedescendant.
            <div
              key={o.value}
              id={optionId(i)}
              className={cn("ui-select__option", o.masked && REPLAY_PRIVATE)}
              role="option"
              data-index={i}
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              data-active={i === active || undefined}
              onPointerMove={() => o.disabled || i === active || setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              {o.icon && (
                <span className="ui-select__icon" aria-hidden="true">
                  {o.icon}
                </span>
              )}
              <span className="ui-select__text">
                <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate>
                  {o.label}
                </Text>
                {o.description && <span className="ui-select__option-hint">{o.description}</span>}
              </span>
              {o.act && <span className="ui-select__act">{o.act}</span>}
              <span className="ui-select__check" aria-hidden="true">
                {o.value === value && <CheckIcon />}
              </span>
            </div>
          ))}
        </div>
      )}
      {message && (
        <p
          className="ui-select__message"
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

const shows = (v: ReactNode) => v != null && v !== true && v !== false && v !== "";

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
      <path d="m7 10 5 5 5-5" />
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
      <path className="ui-select__tick" d="M5 12.5 9.5 17 19 7" pathLength={1} />
    </svg>
  );
}
