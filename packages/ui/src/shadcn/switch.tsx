import { type ComponentPropsWithRef, type ReactNode, useId } from "react";
import { cn } from "../cn.js";
import { REPLAY_IGNORED_INPUT } from "../session-replay-marks.js";

export type ShadcnSwitchProps = Omit<ComponentPropsWithRef<"input">, "type" | "size" | "role"> & {
  label?: ReactNode;
  description?: ReactNode;
  placement?: "start" | "end";
  size?: "sm" | "md";
};

export function ShadcnSwitch({
  label,
  description,
  placement = "start",
  size = "md",
  className,
  id,
  disabled,
  readOnly,
  ref,
  "aria-describedby": describedBy,
  ...rest
}: ShadcnSwitchProps): React.JSX.Element {
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const descId = `${autoId}-desc`;

  return (
    <div
      className={cn("ui-sw", className)}
      data-placement={placement}
      data-size={size}
      data-disabled={disabled || readOnly || undefined}
    >
      <label className="ui-sw__row" htmlFor={inputId}>
        <span className="ui-sw__control">
          <input
            {...rest}
            ref={ref}
            id={inputId}
            type="checkbox"
            // biome-ignore lint/a11y/useAriaPropsForRole: a native checkbox says its own checked state, and ARIA in HTML refuses aria-checked on one.
            role="switch"
            className={cn("ui-sw__input", REPLAY_IGNORED_INPUT)}
            disabled={disabled}
            readOnly={readOnly}
            aria-readonly={readOnly}
            aria-describedby={
              [describedBy, description ? descId : null].filter(Boolean).join(" ") || undefined
            }
          />
          <span className="ui-sw__track" aria-hidden="true">
            <span className="ui-sw__thumb" />
          </span>
        </span>
        {(label != null || description != null) && (
          <span className="ui-sw__text">
            {label != null && <span className="ui-sw__label">{label}</span>}
            {description != null && (
              <span className="ui-sw__desc" id={descId}>
                {description}
              </span>
            )}
          </span>
        )}
      </label>
    </div>
  );
}
