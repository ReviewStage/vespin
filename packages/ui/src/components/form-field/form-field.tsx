import { type ComponentPropsWithRef, type ReactNode, useId } from "react";
import { cn } from "../../cn.js";
import { FIELD_WORDS } from "../../field-words.js";
import { lengthCountShown } from "../../length-count.js";
import { countText } from "../../number-text.js";
import type { ShownError } from "../../reported-failure.js";
import { said } from "../../said.js";
import { ErrorWords } from "../error-line/error-words.js";
import { useAnnouncedWords } from "../error-line/use-announced-words.js";
import { VISUALLY_HIDDEN_CLASS } from "../visually-hidden/visually-hidden.js";

export interface FieldControl {
  readonly id: string;
  readonly labelId: string;
  readonly "aria-describedby": string | undefined;
  readonly "aria-invalid": true | undefined;
  readonly "aria-required": true | undefined;
  readonly disabled?: true | undefined;
}

export type FormFieldProps = Omit<ComponentPropsWithRef<"div">, "children"> & {
  label?: ReactNode;
  labelHidden?: boolean | undefined;
  description?: ReactNode;
  error?: ShownError | undefined;
  required?: boolean | undefined;
  optional?: boolean | undefined;
  count?: { readonly length: number; readonly limit: number } | undefined;
  disabled?: boolean | undefined;
  htmlFor?: string | undefined;
  children: (control: FieldControl) => ReactNode;
};

export function FormField({
  label,
  labelHidden = false,
  description,
  error,
  required = false,
  optional = false,
  count,
  disabled = false,
  htmlFor,
  className,
  children,
  ...rest
}: FormFieldProps): React.JSX.Element {
  const autoId = useId();
  const controlId = htmlFor ?? `${autoId}-control`;
  const labelId = `${autoId}-label`;
  const messageId = `${autoId}-message`;
  const counterId = `${autoId}-count`;

  const failure = error !== undefined && said(error.words) ? error : undefined;
  const invalid = failure !== undefined;
  const words = useAnnouncedWords();
  const hasMessage = invalid || said(description);

  const counter =
    count !== undefined && lengthCountShown(count.length, count.limit)
      ? `${countText(count.length)}/${countText(count.limit)}`
      : undefined;

  const describedBy =
    [hasMessage ? messageId : undefined, counter === undefined ? undefined : counterId]
      .filter(Boolean)
      .join(" ") || undefined;

  const control: FieldControl = {
    id: controlId,
    labelId,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
    "aria-required": optional ? undefined : true,
    disabled: disabled || undefined,
  };

  return (
    <div
      {...rest}
      className={cn("ui-fld", className)}
      data-invalid={invalid || undefined}
      data-disabled={disabled || undefined}
    >
      {said(label) ? (
        <div className={labelHidden ? VISUALLY_HIDDEN_CLASS : "ui-fld__head"}>
          <label className="ui-fld__label" id={labelId} htmlFor={controlId}>
            {label}
            {required ? (
              <span className="ui-fld__required" aria-hidden="true">
                *
              </span>
            ) : null}
          </label>
          {optional && !required ? (
            <span className="ui-fld__optional">{FIELD_WORDS.OPTIONAL}</span>
          ) : null}
        </div>
      ) : null}
      {children(control)}
      {hasMessage || counter !== undefined ? (
        <div className="ui-fld__foot">
          {hasMessage ? (
            <p
              className="ui-fld__message"
              id={messageId}
              key={invalid ? "error" : "hint"}
              dir="auto"
            >
              {failure === undefined ? description : <ErrorWords ref={words} error={failure} />}
            </p>
          ) : null}
          {counter === undefined ? null : (
            <span className="ui-fld__count" id={counterId}>
              {counter}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}
