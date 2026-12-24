import type { ChangeEvent, ClipboardEvent, KeyboardEvent, Ref } from "react";
import { cn } from "../../cn.js";
import { isComposingKey } from "../../composing-key.js";
import { cssCustomProperties } from "../../css.js";
import { ShadcnInput } from "../../shadcn/input.js";
import { ShadcnTextarea } from "../../shadcn/textarea.js";
import type { FieldControl } from "../form-field/form-field.js";
import { TextArea as FramedTextArea } from "../text-area/text-area.js";

export const TEXT_FIELD_TYPE = {
  TEXT: "text",
  EMAIL: "email",
  URL: "url",
  PASSWORD: "password",
  TIME: "time",
  NUMBER: "number",
} as const;

export type TextFieldType = (typeof TEXT_FIELD_TYPE)[keyof typeof TEXT_FIELD_TYPE];

export const TEXT_FIELD_SIZE = {
  CONTROL: "control",
  TITLE: "title",
  COMPACT: "compact",
  INLINE: "inline",
} as const;

export type TextFieldSize = (typeof TEXT_FIELD_SIZE)[keyof typeof TEXT_FIELD_SIZE];

export const TEXT_FIELD_GROUND = {
  INPUT: "input",
  CARD: "card",
} as const;

export type TextFieldGround = (typeof TEXT_FIELD_GROUND)[keyof typeof TEXT_FIELD_GROUND];

export const TEXT_FIELD_END = {
  NONE: "none",
  PRESS: "press",
} as const;

export type TextFieldEnd = (typeof TEXT_FIELD_END)[keyof typeof TEXT_FIELD_END];

export const TEXT_FIELD_WIDTH = {
  FILL: "fill",
  NUMBER: "number",
} as const;

export type TextFieldWidth = (typeof TEXT_FIELD_WIDTH)[keyof typeof TEXT_FIELD_WIDTH];

export const TEXT_FIELD_FONT = {
  BODY: "body",
  MONO: "mono",
} as const;

export type TextFieldFont = (typeof TEXT_FIELD_FONT)[keyof typeof TEXT_FIELD_FONT];

export const TEXT_FIELD_AUTO_COMPLETE = {
  OFF: "off",
} as const;

export type TextFieldAutoComplete =
  (typeof TEXT_FIELD_AUTO_COMPLETE)[keyof typeof TEXT_FIELD_AUTO_COMPLETE];

export const TEXT_FIELD_INPUT_MODE = {
  NUMERIC: "numeric",
} as const;

export type TextFieldInputMode = (typeof TEXT_FIELD_INPUT_MODE)[keyof typeof TEXT_FIELD_INPUT_MODE];

export const TEXT_AREA_SUBMIT = {
  MOD_ENTER: "mod-enter",
  ENTER: "enter",
} as const;

export type TextAreaSubmit = (typeof TEXT_AREA_SUBMIT)[keyof typeof TEXT_AREA_SUBMIT];

export const TEXT_AREA_LOOK = {
  WELL: "well",
  BARE: "bare",
} as const;

export type TextAreaLook = (typeof TEXT_AREA_LOOK)[keyof typeof TEXT_AREA_LOOK];

export const TEXT_AREA_GROW_LIMIT = {
  NOTE: "note",
  NONE: "none",
} as const;

export type TextAreaGrowLimit = (typeof TEXT_AREA_GROW_LIMIT)[keyof typeof TEXT_AREA_GROW_LIMIT];

export const ENTER_KEY_HINT = {
  SEND: "send",
  NEW_LINE: "enter",
} as const;

export type EnterKeyHint = (typeof ENTER_KEY_HINT)[keyof typeof ENTER_KEY_HINT];

