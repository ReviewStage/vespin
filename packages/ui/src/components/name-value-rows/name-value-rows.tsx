import type { ClipboardEvent, ReactNode, Ref } from "react";
import { TrashIcon } from "../../icons/lucide-glyphs.js";
import { inputProblem } from "../../reported-failure.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { FormField } from "../form-field/form-field.js";
import { SecretField } from "../secret-field/secret-field.js";
import { TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TEXT_FIELD_FONT, TextField } from "../text-field/text-field.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export interface NameValueRow {
  readonly key: string;
  readonly name: string;
  readonly value: string;
  readonly problem?: string | undefined;
  readonly note?: ReactNode;
}

const GRID =
  "ui-name-value-rows grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-start gap-x-control-gap gap-y-ui-8";

function ColumnHead({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Text as="span" variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} aria-hidden="true">
      {children}
    </Text>
  );
}

function pastedText(event: ClipboardEvent<HTMLElement>): string {
  return event.clipboardData.getData("text");
}

export function NameValueRows({
  rows,
  secret,
  namePlaceholder,
  disabled = false,
  firstName,
  onName,
  onValue,
  onRemove,
  onPasteLines,
}: {
  rows: readonly NameValueRow[];
  secret: boolean;
  namePlaceholder: string;
  disabled?: boolean | undefined;
  firstName?: Ref<HTMLInputElement> | undefined;
  onName: (key: string, name: string) => void;
  onValue: (key: string, value: string) => void;
  onRemove: (key: string) => void;
  onPasteLines: (key: string, text: string) => boolean;
}): React.JSX.Element {
  const removable = rows.length > 1;

  return (
    <div className={GRID}>
      <ColumnHead>Name</ColumnHead>
      <ColumnHead>Value</ColumnHead>
      <span />
      {rows.map((row, at) => (
        <NameValueLine
          key={row.key}
          row={row}
          nameRef={at === 0 ? firstName : undefined}
          secret={secret}
          namePlaceholder={namePlaceholder}
          disabled={disabled}
          removable={removable}
          onName={onName}
          onValue={onValue}
          onRemove={onRemove}
          onPasteLines={onPasteLines}
        />
      ))}
    </div>
  );
}

function NameValueLine({
  row,
  nameRef,
  secret,
  namePlaceholder,
  disabled,
  removable,
  onName,
  onValue,
  onRemove,
  onPasteLines,
}: {
  row: NameValueRow;
  nameRef: Ref<HTMLInputElement> | undefined;
  secret: boolean;
  namePlaceholder: string;
  disabled: boolean;
  removable: boolean;
  onName: (key: string, name: string) => void;
  onValue: (key: string, value: string) => void;
  onRemove: (key: string) => void;
  onPasteLines: (key: string, text: string) => boolean;
}): React.JSX.Element {
  const valueLabel = <VisuallyHidden>Value</VisuallyHidden>;

  return (
    <>
      <div
        onPasteCapture={(event) => {
          if (onPasteLines(row.key, pastedText(event))) event.preventDefault();
        }}
      >
        <FormField
          label={<VisuallyHidden>Name</VisuallyHidden>}
          error={inputProblem(row.problem)}
          description={row.note}
        >
          {(control) => (
            <TextField
              ref={nameRef}
              field={control}
              font={TEXT_FIELD_FONT.MONO}
              placeholder={namePlaceholder}
              autoCorrect={false}
              spellCheck={false}
              disabled={disabled}
              value={row.name}
              onChange={(name) => onName(row.key, name)}
            />
          )}
        </FormField>
      </div>
      {secret ? (
        <SecretField
          label={valueLabel}
          disabled={disabled}
          value={row.value}
          onChange={(value) => onValue(row.key, value)}
        />
      ) : (
        <FormField label={valueLabel}>
          {(control) => (
            <TextField
              field={control}
              font={TEXT_FIELD_FONT.MONO}
              autoCorrect={false}
              spellCheck={false}
              disabled={disabled}
              value={row.value}
              onChange={(value) => onValue(row.key, value)}
            />
          )}
        </FormField>
      )}
      {removable ? (
        <span className="ui-name-value-remove mt-(--ui-fld-gap) flex h-control items-center">
          <IconButton
            icon={<TrashIcon />}
            label={row.name === "" ? "Remove this line" : `Remove ${row.name}`}
            size={BUTTON_SIZE.CONTROL}
            disabled={disabled}
            onClick={() => onRemove(row.key)}
          />
        </span>
      ) : (
        <span />
      )}
    </>
  );
}
