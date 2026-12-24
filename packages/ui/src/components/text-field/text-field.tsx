import { FIELD_WORDS } from "@repo/features/words";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "../../cn.js";
import { isComposingKey } from "../../composing-key.js";
import { cssCustomProperties } from "../../css.js";
import { CloseIcon, HideSecretIcon, ShowSecretIcon } from "../../icons/lucide-glyphs.js";
import { joinRefs } from "../../join-refs.js";
import { ShadcnInput } from "../../shadcn/input.js";
import { ShadcnTextarea } from "../../shadcn/textarea.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { CopyButton } from "../copy-button/copy-button.js";
import type { FieldControl } from "../form-field/form-field.js";
import { LengthCounter } from "../length-counter/length-counter.js";
import { Tooltip } from "../tooltip/hint.js";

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

const TEXT_FIELD_WIDTH_CLASS = {
  [TEXT_FIELD_WIDTH.FILL]: undefined,
  [TEXT_FIELD_WIDTH.NUMBER]: "w-ui-96",
} as const satisfies Record<TextFieldWidth, string | undefined>;

const FIELD_MOTION =
  "transition-[border-color,background-color,box-shadow] duration-(--ui-duration-hover) ease-plain";

const ENTRY_RING = `${FIELD_MOTION} focus:border-muted-foreground focus:shadow-field-ring aria-invalid:border-destructive aria-invalid:focus:border-destructive aria-invalid:focus:shadow-field-ring-invalid`;

const TEXT_FIELD_RING = {
  [TEXT_FIELD_SIZE.CONTROL]: ENTRY_RING,
  [TEXT_FIELD_SIZE.TITLE]: undefined,
  [TEXT_FIELD_SIZE.COMPACT]: ENTRY_RING,
  [TEXT_FIELD_SIZE.INLINE]: undefined,
} as const satisfies Record<TextFieldSize, string | undefined>;

const SHELL =
  "ui-text-field box-border flex w-full min-w-0 cursor-text items-center text-body text-foreground data-[disabled=true]:cursor-default data-[disabled=true]:opacity-disabled data-[invalid=true]:animate-field-shake";

const SHELL_RING = `${FIELD_MOTION} focus-within:border-muted-foreground focus-within:bg-field-focus focus-within:shadow-field-ring data-[invalid=true]:border-destructive data-[invalid=true]:focus-within:border-destructive data-[invalid=true]:focus-within:shadow-field-ring-invalid`;

const SHELL_SIZE_CLASS = {
  [TEXT_FIELD_SIZE.CONTROL]: `h-control rounded-control border border-border-strong bg-field ${SHELL_RING}`,
  [TEXT_FIELD_SIZE.TITLE]: undefined,
  [TEXT_FIELD_SIZE.COMPACT]: `h-control-compact rounded-control-compact border border-border bg-well text-caption ${SHELL_RING} focus-within:bg-well`,
  [TEXT_FIELD_SIZE.INLINE]: undefined,
} as const satisfies Record<TextFieldSize, string | undefined>;

const SHELL_GROUND_CLASS = {
  [TEXT_FIELD_GROUND.INPUT]: undefined,
  [TEXT_FIELD_GROUND.CARD]: "bg-surface focus-within:bg-surface",
} as const satisfies Record<TextFieldGround, string | undefined>;

const SHELLED_INPUT =
  "h-full flex-1 self-baseline rounded-none border-0 bg-transparent focus:bg-transparent aria-invalid:animate-none disabled:opacity-100";

const FIELD_SLOT =
  "ui-text-field-slot pointer-events-none flex flex-none items-center self-baseline text-muted-foreground before:invisible before:w-0 before:content-['x'] [&>svg]:size-control-icon";

const FIELD_PREFIX = `${FIELD_SLOT} ps-control-inset [&>svg]:me-icon-gap`;

const FIELD_SUFFIX = `${FIELD_SLOT} pe-control-inset`;