const TEXT_FIELD_SIZE_CLASS = {
  [TEXT_FIELD_SIZE.CONTROL]: undefined,
  [TEXT_FIELD_SIZE.TITLE]:
    "h-auto p-0 border-0 bg-transparent focus:bg-transparent text-title font-title tracking-title outline-none",
  [TEXT_FIELD_SIZE.COMPACT]:
    "h-control-compact rounded-control-compact border-border bg-well px-ui-6 text-caption leading-body text-ellipsis focus:border-muted-foreground focus:bg-well focus:outline-none pointer-coarse:text-caption-touch",
  [TEXT_FIELD_SIZE.INLINE]:
    "data-[size=inline]:block data-[size=inline]:h-auto data-[size=inline]:w-full data-[size=inline]:rounded-none data-[size=inline]:border-0 data-[size=inline]:bg-transparent data-[size=inline]:focus:bg-transparent data-[size=inline]:p-0 data-[size=inline]:text-inherit data-[size=inline]:outline-none data-[size=inline]:[font:inherit] pointer-coarse:data-[size=inline]:text-touch",
} as const satisfies Record<TextFieldSize, string | undefined>;

const TEXT_FIELD_GROUND_CLASS = {
  [TEXT_FIELD_GROUND.INPUT]: undefined,
  [TEXT_FIELD_GROUND.CARD]: "bg-surface focus:bg-surface",
} as const satisfies Record<TextFieldGround, string | undefined>;

const TEXT_FIELD_END_CLASS = {
  [TEXT_FIELD_END.NONE]: undefined,
  [TEXT_FIELD_END.PRESS]: "pe-9",
} as const satisfies Record<TextFieldEnd, string | undefined>;

const SUFFIXED_FIELD = "pe-ui-32";

const TEXT_FIELD_WIDTH_CLASS = {
  [TEXT_FIELD_WIDTH.FILL]: undefined,
  [TEXT_FIELD_WIDTH.NUMBER]: "w-ui-96",
} as const satisfies Record<TextFieldWidth, string | undefined>;

const FIELD_SUFFIX =
  "pointer-events-none absolute inset-y-0 end-0 flex items-center pe-ui-12 text-muted-foreground";

const TIME_FIELD =
  "appearance-none py-time-inset [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-date-and-time-value]:m-0 [&::-webkit-date-and-time-value]:min-h-time-value [&::-webkit-date-and-time-value]:text-start";

const TEXT_AREA_GROW =
  "min-h-text-area-least max-h-text-area-grow-max field-sizing-content resize-none";

const TEXT_AREA_BARE =
  "p-0 pt-text-area-inset-start px-text-area-inset-inline pb-text-area-inset-end rounded-none border-0 bg-transparent focus:bg-transparent resize-none outline-none";

const TEXT_FIELD_FONT_CLASS = {
  [TEXT_FIELD_FONT.BODY]: undefined,
  [TEXT_FIELD_FONT.MONO]: "font-mono",
} as const satisfies Record<TextFieldFont, string | undefined>;

type Named =
  | {
      field: FieldControl;
      label?: undefined;
    }
  | {
      field?: undefined;
      label: string;
      describedBy?: string | undefined;
      invalid?: boolean | undefined;
    };

type TextEntryProps = Named & {
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  autoFocus?: boolean | undefined;
  name?: string | undefined;
  maxLength?: number | undefined;
  spellCheck?: boolean | undefined;
  onEscape?: (() => void) | undefined;
  onBlur?: (() => void) | undefined;
  keyShortcuts?: string | undefined;
  font?: TextFieldFont | undefined;
};

type TextFieldValue =
  | {
      type?: Exclude<TextFieldType, typeof TEXT_FIELD_TYPE.NUMBER> | undefined;
      value: string;
      onChange: (value: string) => void;
    }
  | {
      type: typeof TEXT_FIELD_TYPE.NUMBER;
      value: number | undefined;
      onChange: (value: number | undefined) => void;
    };

