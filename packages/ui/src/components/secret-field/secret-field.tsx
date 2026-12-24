import { FIELD_WORDS } from "@repo/features/words";
import { type ReactNode, type Ref, useId, useState } from "react";
import { HideSecretIcon, ShowSecretIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { FormField } from "../form-field/form-field.js";
import { useSettled } from "../spinner/settle-wait.js";
import {
  TEXT_FIELD_AUTO_COMPLETE,
  TEXT_FIELD_END,
  TEXT_FIELD_TYPE,
  TextField,
} from "../text-field/text-field.js";
import { Tooltip } from "../tooltip/hint.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import { WorkingMark } from "../working-mark/working-mark.js";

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
  const [shown, setShown] = useState(false);
  const savedId = useId();
  const typed = value !== "";
  const accepted = status === SECRET_FIELD_STATUS.ACCEPTED;
  const checkingSettled = useSettled(status === SECRET_FIELD_STATUS.CHECKING);

  if (shown && (!typed || status !== undefined)) setShown(false);
  const toggle = shown ? FIELD_WORDS.HIDE : FIELD_WORDS.SHOW;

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
          <div className="relative min-w-0 flex-1">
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
              type={shown ? TEXT_FIELD_TYPE.TEXT : TEXT_FIELD_TYPE.PASSWORD}
              autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
              autoCorrect={false}
              spellCheck={false}
              placeholder={saved ? SAVED_MASK : placeholder}
              disabled={disabled}
              readOnly={status !== undefined}
              value={value}
              onChange={onChange}
              onEnter={onEnter}
              onEscape={onEscape}
              onPasted={onPasted}
              preservePastedLines={preservePastedLines}
              end={TEXT_FIELD_END.PRESS}
            />
            {saved ? <VisuallyHidden id={savedId}>{FIELD_WORDS.SAVED}</VisuallyHidden> : null}
            <span className="absolute inset-y-0 end-1.5 flex items-center">
              {status !== undefined ? (
                <span
                  className="inline-grid size-6 place-items-center text-muted-foreground data-[status=accepted]:text-complete"
                  data-status={status}
                  role="status"
                >
                  {accepted || checkingSettled ? <WorkingMark done={accepted} /> : null}
                  <VisuallyHidden>{statusLabel}</VisuallyHidden>
                </span>
              ) : typed ? (
                <Tooltip label={toggle} fixedCopy>
                  <IconButton
                    icon={shown ? <HideSecretIcon /> : <ShowSecretIcon />}
                    label={toggle}
                    size={BUTTON_SIZE.COMPACT}
                    disabled={disabled}
                    onClick={() => setShown((now) => !now)}
                  />
                </Tooltip>
              ) : null}
            </span>
          </div>
          {beside}
        </div>
      )}
    </FormField>
  );
}
