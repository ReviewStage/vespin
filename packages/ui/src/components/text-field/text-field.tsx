import { FIELD_WORDS } from "@repo/features/words";
import {
  type ChangeEvent,
  type ClipboardEvent,
  isValidElement,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { isComposingKey } from "../../composing-key.js";
import { cssCustomProperties } from "../../css.js";
import { joinRefs } from "../../join-refs.js";
import { ShadcnTextarea } from "../../shadcn/textarea.js";
import type { FieldControl } from "../form-field/form-field.js";
import { TextArea as FramedTextArea } from "../text-area/text-area.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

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
  CONTROL: "md",
  COMPACT: "sm",
  TITLE: "title",
  INLINE: "inline",
} as const;

export type TextFieldSize = (typeof TEXT_FIELD_SIZE)[keyof typeof TEXT_FIELD_SIZE];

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
  [TEXT_FIELD_SIZE.COMPACT]: undefined,
  [TEXT_FIELD_SIZE.TITLE]: "text-title font-title tracking-title",
  [TEXT_FIELD_SIZE.INLINE]: "[font:inherit] text-inherit pointer-coarse:text-touch",
} as const satisfies Record<TextFieldSize, string | undefined>;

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

const COPIED_HOLD_MS = 1600;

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

type TextFieldCounter =
  | { counter?: false | undefined; maxLength?: number | undefined }
  | { counter: true; maxLength: number };

export type TextFieldProps = TextEntryProps &
  TextFieldValue &
  TextFieldCounter & {
    prefix?: ReactNode;
    suffix?: ReactNode;
    size?: TextFieldSize | undefined;
    width?: TextFieldWidth | undefined;
    clearable?: boolean | undefined;
    copy?: ((text: string) => Promise<void>) | undefined;
    autoComplete?: TextFieldAutoComplete | undefined;
    autoCorrect?: boolean | undefined;
    inputMode?: TextFieldInputMode | undefined;
    selectOnFocus?: boolean | undefined;
    onEnter?: (() => void) | undefined;
    onPasted?: ((value: string) => void) | undefined;
    preservePastedLines?: boolean | undefined;
    ref?: Ref<HTMLInputElement> | undefined;
  };

export function TextField({
  prefix,
  suffix,
  size = TEXT_FIELD_SIZE.CONTROL,
  width = TEXT_FIELD_WIDTH.FILL,
  clearable = false,
  copy: write,
  counter = false,
  autoComplete,
  autoCorrect = true,
  inputMode,
  selectOnFocus = false,
  onEnter,
  onPasted,
  preservePastedLines = false,
  ref,
  ...props
}: TextFieldProps): React.JSX.Element {
  const { disabled = false, readOnly = false, maxLength } = props;
  const counterId = `${useId()}-count`;
  const input = useRef<HTMLInputElement>(null);
  const text = String(props.value ?? "");

  const isPassword = props.type === TEXT_FIELD_TYPE.PASSWORD;
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  if (revealed && text === "") setRevealed(false);

  const attributes = entryAttributes(props);
  const invalid = attributes["aria-invalid"];
  const showCount = counter && maxLength !== undefined;
  const showClear = clearable && !disabled && !readOnly && text.length > 0;
  const showReveal = isPassword && !disabled && text.length > 0;

  const clear = () => {
    if (props.type === TEXT_FIELD_TYPE.NUMBER) props.onChange(undefined);
    else props.onChange("");
    input.current?.focus();
  };

  const copy = async () => {
    try {
      await write?.(text);
    } catch {
      input.current?.select();

      return;
    }

    setCopied(true);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), COPIED_HOLD_MS);
  };

  return (
    <div
      className="ui-tf"
      data-size={size}
      data-width={width}
      data-invalid={invalid}
      data-disabled={disabled || undefined}
      data-readonly={readOnly || undefined}
    >
      <div
        className="ui-tf__box"
        data-actions={showClear || showReveal || write !== undefined || undefined}
        data-affixed={prefix !== undefined || suffix !== undefined || undefined}
        onPointerDown={(event) => {
          if (
            event.target === input.current ||
            (event.target instanceof Element && event.target.closest("button") !== null)
          )
            return;
          event.preventDefault();
          input.current?.focus();
        }}
      >
        {prefix === undefined ? null : (
          <span
            className="ui-tf__affix"
            data-side="start"
            data-icon={isValidElement(prefix) || undefined}
          >
            {isValidElement(prefix) ? prefix : <span className="ui-tf__affix-text">{prefix}</span>}
          </span>
        )}
        <input
          {...attributes}
          ref={joinRefs(input, ref)}
          className={cn(
            "ui-tf__input",
            TEXT_FIELD_SIZE_CLASS[size],
            TEXT_FIELD_FONT_CLASS[props.font ?? TEXT_FIELD_FONT.BODY],
            props.type === TEXT_FIELD_TYPE.TIME && TIME_FIELD,
          )}
          type={
            isPassword && revealed ? TEXT_FIELD_TYPE.TEXT : (props.type ?? TEXT_FIELD_TYPE.TEXT)
          }
          value={text}
          autoComplete={autoComplete}
          autoCorrect={autoCorrect && !isPassword ? undefined : "off"}
          autoCapitalize={autoCorrect && !isPassword ? undefined : "off"}
          spellCheck={isPassword ? false : props.spellCheck}
          inputMode={inputMode}
          aria-describedby={
            [attributes["aria-describedby"], showCount ? counterId : undefined]
              .filter(Boolean)
              .join(" ") || undefined
          }
          dir="auto"
          data-revealed={isPassword ? revealed : undefined}
          onFocus={selectOnFocus ? (event) => event.target.select() : undefined}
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
            if (event.key === "Escape" && showClear && !isComposingKey(event)) {
              event.preventDefault();
              clear();

              return;
            }

            answerEscape(event, props.onEscape);

            if (event.key !== "Enter" || onEnter === undefined || isComposingKey(event)) return;
            event.preventDefault();
            onEnter();
          }}
        />
        {suffix === undefined ? null : (
          <span
            className="ui-tf__affix"
            data-side="end"
            data-icon={isValidElement(suffix) || undefined}
          >
            {suffix}
          </span>
        )}
        {showClear ? (
          <button
            type="button"
            className="ui-tf__action"
            aria-label={FIELD_WORDS.CLEAR}
            tabIndex={-1}
            onClick={clear}
          >
            <ClearIcon />
          </button>
        ) : null}
        {showReveal ? (
          <button
            type="button"
            className="ui-tf__action"
            aria-label={revealed ? FIELD_WORDS.HIDE : FIELD_WORDS.SHOW}
            onClick={() => setRevealed((now) => !now)}
          >
            <span className="ui-tf__swap" key={revealed ? "hide" : "show"}>
              {revealed ? <EyeOffIcon /> : <EyeIcon />}
            </span>
          </button>
        ) : null}
        {write === undefined ? null : (
          <button
            type="button"
            className="ui-tf__action"
            data-copied={copied || undefined}
            aria-label={copied ? FIELD_WORDS.COPIED : FIELD_WORDS.COPY}
            onClick={copy}
            disabled={disabled || text === ""}
          >
            <span className="ui-tf__swap" key={copied ? "done" : "copy"}>
              {copied ? <CheckIcon /> : <CopyIcon />}
            </span>
          </button>
        )}
        {write === undefined ? null : (
          <VisuallyHidden role="status">{copied ? FIELD_WORDS.COPIED : ""}</VisuallyHidden>
        )}
      </div>
      {showCount ? (
        <div className="ui-tf__foot">
          <span
            className="ui-tf__count"
            id={counterId}
            data-full={text.length === maxLength || undefined}
            data-over={text.length > maxLength || undefined}
          >
            {text.length}/{maxLength}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function ClearIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
      <path d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25Zm3.53 12.22a.75.75 0 1 1-1.06 1.06L12 13.06l-2.47 2.47a.75.75 0 0 1-1.06-1.06L10.94 12 8.47 9.53a.75.75 0 0 1 1.06-1.06L12 10.94l2.47-2.47a.75.75 0 1 1 1.06 1.06L13.06 12l2.47 2.47Z" />
    </svg>
  );
}

function EyeIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21.544 11.045C21.848 11.471 22 11.685 22 12c0 .316-.152.529-.456.955C20.178 14.871 16.689 19 12 19c-4.69 0-8.178-4.13-9.544-6.045C2.152 12.529 2 12.315 2 12c0-.316.152-.529.456-.955C3.822 9.129 7.311 5 12 5c4.69 0 8.178 4.13 9.544 6.045Z" />
      <path d="M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z" />
    </svg>
  );
}

function EyeOffIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19.439 15.439c.996-.91 1.719-1.82 2.105-2.36.304-.426.456-.64.456-.955 0-.316-.152-.529-.456-.955C20.178 9.253 16.689 5.124 12 5.124c-.908 0-1.77.155-2.582.418M6.74 6.869c-2.09 1.267-3.6 3.083-4.284 4.04-.304.426-.456.64-.456.955 0 .316.152.529.456.955C3.822 14.735 7.311 18.864 12 18.864c2.008 0 3.786-.757 5.26-1.746" />
      <path d="M9.858 10a2.98 2.98 0 0 0-.858 2.124 3 3 0 0 0 5.124 2.12M3 3l18 18" />
    </svg>
  );
}

function CopyIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 15c0-2.828 0-4.243.879-5.121C10.757 9 12.172 9 15 9h1c2.828 0 4.243 0 5.121.879C22 10.757 22 12.172 22 15v1c0 2.828 0 4.243-.879 5.121C20.243 22 18.828 22 16 22h-1c-2.828 0-4.243 0-5.121-.879C9 20.243 9 18.828 9 16v-1Z" />
      <path d="M17 9c-.003-2.957-.047-4.489-.908-5.538a4 4 0 0 0-.554-.554C14.43 2 12.788 2 9.5 2c-3.287 0-4.931 0-6.038.908a4 4 0 0 0-.554.554C2 4.57 2 6.212 2 9.5c0 3.287 0 4.931.908 6.038a4 4 0 0 0 .554.554c1.05.86 2.58.906 5.538.908" />
    </svg>
  );
}

function CheckIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path className="ui-tf__check" d="M5 12.5 9.5 17 19 7" pathLength={1} />
    </svg>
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
