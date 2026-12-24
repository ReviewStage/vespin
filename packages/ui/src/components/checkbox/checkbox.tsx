import {
  type ComponentPropsWithRef,
  type ReactNode,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { cn } from "../../cn.js";
import { joinRefs } from "../../join-refs.js";
import { ignoredByReplay } from "../../session-replay-marks.js";
import { CheckboxBox } from "./checkbox-box.js";

export const CHECKBOX_VARIANT = {
  PLAIN: "plain",
  CARD: "card",
} as const;

export type CheckboxVariant = (typeof CHECKBOX_VARIANT)[keyof typeof CHECKBOX_VARIANT];

export type CheckboxProps = Omit<
  ComponentPropsWithRef<"input">,
  "type" | "size" | "children" | "checked" | "defaultChecked"
> & {
  checked: boolean;
  label?: ReactNode;
  description?: ReactNode;
  indeterminate?: boolean;
  error?: ReactNode;
  variant?: CheckboxVariant;
};

export function Checkbox({
  label,
  description,
  indeterminate = false,
  error,
  variant = CHECKBOX_VARIANT.PLAIN,
  className,
  id,
  checked,
  disabled,
  readOnly,
  onChange,
  ref,
  "aria-describedby": describedBy,
  ...rest
}: CheckboxProps): React.JSX.Element {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const labelId = `${autoId}-label`;
  const descId = `${autoId}-desc`;
  const errorId = `${autoId}-error`;
  const input = useRef<HTMLInputElement | null>(null);
  const showsError = error != null && error !== true && error !== false && error !== "";

  const inputRef = useMemo(() => joinRefs(ref, input, ignoredByReplay), [ref]);

  useLayoutEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <div
      className={cn("ui-chk", className)}
      data-variant={variant}
      data-checked={checked || undefined}
      data-invalid={showsError || undefined}
      data-disabled={disabled || undefined}
      data-read-only={readOnly || undefined}
    >
      <label className="ui-chk__row" htmlFor={inputId}>
        <span className="ui-chk__control">
          <input
            aria-labelledby={
              label != null && rest["aria-label"] === undefined ? labelId : undefined
            }
            {...rest}
            ref={inputRef}
            id={inputId}
            type="checkbox"
            className="ui-chk__input"
            checked={checked}
            disabled={disabled}
            readOnly={readOnly}
            aria-readonly={readOnly || undefined}
            aria-invalid={showsError || undefined}
            aria-describedby={
              [describedBy, description ? descId : null, showsError ? errorId : null]
                .filter(Boolean)
                .join(" ") || undefined
            }
            onChange={(event) => {
              event.target.indeterminate = indeterminate;

              if (!readOnly) onChange?.(event);
            }}
          />
          <CheckboxBox />
        </span>
        {(label != null || description != null) && (
          <span className="ui-chk__text">
            {label != null && (
              <span className="ui-chk__label" id={labelId}>
                {label}
              </span>
            )}
            {description != null && (
              <span className="ui-chk__desc" id={descId}>
                {description}
              </span>
            )}
          </span>
        )}
      </label>
      {showsError && (
        <p className="ui-chk__error" id={errorId} aria-live="polite">
          {error}
        </p>
      )}
    </div>
  );
}
