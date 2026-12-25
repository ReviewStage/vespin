import { Array as Arr } from "effect";
import { type ReactNode, useState } from "react";
import { cn } from "../../cn.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import {
  ROVING_ORIENTATION,
  ROVING_STOP,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";

export const TOGGLE_GROUP_TYPE = {
  SINGLE: "single",
  MULTIPLE: "multiple",
} as const;

export const TOGGLE_GROUP_VARIANT = {
  TRAY: "tray",
  BUTTONS: "buttons",
} as const;

export type ToggleGroupVariant = (typeof TOGGLE_GROUP_VARIANT)[keyof typeof TOGGLE_GROUP_VARIANT];

export const TOGGLE_GROUP_SIZE = {
  SM: "sm",
  MD: "md",
  LG: "lg",
} as const;

export type ToggleGroupSize = (typeof TOGGLE_GROUP_SIZE)[keyof typeof TOGGLE_GROUP_SIZE];

export interface ToggleGroupItem<Value extends string = string> {
  readonly value: Value;
  readonly label?: ReactNode;
  readonly icon?: ReactNode;
  readonly badge?: ReactNode;
  readonly ariaLabel?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly replayMasked?: boolean | undefined;
}

interface Shared<Value extends string> {
  items: readonly ToggleGroupItem<Value>[];
  size?: ToggleGroupSize | undefined;
  variant?: ToggleGroupVariant | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  "aria-label"?: string | undefined;
  "aria-labelledby"?: string | undefined;
  "aria-describedby"?: string | undefined;
}

interface MultipleProps<Value extends string> extends Shared<Value> {
  type?: typeof TOGGLE_GROUP_TYPE.MULTIPLE | undefined;
  value: readonly Value[];
  onChange: (value: readonly Value[]) => void;
}

interface SingleProps<Value extends string> extends Shared<Value> {
  type: typeof TOGGLE_GROUP_TYPE.SINGLE;
  value: Value | undefined;
  onChange: (value: Value | undefined) => void;
}

export type ToggleGroupProps<Value extends string = string> =
  | MultipleProps<Value>
  | SingleProps<Value>;

function toList<Value extends string>(value: Value | readonly Value[] | undefined) {
  if (value === undefined) return [];

  return Arr.ensure(value);
}

export function ToggleGroup<Value extends string>(
  props: ToggleGroupProps<Value>,
): React.JSX.Element {
  const {
    items,
    size = TOGGLE_GROUP_SIZE.MD,
    variant = TOGGLE_GROUP_VARIANT.TRAY,
    disabled = false,
    readOnly = false,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledby,
    "aria-describedby": ariaDescribedby,
  } = props;

  const on: readonly Value[] = toList(props.value);
  const [focused, setFocused] = useState<Value | undefined>(undefined);

  const toggle = (value: Value) => {
    if (readOnly) return;
    const pressed = on.includes(value);

    if (props.type === TOGGLE_GROUP_TYPE.SINGLE) props.onChange(pressed ? undefined : value);
    else {
      props.onChange(
        items
          .map((item) => item.value)
          .filter((each) => (each === value ? !pressed : on.includes(each))),
      );
    }
  };

  const enabled = items.filter((item) => item.disabled !== true && !disabled && !readOnly);

  const stop = (
    enabled.find((item) => item.value === focused) ??
    enabled.find((item) => on.includes(item.value)) ??
    enabled[0]
  )?.value;

  const roving = useRovingKeys<HTMLDivElement>({
    orientation: ROVING_ORIENTATION.BOTH,
    stop: ROVING_STOP.NONE,
  });

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own box, and the group is named by its label.
    <div
      {...roving}
      role="group"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledby}
      aria-describedby={ariaDescribedby}
      aria-disabled={disabled || undefined}
      className="ui-toggle-group"
      data-size={size}
      data-variant={variant}
      data-disabled={disabled || undefined}
    >
      {items.map((item) => {
        const label = item.label ?? (item.icon === undefined ? item.value : undefined);
        const iconOnly = label === undefined;

        return (
          <button
            key={item.value}
            type="button"
            {...rovingItem()}
            className="ui-toggle-group-item"
            aria-pressed={on.includes(item.value)}
            aria-label={item.ariaLabel}
            aria-disabled={readOnly || undefined}
            title={iconOnly ? item.ariaLabel : undefined}
            data-icon-only={iconOnly || undefined}
            disabled={disabled || item.disabled === true}
            tabIndex={item.value === stop ? 0 : -1}
            onFocus={() => setFocused(item.value)}
            onClick={() => toggle(item.value)}
          >
            {item.icon === undefined ? null : (
              <span className="ui-toggle-group-icon" aria-hidden="true">
                {item.icon}
              </span>
            )}
            {label === undefined ? null : (
              <Text
                as={TEXT_ELEMENT.SPAN}
                variant={TEXT_VARIANT.INHERIT}
                truncate={variant === TOGGLE_GROUP_VARIANT.TRAY}
                className={cn(
                  "ui-toggle-group-label",
                  item.replayMasked === true && REPLAY_PRIVATE,
                )}
                dir="auto"
              >
                {label}
              </Text>
            )}
            {item.badge === undefined ? null : (
              <span className="ui-toggle-group-badge">{item.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
