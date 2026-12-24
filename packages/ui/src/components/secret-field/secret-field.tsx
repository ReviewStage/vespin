import { FIELD_WORDS } from "@repo/features/words";
import { type ReactNode, type Ref, useId } from "react";
import { CheckIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import { FormField } from "../form-field/form-field.js";
import { SPINNER_MEANS, Spinner } from "../spinner/spinner.js";
import { TEXT_FIELD_AUTO_COMPLETE, TEXT_FIELD_TYPE, TextField } from "../text-field/text-field.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

const SAVED_MASK = "••••••••••••";

export const SECRET_FIELD_STATUS = {
  CHECKING: "checking",
  ACCEPTED: "accepted",
} as const;

export type SecretFieldStatus = (typeof SECRET_FIELD_STATUS)[keyof typeof SECRET_FIELD_STATUS];

export function SecretField({
  label,
  labelHidden = false,
  description,
  error,
  optional = false,
  saved = false,
  value,
  onChange,
  placeholder,
  disabled = false,
  onEnter,
  onEscape,
  onPasted,
  preservePastedLines = false,
  status,
  statusLabel = "",
  beside,
  ref,
}: {
  label: ReactNode;
  labelHidden?: boolean | undefined;
  description?: ReactNode;
  error?: ShownError | undefined;
  optional?: boolean | undefined;
  saved?: boolean | undefined;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  onEnter?: (() => void) | undefined;
  onEscape?: (() => void) | undefined;
  onPasted?: ((value: string) => void) | undefined;
  preservePastedLines?: boolean | undefined;
  status?: SecretFieldStatus | undefined;
  statusLabel?: string | undefined;
  beside?: ReactNode;
  ref?: Ref<HTMLInputElement> | undefined;
}): React.JSX.Element {
  const savedId = useId();

  const mark =
    status === SECRET_FIELD_STATUS.CHECKING ? (
      <span className="inline-grid size-6 place-items-center">
        <Spinner label={statusLabel} means={SPINNER_MEANS.PROGRESS} />
      </span>
    ) : status === SECRET_FIELD_STATUS.ACCEPTED ? (
      <span
        className="inline-grid size-6 place-items-center text-complete [&_svg]:size-ui-16"
        role="status"
      >
        <CheckIcon />
        <VisuallyHidden>{statusLabel}</VisuallyHidden>
      </span>
    ) : undefined;

  return (
    <FormField
      label={label}
      labelHidden={labelHidden}
      description={description}
      error={error}
      optional={optional}
    >
      {(control) => (
        <div className="flex min-w-0 items-center gap-control-gap">
          <div className="min-w-0 flex-1">
            <TextField
              ref={ref}
              field={
                saved
                  ? {
                      ...control,
                      "aria-describedby": [savedId, control["aria-describedby"]]
                        .filter((part) => part !== undefined)
                        .join(" "),
                    }
                  : control
              }
              type={TEXT_FIELD_TYPE.PASSWORD}
              autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
              placeholder={saved ? SAVED_MASK : placeholder}
              disabled={disabled}
              readOnly={status !== undefined}
              value={value}
              onChange={onChange}
              onEnter={onEnter}
              onEscape={onEscape}
              onPasted={onPasted}
              preservePastedLines={preservePastedLines}
              revealable={mark === undefined}
              trailing={mark}
            />
            {saved ? <VisuallyHidden id={savedId}>{FIELD_WORDS.SAVED}</VisuallyHidden> : null}
          </div>
          {beside}
        </div>
      )}
    </FormField>
  );
}
