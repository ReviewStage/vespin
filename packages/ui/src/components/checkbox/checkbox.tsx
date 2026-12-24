import { type ReactNode, useId } from "react";
import { cn } from "../../cn.js";
import { Checkbox as ShadcnCheckbox } from "../../shadcn/checkbox.js";
import { CHOICE_BOX_CORNER, CHOICE_BOX_FRAME, CHOICE_BOX_MARK } from "../choice-list/choice-box.js";

export const CHECKBOX_SIZE = {
  REGULAR: "regular",
  CHOICE: "choice",
} as const;

export type CheckboxSize = (typeof CHECKBOX_SIZE)[keyof typeof CHECKBOX_SIZE];

type Named =
  | {
      children: ReactNode;
      label?: undefined;
      size?: CheckboxSize;
      aside?: undefined;
    }
  | {
      children?: undefined;
      label: string;
      size?: CheckboxSize;
      aside?: ReactNode;
    };

const CHECKBOX =
  "ui-checkbox group/checkbox inline-flex items-start gap-icon-gap min-w-0 align-top font-ui text-body cursor-press";

const BOX_ALONE =
  "relative pointer-coarse:before:absolute pointer-coarse:before:top-1/2 pointer-coarse:before:left-1/2 pointer-coarse:before:size-touch pointer-coarse:before:[transform:translate(-50%,-50%)] pointer-coarse:before:content-['']";

const BOX_IN_LABEL =
  "group-hover/checkbox:not-data-checked:not-data-indeterminate:not-data-disabled:not-data-readonly:border-muted-foreground group-active/checkbox:not-data-disabled:not-data-readonly:scale-90";

const BOX_CHOICE = cn(
  CHOICE_BOX_FRAME,
  CHOICE_BOX_CORNER,
  "not-data-checked:not-data-indeterminate:border-muted-foreground",
  CHOICE_BOX_MARK,
);

const DETAIL =
  "ui-checkbox-detail min-w-0 pl-[calc(var(--spacing-select-box)+var(--spacing-icon-gap))]";

const CHOICE_WORDS = "items-center gap-3 font-label";

const BOX_ON_LINE = "mt-[calc((var(--ui-type-body-leading)-14px)/2)]";

export function Checkbox({
  checked,
  onChange,
  mixed = false,
  disabled,
  readOnly = false,
  name,
  id,
  "aria-describedby": describedBy,
  children,
  label,
  size = CHECKBOX_SIZE.REGULAR,
  aside,
  detail,
}: Named & {
  checked: boolean;
  onChange: (checked: boolean) => void;
  mixed?: boolean;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  name?: string | undefined;
  id?: string | undefined;
  "aria-describedby"?: string | undefined;
  detail?: ReactNode;
}): React.JSX.Element {
  const words = label === undefined;
  const asideId = useId();

  const described =
    aside === undefined
      ? describedBy
      : [describedBy, asideId].filter((id) => id !== undefined).join(" ");

  const checkbox = (
    // biome-ignore lint/a11y/noLabelWithoutControl: the box inside is Base UI's checkbox, whose native input the label's press reaches, which the rule cannot see through a component.
    <label
      className={cn(
        CHECKBOX,
        (disabled === true || readOnly) && "cursor-default",
        !words && BOX_ALONE,
        words && size === CHECKBOX_SIZE.CHOICE && CHOICE_WORDS,
        aside !== undefined && "items-center",
      )}
      data-disabled={disabled === true}
      data-read-only={readOnly || undefined}
      data-words={words}
    >
      <ShadcnCheckbox
        className={cn(
          "ui-checkbox-box",
          BOX_IN_LABEL,
          words && size === CHECKBOX_SIZE.REGULAR && BOX_ON_LINE,
          size === CHECKBOX_SIZE.CHOICE && BOX_CHOICE,
        )}
        id={id}
        name={name}
        checked={checked}
        indeterminate={mixed}
        disabled={disabled}
        readOnly={readOnly}
        aria-label={label}
        aria-describedby={described}
        onCheckedChange={(next) => {
          if (readOnly) return;
          onChange(mixed ? true : next);
        }}
      />
      {words ? <span className="ui-checkbox-words min-w-0 wrap-anywhere">{children}</span> : null}
      {aside === undefined ? null : (
        <span id={asideId} className="ui-checkbox-aside flex min-w-0">
          {aside}
        </span>
      )}
    </label>
  );

  if (detail === undefined || !words) return checkbox;

  return (
    <div className="ui-checkbox-detailed flex min-w-0 flex-col gap-tight-gap">
      {checkbox}
      <div className={DETAIL}>{detail}</div>
    </div>
  );
}