const FIELD_ACTS = "flex flex-none items-center gap-ui-2 pe-ui-4";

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

export interface TextFieldCopy {
  readonly what: string;
  readonly run: (text: string) => Promise<void>;
}

type TextFieldCount =
  | { counted?: false | undefined }
  | {
      counted: true;
      maxLength: number;
    };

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
  prefix,
  suffix,
  trailing,
  clearable = false,
  revealable = false,
  copy,
  width = TEXT_FIELD_WIDTH.FILL,
  ref,
  ...props
}: TextEntryProps &
  TextFieldValue &
  TextFieldCount & {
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
    prefix?: ReactNode;
    suffix?: ReactNode;
    trailing?: ReactNode;
    clearable?: boolean | undefined;
    revealable?: boolean | undefined;
    copy?: TextFieldCopy | undefined;
    width?: TextFieldWidth | undefined;
    ref?: Ref<HTMLInputElement> | undefined;
  }): React.JSX.Element {
  const entry = useRef<HTMLInputElement>(null);
  const slotId = useId();
  const [shown, setShown] = useState(false);
  const text = String(props.value ?? "");
  const filled = text !== "";
  const secret = props.type === TEXT_FIELD_TYPE.PASSWORD;
  const reveals = secret && revealable && filled;

  if (shown && !reveals) setShown(false);

  const prefixed = prefix !== undefined;
  const suffixed = suffix !== undefined;

  const shelled =
    prefixed ||
    suffixed ||
    trailing !== undefined ||
    clearable ||
    revealable ||
    copy !== undefined ||
    props.counted === true;

  const attributes = entryAttributes(props);

  const describedBy = [
    prefixed ? `${slotId}prefix` : undefined,
    suffixed ? `${slotId}suffix` : undefined,
    attributes["aria-describedby"],
  ]
    .filter((part) => part !== undefined)
    .join(" ");

  const input = (
    <ShadcnInput
      ref={joinRefs(entry, ref)}
      className={cn(
        TEXT_FIELD_SIZE_CLASS[size],
        TEXT_FIELD_GROUND_CLASS[ground],
        TEXT_FIELD_END_CLASS[end],
        TEXT_FIELD_FONT_CLASS[props.font ?? TEXT_FIELD_FONT.BODY],
        props.type === TEXT_FIELD_TYPE.TIME && TIME_FIELD,
        shelled ? SHELLED_INPUT : [TEXT_FIELD_RING[size], TEXT_FIELD_WIDTH_CLASS[width]],
        prefixed && "ps-0",
      )}
      type={shown && reveals ? TEXT_FIELD_TYPE.TEXT : (props.type ?? TEXT_FIELD_TYPE.TEXT)}
      autoComplete={autoComplete}
      autoCorrect={autoCorrect && !secret ? undefined : "off"}
      autoCapitalize={autoCorrect && !secret ? undefined : "off"}
      inputMode={inputMode}
      onFocus={selectOnFocus ? (event) => event.target.select() : undefined}
      data-size={size}
      {...attributes}
      aria-describedby={describedBy === "" ? undefined : describedBy}
      spellCheck={secret ? false : props.spellCheck}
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

  if (!shelled) return input;

  const clears = clearable && filled && props.disabled !== true && props.readOnly !== true;
  const copies = copy !== undefined && filled;
  const toggle = shown ? FIELD_WORDS.HIDE : FIELD_WORDS.SHOW;

  const clear = () => {
    if (props.type === TEXT_FIELD_TYPE.NUMBER) props.onChange(undefined);
    else props.onChange("");
    entry.current?.focus();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a press on the box's bare ground lands the caret in its words for the pointer alone; the words themselves are the keyboard's.
    <span
      className={cn(
        SHELL,
        SHELL_SIZE_CLASS[size],
        SHELL_GROUND_CLASS[ground],
        TEXT_FIELD_WIDTH_CLASS[width],
      )}
      data-invalid={attributes["aria-invalid"]}
      data-disabled={props.disabled === true ? true : undefined}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget || props.disabled === true) return;
        event.preventDefault();
        entry.current?.focus();
      }}
    >
      {prefixed ? (
        <span id={`${slotId}prefix`} aria-hidden className={FIELD_PREFIX}>
          {prefix}
        </span>
      ) : null}
      {input}
      {props.counted === true ? (
        <span className="pointer-events-none flex flex-none pe-ui-8 empty:hidden">
          <LengthCounter length={text.length} limit={props.maxLength} />
        </span>
      ) : null}
      {suffixed ? (
        <span id={`${slotId}suffix`} aria-hidden className={FIELD_SUFFIX}>
          {suffix}
        </span>
      ) : null}
      {clears || reveals || copies || trailing !== undefined ? (
        <span className={FIELD_ACTS}>
          {clears ? (
            <Tooltip label={FIELD_WORDS.CLEAR} fixedCopy>
              <IconButton
                icon={<CloseIcon />}
                label={FIELD_WORDS.CLEAR}
                size={BUTTON_SIZE.COMPACT}
                keepFocus
                onClick={clear}
              />
            </Tooltip>
          ) : null}
          {reveals ? (
            <Tooltip label={toggle} fixedCopy>
              <IconButton
                icon={shown ? <HideSecretIcon /> : <ShowSecretIcon />}
                label={toggle}
                size={BUTTON_SIZE.COMPACT}
                disabled={props.disabled}
                onClick={() => setShown((now) => !now)}
              />
            </Tooltip>
          ) : null}
          {copies ? (
            <CopyButton
              text={text}
              what={copy.what}
              copy={copy.run}
              size={BUTTON_SIZE.COMPACT}
              disabled={props.disabled}
            />
          ) : null}
          {trailing}
        </span>
      ) : null}
    </span>
  );
}

