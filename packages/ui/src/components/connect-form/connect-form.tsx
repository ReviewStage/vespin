import type { ReactNode, RefObject } from "react";
import type { ShownError } from "../../reported-failure.js";
import { BUTTON_TYPE, BUTTON_VARIANT, Button } from "../button/button.js";
import { GAP, LAYOUT_ELEMENT, Stack } from "../layout/layout.js";
import { SECRET_FIELD_STATUS, SecretField } from "../secret-field/secret-field.js";

const CONNECT = "Connect";

export function ConnectForm({
  fieldRef,
  label,
  description,
  saved = false,
  busy = false,
  busyWords,
  error,
  value,
  onChange,
  onSave,
  onEscape,
  preservePastedLines = false,
  children,
}: {
  fieldRef: RefObject<HTMLInputElement | null>;
  label: string;
  description?: string | undefined;
  saved?: boolean | undefined;
  busy?: boolean | undefined;
  busyWords: string;
  error?: ShownError | undefined;
  value: string;
  onChange: (value: string) => void;
  onSave: (value: string) => void;
  onEscape?: (() => void) | undefined;
  preservePastedLines?: boolean | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const submit = () => {
    if (busy) return;

    if (value.trim() === "") fieldRef.current?.focus();
    onSave(value);
  };

  return (
    <Stack
      as={LAYOUT_ELEMENT.FORM}
      gap={GAP.CONTROL}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {children}
      <SecretField
        ref={fieldRef}
        label={label}
        labelHidden
        placeholder={label}
        description={description}
        status={busy ? SECRET_FIELD_STATUS.CHECKING : undefined}
        statusLabel={busyWords}
        error={error}
        saved={saved}
        value={value}
        onChange={onChange}
        onEnter={submit}
        onPasted={onSave}
        preservePastedLines={preservePastedLines}
        onEscape={onEscape}
        beside={
          <Button type={BUTTON_TYPE.SUBMIT} variant={BUTTON_VARIANT.OUTLINE} disabled={busy}>
            {CONNECT}
          </Button>
        }
      />
    </Stack>
  );
}
