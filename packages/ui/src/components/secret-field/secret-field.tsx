import { FIELD_WORDS } from "@repo/features/words";
import { type ReactNode, type Ref, useState } from "react";
import { CheckIcon, HideSecretIcon, ShowSecretIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { FormField } from "../form-field/form-field.js";
import { SPINNER_MEANS, Spinner } from "../spinner/spinner.js";
import {
  TEXT_FIELD_AUTO_COMPLETE,
  TEXT_FIELD_END,
  TEXT_FIELD_TYPE,
  TextField,
} from "../text-field/text-field.js";
import { Tooltip } from "../tooltip/hint.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export const SECRET_FIELD_STATUS = {
  CHECKING: "checking",
  ACCEPTED: "accepted",
} as const;

export type SecretFieldStatus = (typeof SECRET_FIELD_STATUS)[keyof typeof SECRET_FIELD_STATUS];

export function SecretField({
  label,
  description,
  error,
  optional = false,
  saved = false,
  value,
  onChange,
  placeholder,
  disabled = false,
  autoFocus,
  onEnter,
  onEscape,
  onPasted,
  preservePastedLines = false,
  status,
  statusLabel = "",
  ref,
}: {
  label: ReactNode;
  description?: ReactNode;
  error?: ShownError | undefined;
  optional?: boolean | undefined;
  saved?: boolean | undefined;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  autoFocus?: boolean | undefined;
  onEnter?: (() => void) | undefined;
  onEscape?: (() => void) | undefined;
  onPasted?: ((value: string) => void) | undefined;
  preservePastedLines?: boolean | undefined;
  status?: SecretFieldStatus | undefined;
  statusLabel?: string | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
}): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const typed = value !== "";

  if (shown && (!typed || status !== undefined)) setShown(false);
  const toggle = shown ? FIELD_WORDS.HIDE : FIELD_WORDS.SHOW;

  return (
    <FormField label={label} description={description} error={error} optional={optional}>
      {(control) => (
        <div className="relative">
          <TextField
            ref={ref}
            field={control}
            type={shown ? TEXT_FIELD_TYPE.TEXT : TEXT_FIELD_TYPE.PASSWORD}
            autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
            autoCorrect={false}
            spellCheck={false}
            placeholder={saved ? FIELD_WORDS.SAVED : placeholder}
            disabled={disabled}
            readOnly={status !== undefined}
            autoFocus={autoFocus}
            value={value}
            onChange={onChange}
            onEnter={onEnter}
            onEscape={onEscape}
            onPasted={onPasted}
            preservePastedLines={preservePastedLines}
            end={TEXT_FIELD_END.PRESS}
          />
          <span className="absolute inset-y-0 end-1.5 flex items-center">
            {status === SECRET_FIELD_STATUS.CHECKING ? (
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
            ) : (
              <Tooltip label={toggle} fixedCopy>
                <IconButton
                  icon={shown ? <HideSecretIcon /> : <ShowSecretIcon />}
                  label={toggle}
                  size={BUTTON_SIZE.COMPACT}
                  disabled={disabled || !typed}
                  onClick={() => setShown((now) => !now)}
                />
              </Tooltip>
            )}
          </span>
        </div>
      )}
    </FormField>
  );
}