export function TextArea({
  rows = 4,
  grow = false,
  look = TEXT_AREA_LOOK.WELL,
  growLimit = TEXT_AREA_GROW_LIMIT.NOTE,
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
  enterKeyHint?: EnterKeyHint | undefined;
  busy?: boolean | undefined;
  onSubmit?: (() => void) | undefined;
  submitKey?: TextAreaSubmit | undefined;
  onPaste?: ((event: ClipboardEvent<HTMLTextAreaElement>) => void) | undefined;
  ref?: Ref<HTMLTextAreaElement> | undefined;
}): React.JSX.Element {
  return (
    <ShadcnTextarea
      ref={ref}
      className={cn(
        look === TEXT_AREA_LOOK.WELL && ENTRY_RING,
        grow && TEXT_AREA_GROW,
        look === TEXT_AREA_LOOK.BARE && TEXT_AREA_BARE,
        grow && look === TEXT_AREA_LOOK.BARE && "min-h-text-area-bare-least",
        grow && growLimit === TEXT_AREA_GROW_LIMIT.NONE && "max-h-none",
        TEXT_FIELD_FONT_CLASS[props.font ?? TEXT_FIELD_FONT.BODY],
      )}
      rows={rows}
      data-grow={grow}
      data-look={look}
      data-grow-limit={grow ? growLimit : undefined}
      enterKeyHint={enterKeyHint}
      style={grow ? cssCustomProperties({ "--ui-text-area-rows": rows }) : undefined}
      {...entryAttributes(props)}
      value={props.value}
      readOnly={busy || props.readOnly}
      aria-busy={busy || undefined}
      onChange={(event) => props.onChange(event.target.value)}
      onKeyDown={(event) => {
        answerEscape(event, busy && props.onEscape !== undefined ? noop : props.onEscape);

        if (onSubmit === undefined || !submitting(event, submitKey)) return;
        event.preventDefault();

        if (!busy) onSubmit();
      }}
      onPaste={onPaste}
    />
  );
}