function entryAttributes(props: TextEntryProps) {
  return {
    id: props.field?.id,
    "aria-label": props.field === undefined ? props.label : undefined,
    "aria-describedby":
      props.field === undefined ? props.describedBy : props.field["aria-describedby"],
    "aria-invalid":
      props.field === undefined
        ? props.invalid === true
          ? true
          : undefined
        : props.field["aria-invalid"],
    "aria-required": props.field?.["aria-required"],
    placeholder: props.placeholder,
    disabled: props.disabled,
    readOnly: props.readOnly,
    autoFocus: props.autoFocus,
    name: props.name,
    maxLength: props.maxLength,
    spellCheck: props.spellCheck,
    "aria-keyshortcuts": props.keyShortcuts,
    onBlur: props.onBlur,
    "data-font": props.font ?? TEXT_FIELD_FONT.BODY,
  };
}

function noop(): void {}

function answerEscape(event: KeyboardEvent, onEscape: (() => void) | undefined): void {
  if (event.key !== "Escape" || onEscape === undefined) return;
  event.preventDefault();

  if (!isComposingKey(event)) onEscape();
}

function submitting(event: KeyboardEvent, key: TextAreaSubmit): boolean {
  if (event.key !== "Enter" || isComposingKey(event)) return false;

  return key === TEXT_AREA_SUBMIT.ENTER ? !event.shiftKey : event.metaKey || event.ctrlKey;
}

function pastedInput(event: Event): boolean {
  return "inputType" in event && event.inputType === "insertFromPaste";
}

export function TextField({
  autoComplete,
  autoCorrect = true,
  inputMode,
  selectOnFocus = false,
  onEnter,
  onPasted,
  preservePastedLines = false,
  size = TEXT_FIELD_SIZE.CONTROL,
  ground = TEXT_FIELD_GROUND.INPUT,
  end = TEXT_FIELD_END.NONE,
  suffix,
  width = TEXT_FIELD_WIDTH.FILL,
  ref,
  ...props
}: TextEntryProps &
  TextFieldValue & {
    autoComplete?: TextFieldAutoComplete | undefined;
    autoCorrect?: boolean | undefined;
    inputMode?: TextFieldInputMode | undefined;
    selectOnFocus?: boolean | undefined;
    onEnter?: (() => void) | undefined;
    onPasted?: ((value: string) => void) | undefined;
    preservePastedLines?: boolean | undefined;
    size?: TextFieldSize | undefined;
    ground?: TextFieldGround | undefined;
    end?: TextFieldEnd | undefined;
    suffix?: string | undefined;
    width?: TextFieldWidth | undefined;
    ref?: Ref<HTMLInputElement> | undefined;
  }): React.JSX.Element {
  const input = (
    <ShadcnInput
      ref={ref}
      className={cn(
        TEXT_FIELD_SIZE_CLASS[size],
        TEXT_FIELD_GROUND_CLASS[ground],
        TEXT_FIELD_END_CLASS[end],
        TEXT_FIELD_FONT_CLASS[props.font ?? TEXT_FIELD_FONT.BODY],
        props.type === TEXT_FIELD_TYPE.TIME && TIME_FIELD,
        suffix !== undefined && SUFFIXED_FIELD,
        suffix === undefined && TEXT_FIELD_WIDTH_CLASS[width],
      )}
      type={props.type ?? TEXT_FIELD_TYPE.TEXT}
      autoComplete={autoComplete}
      autoCorrect={autoCorrect ? undefined : "off"}
      autoCapitalize={autoCorrect ? undefined : "off"}
      inputMode={inputMode}
      onFocus={selectOnFocus ? (event) => event.target.select() : undefined}
      data-size={size}
      {...entryAttributes(props)}
      value={props.value ?? ""}
      onPaste={
        preservePastedLines &&
        onPasted !== undefined &&
        props.type !== TEXT_FIELD_TYPE.NUMBER &&
        !props.readOnly &&
        !props.disabled
          ? (event) => {
              const pasted = event.clipboardData.getData("text/plain");

              if (pasted === "") return;
              const input = event.currentTarget;
              const start = input.selectionStart ?? input.value.length;
              const end = input.selectionEnd ?? input.value.length;
              const next = `${input.value.slice(0, start)}${pasted}${input.value.slice(end)}`;
              event.preventDefault();
              props.onChange(next.replace(/[\r\n]+/gu, " "));
              onPasted(next);
            }
          : undefined
      }
      onChange={(event) => {
        if (props.type !== TEXT_FIELD_TYPE.NUMBER) {
          props.onChange(event.target.value);

          if (onPasted !== undefined && pastedInput(event.nativeEvent))
            onPasted(event.target.value);

          return;
        }

        const typed = event.target.valueAsNumber;
        props.onChange(Number.isFinite(typed) ? typed : undefined);
      }}
      onKeyDown={(event) => {
        answerEscape(event, props.onEscape);

        if (event.key !== "Enter" || onEnter === undefined || isComposingKey(event)) return;
        event.preventDefault();
        onEnter();
      }}
    />
  );

  if (suffix === undefined) return input;

  return (
    <span className={cn("ui-text-field-suffixed relative block", TEXT_FIELD_WIDTH_CLASS[width])}>
      {input}
      <span aria-hidden className={FIELD_SUFFIX}>
        {suffix}
      </span>
    </span>
  );
}

export function TextArea({
  rows = 4,
  grow = false,
  look = TEXT_AREA_LOOK.WELL,
  growLimit = TEXT_AREA_GROW_LIMIT.NOTE,
  maxRows,
  counter,
  expandable,
  expandedRows,
  enterKeyHint,
  busy = false,
  onSubmit,
  submitKey = TEXT_AREA_SUBMIT.ENTER,
  onPaste,
  ref,
  ...props
}: TextEntryProps & {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  grow?: boolean;
  look?: TextAreaLook | undefined;
  growLimit?: TextAreaGrowLimit | undefined;
  maxRows?: number | undefined;
  counter?: boolean | undefined;
  expandable?: boolean | undefined;
  expandedRows?: number | undefined;
  enterKeyHint?: EnterKeyHint | undefined;
  busy?: boolean | undefined;
  onSubmit?: (() => void) | undefined;
  submitKey?: TextAreaSubmit | undefined;
  onPaste?: ((event: ClipboardEvent<HTMLTextAreaElement>) => void) | undefined;
  ref?: Ref<HTMLTextAreaElement> | undefined;
}): React.JSX.Element {
  const shared = {
    ...entryAttributes(props),
    ref,
    enterKeyHint,
    value: props.value,
    readOnly: busy || props.readOnly,
    "aria-busy": busy || undefined,
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) => props.onChange(event.target.value),
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      answerEscape(event, busy && props.onEscape !== undefined ? noop : props.onEscape);

      if (onSubmit === undefined || !submitting(event, submitKey)) return;
      event.preventDefault();

      if (!busy) onSubmit();
    },
    onPaste,
  };

  if (look === TEXT_AREA_LOOK.WELL) {
    return (
      <FramedTextArea
        {...shared}
        inputClassName={TEXT_FIELD_FONT_CLASS[props.font ?? TEXT_FIELD_FONT.BODY]}
        minRows={rows}
        maxRows={maxRows}
        counter={counter}
        expandable={expandable}
        expandedRows={expandedRows}
      />
    );
  }

  return (
    <ShadcnTextarea
      {...shared}
      className={cn(
        TEXT_AREA_BARE,
        grow && TEXT_AREA_GROW,
        grow && "min-h-text-area-bare-least",
        grow && growLimit === TEXT_AREA_GROW_LIMIT.NONE && "max-h-none",
        TEXT_FIELD_FONT_CLASS[props.font ?? TEXT_FIELD_FONT.BODY],
      )}
      rows={rows}
      data-grow={grow}
      data-look={look}
      data-grow-limit={grow ? growLimit : undefined}
      style={grow ? cssCustomProperties({ "--ui-text-area-rows": rows }) : undefined}
    />
  );
}
