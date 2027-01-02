import { Checkbox } from "@base-ui/react/checkbox";
import { CheckboxGroup } from "@base-ui/react/checkbox-group";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { STATUS_TONE, type StatusTone } from "@repo/brand/status-tone";
import type { ReactNode } from "react";
import { cn } from "../../cn.js";
import { ICON_STROKE_WIDTH } from "../../icons/icon-size.js";
import { Check } from "../../icons/icons.js";
import { ignoredByReplay, REPLAY_PRIVATE, ReplayWords } from "../../session-replay-marks.js";
import {
  ROVING_ORIENTATION,
  ROVING_STOP,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";
import { PrivateMark } from "../row-mark/row-mark.js";
import {
  CHOICE_BOX_CORNER,
  CHOICE_BOX_FRAME,
  CHOICE_BOX_MARK,
  CHOICE_BOX_MARK_INK,
} from "./choice-box.js";

export const CHOICE_SELECT = {
  ONE: "one",
  MANY: "many",
} as const;

export type ChoiceSelect = (typeof CHOICE_SELECT)[keyof typeof CHOICE_SELECT];

export const CHOICE_LOOK = {
  PLAIN: "plain",
  MARKED: "marked",
  PILL: "pill",
  CARD: "card",
  ROWS: "rows",
} as const;

export type ChoiceLook = (typeof CHOICE_LOOK)[keyof typeof CHOICE_LOOK];

export const CHOICE_DENSITY = {
  REGULAR: "regular",
  COMPACT: "compact",
} as const;

export type ChoiceDensity = (typeof CHOICE_DENSITY)[keyof typeof CHOICE_DENSITY];

export const CHOICE_FLOW = {
  DOWN: "down",
  ACROSS: "across",
} as const;

export type ChoiceFlow = (typeof CHOICE_FLOW)[keyof typeof CHOICE_FLOW];

export const CHOICE_NUMBERED_ROWS = 9;

const LIST = "ui-choice-list min-w-0 m-0 p-0 [border:0] list-none";

const LIST_LOOK = {
  plain: "flex gap-1",
  marked: "flex gap-1",
  pill: "flex flex-row flex-wrap gap-1.5",
  card: "flex gap-2",
  rows: "flex",
} as const satisfies Record<ChoiceLook, string>;

const ROW =
  "ui-choice flex items-center gap-3 min-w-0 m-0 py-row-inset px-list-inset [border:0] rounded-control outline-offset-[calc(-1*var(--ui-focus-ring-width))] font-ui text-body text-left cursor-press transition-[--ui-choice-fill,background-color] duration-(--ui-duration-hover) ease-motion-exit";

const ROW_LOOK = {
  plain: "",
  marked: "",
  pill: "gap-icon-gap min-h-control py-1 px-3 rounded-[calc(var(--ui-control-height)/2)] text-caption leading-body",
  card: "p-0 flex-auto after:absolute after:inset-0 after:rounded-control after:content-['']",
  rows: "p-0 flex-auto",
} as const satisfies Record<ChoiceLook, string>;

const ROW_ACROSS = "flex-[1_1_0] items-start";

const CONTROL = cn(
  "ui-choice-control inline-grid flex-none place-items-center box-border border-solid transition-[background-color,border-color] duration-(--ui-duration-hover) ease-motion-exit",
  CHOICE_BOX_FRAME,
);

const CONTROL_ACCENT_FILL = "border-accent-fill bg-accent-fill";

const CONTROL_TONE_FILL = "border-tone-ink bg-tone-ink";

const CONTROL_MARK = {
  radio: "after:size-1.5 after:rounded-[50%] after:content-['']",
  box: CHOICE_BOX_MARK,
} as const;

const CONTROL_INK = {
  radio: { accent: "after:bg-on-accent", toned: "after:bg-ground" },
  box: { accent: CHOICE_BOX_MARK_INK, toned: "after:border-ground" },
} as const;

const PILL_MARK =
  "ui-choice-pill-mark inline-grid flex-none place-items-center size-3.5 box-border rounded-ui-full border-[1.5px] border-solid transition-[background-color,border-color] duration-(--ui-duration-hover) ease-motion-exit";

const PILL_MARK_STATE = {
  rest: "border-muted-foreground",
  picked: "border-accent-fill bg-accent-fill text-on-accent",
} as const;

const CARD = "ui-choice-card relative isolate flex flex-col gap-2 p-3 rounded-control";

const ROWS_ROW = "ui-choice-card flex flex-col gap-2 px-settings-row-inline py-settings-row-block";

const ROWS_ROW_COMPACT = "ui-choice-card flex flex-col gap-2 px-settings-row-inline py-row-inset";

const ROWS_ROW_FLUSH = "px-0";

const ROWS_ROW_NESTED = "border-t-0";

const ROWS_BODY_INSET = "ps-[calc(var(--ui-space-16)+var(--ui-space-12))]";

const CARD_RING = {
  rest: "[box-shadow:inset_0_0_0_1px_var(--ui-color-border)]",
  picked: "[box-shadow:inset_0_0_0_1px_var(--ui-color-border-selected)]",
} as const;

export interface ChoiceOption<Value extends string> {
  value: Value;
  label: string;
  detail?: string | undefined;
  badge?: string | undefined;
  mark?: ReactNode;
  after?: ReactNode;
  aside?: ReactNode;
  below?: ReactNode;
  state?: ReactNode;
  disabled?: boolean | undefined;
  locked?: boolean | undefined;
  privateLabel?: string | undefined;
  tone?: StatusTone | undefined;
  replayMasked?: boolean | undefined;
}

interface ChoiceListBase<Value extends string> {
  legend: string;
  options: readonly ChoiceOption<Value>[];
  value: readonly Value[];
  words?: WordsDrawer | undefined;
}

export type WordsDrawer = (written: string) => ReactNode;

const NESTED_CONTROL = "a[href], button, [role='button'], [role='link']";

function throughNested(event: React.SyntheticEvent<HTMLElement>): boolean {
  const { target, currentTarget } = event;

  return target instanceof Element && target.closest(NESTED_CONTROL) !== currentTarget;
}

export interface ChoiceListOpen<Value extends string> extends ChoiceListBase<Value> {
  settled?: false | undefined;
  select?: ChoiceSelect | undefined;
  clearable?: boolean | undefined;
  disabled?: boolean | undefined;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  required?: boolean | undefined;
  busy?: boolean | undefined;
  readOnly?: boolean | undefined;
  look?: ChoiceLook | undefined;
  density?: ChoiceDensity | undefined;
  flush?: boolean | undefined;
  nested?: boolean | undefined;
  numbered?: boolean | undefined;
  flow?: ChoiceFlow | undefined;
  focusRef?: React.RefObject<HTMLButtonElement | null> | undefined;
  onChange: (value: readonly Value[]) => void;
}

export interface ChoiceListSettled<Value extends string> extends ChoiceListBase<Value> {
  settled: true;
  pickedNote: ReactNode;
}

function PickedCheck({ className }: { className: string }): React.JSX.Element {
  return (
    <Check
      className={cn("ui-choice-check size-caption-glyph align-[-0.125em]", className)}
      strokeWidth={ICON_STROKE_WIDTH}
      aria-hidden="true"
      focusable="false"
    />
  );
}

function PillMark({ checked }: { checked: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(PILL_MARK, checked ? PILL_MARK_STATE.picked : PILL_MARK_STATE.rest)}
      aria-hidden="true"
    >
      {checked ? (
        <Check className="size-2.5" strokeWidth={ICON_STROKE_WIDTH} focusable="false" />
      ) : null}
    </span>
  );
}

function PillLead({ radio, checked }: { radio: boolean; checked: boolean }): React.JSX.Element {
  if (!radio) return <PillMark checked={checked} />;

  return <PickedCheck className={cn("flex-none m-0", checked ? "block" : "hidden")} />;
}

function afterPress<Value extends string>(
  props: ChoiceListOpen<Value>,
  pressed: Value,
): readonly Value[] | undefined {
  const { value, select = CHOICE_SELECT.ONE } = props;
  const checked = value.includes(pressed);

  if (select === CHOICE_SELECT.MANY) {
    return checked ? value.filter((each) => each !== pressed) : [...value, pressed];
  }

  if (!checked) return [pressed];

  return props.clearable === true ? [] : undefined;
}

function labelFlex(option: ChoiceOption<string>, look: ChoiceLook | undefined): string {
  if (look === CHOICE_LOOK.PILL) return "flex-initial";

  if (option.badge === undefined) return "flex-[1_1_0]";

  return look === CHOICE_LOOK.CARD ? "flex-[1_1_6em]" : "flex-[1_1_10em]";
}

function asWritten(written: string): ReactNode {
  return written;
}

function ChoiceWords({
  option,
  look,
  compact = false,
  nested = false,
  after,
  number,
  words = asWritten,
}: {
  option: ChoiceOption<string>;
  look?: ChoiceLook | undefined;
  compact?: boolean;
  nested?: boolean;
  after?: ReactNode;
  number?: number | undefined;
  words?: WordsDrawer | undefined;
}): React.JSX.Element {
  const hung = after ?? option.after;
  const name = <ReplayWords masked={option.replayMasked}>{words(option.label)}</ReplayWords>;

  return (
    <span className={cn("ui-choice-words flex flex-auto flex-col gap-0.5 min-w-0")}>
      <span className="ui-choice-head flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <span
          className={cn(
            "ui-choice-label min-w-0 wrap-anywhere",
            nested ? "font-text" : "font-label",
            labelFlex(option, look),
          )}
        >
          {option.privateLabel === undefined ? (
            name
          ) : (
            <span className="flex items-center gap-ui-4">
              <span className="min-w-0">{name}</span>
              <PrivateMark label={option.privateLabel} />
            </span>
          )}
          {!compact || option.state === undefined || option.state === null ? null : (
            <>
              <span className="sr-only">{"\u00a0"}</span>
              <span className="ui-choice-state ms-icon-gap text-caption text-muted-foreground">
                {option.state}
              </span>
            </>
          )}
          {hung === undefined || hung === null ? null : (
            <span className="ui-choice-after ms-icon-gap inline-flex align-baseline">{hung}</span>
          )}
        </span>
        {option.badge === undefined && number === undefined ? null : (
          <span className="ui-choice-end inline-flex flex-none items-center gap-2">
            {option.badge === undefined ? null : (
              <span className="ui-choice-badge text-muted-foreground text-caption leading-body whitespace-nowrap">
                {option.badge}
              </span>
            )}
            {number === undefined ? null : (
              <span
                className="ui-choice-number min-w-[1ch] text-muted-foreground text-caption leading-body tabular-nums text-center"
                aria-hidden="true"
              >
                {number}
              </span>
            )}
          </span>
        )}
      </span>
      {compact || option.state === undefined || option.state === null ? null : (
        <span className="ui-choice-state text-caption">{option.state}</span>
      )}
      {option.detail === undefined ? null : (
        <span className="ui-choice-detail text-caption">
          <ReplayWords masked={option.replayMasked}>{words(option.detail)}</ReplayWords>
        </span>
      )}
    </span>
  );
}

function ChoiceControl({
  radio,
  checked,
  tone,
  inCard,
}: {
  radio: boolean;
  checked: boolean;
  tone: StatusTone | undefined;
  inCard: boolean;
}): React.JSX.Element {
  const control = radio ? "radio" : "box";
  const toned = tone !== undefined && tone !== STATUS_TONE.NEUTRAL;

  return (
    <span
      className={cn(
        CONTROL,
        radio ? "rounded-[50%]" : CHOICE_BOX_CORNER,
        inCard
          ? "mt-0 self-center [:disabled>&]:opacity-disabled"
          : "self-start mt-[calc((var(--ui-type-body-leading)-var(--ui-space-16))/2)]",
        !checked && "border-muted-foreground",
        checked && (toned ? CONTROL_TONE_FILL : CONTROL_ACCENT_FILL),
        checked && CONTROL_MARK[control],
        checked && CONTROL_INK[control][toned ? "toned" : "accent"],
      )}
      data-control={control}
      aria-hidden="true"
    />
  );
}

function RowInside({
  radio,
  option,
  checked,
  look,
  compact = false,
  nested,
  number,
  words,
}: {
  radio: boolean;
  option: ChoiceOption<string>;
  checked: boolean;
  look: ChoiceLook;
  compact?: boolean;
  nested: boolean;
  number: number | undefined;
  words: WordsDrawer | undefined;
}): React.JSX.Element {
  return (
    <>
      {look === CHOICE_LOOK.PILL ? <PillLead radio={radio} checked={checked} /> : null}
      {look === CHOICE_LOOK.MARKED || held(look) ? (
        <ChoiceControl radio={radio} checked={checked} tone={option.tone} inCard={held(look)} />
      ) : null}
      {option.mark === undefined ? null : (
        <span
          className={cn(
            "ui-choice-mark inline-flex flex-none",
            option.replayMasked === true && REPLAY_PRIVATE,
          )}
        >
          {option.mark}
        </span>
      )}
      <ChoiceWords
        option={option}
        look={look}
        compact={compact}
        nested={nested}
        number={number}
        words={words}
      />
    </>
  );
}

function unavailable(option: ChoiceOption<string>): boolean {
  return option.disabled === true || option.locked === true;
}

function held(look: ChoiceLook): boolean {
  return look === CHOICE_LOOK.CARD || look === CHOICE_LOOK.ROWS;
}

function ChoiceRow({
  radio,
  option,
  checked,
  tabStop,
  disabled,
  readOnly,
  dims,
  look,
  compact = false,
  flush,
  nested,
  across,
  number,
  focusRef,
  words,
  onPress,
}: {
  radio: boolean;
  option: ChoiceOption<string>;
  checked: boolean;
  tabStop: boolean;
  disabled: boolean;
  readOnly: boolean;
  dims: boolean;
  look: ChoiceLook;
  compact?: boolean;
  flush: boolean;
  nested: boolean;
  across: boolean;
  number: number | undefined;
  focusRef: React.RefObject<HTMLButtonElement | null> | undefined;
  words: WordsDrawer | undefined;
  onPress: () => void;
}): React.JSX.Element {
  const card = held(look);

  const attributes = {
    ref: focusRef,
    render: <button type="button" />,
    nativeButton: true,
    value: option.value,
    "data-value": option.value,
    inputRef: ignoredByReplay,
    ...rovingItem(),
    tabIndex: tabStop && !readOnly ? 0 : -1,
    className: cn(
      ROW,
      ROW_LOOK[look],
      across && !card && ROW_ACROSS,
      "disabled:cursor-default aria-disabled:cursor-default",
      dims && "disabled:opacity-disabled",
    ),
    "data-tone": option.tone,
    disabled,
    readOnly,
    "aria-disabled": readOnly || undefined,
    "aria-keyshortcuts": number === undefined ? undefined : String(number),
    onClick: (event: React.MouseEvent<HTMLElement> & { preventBaseUIHandler: () => void }) => {
      event.preventBaseUIHandler();

      if (readOnly || throughNested(event)) return;
      onPress();
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement> & { preventBaseUIHandler: () => void }) => {
      if (event.key === "Enter") event.preventBaseUIHandler();
    },
    onFocus: (event: React.FocusEvent<HTMLElement> & { preventBaseUIHandler: () => void }) => {
      event.preventBaseUIHandler();
    },
  } as const;

  const inside = (
    <RowInside
      radio={radio}
      option={option}
      checked={checked}
      look={look}
      compact={compact}
      nested={nested && look === CHOICE_LOOK.ROWS}
      number={number}
      words={words}
    />
  );

  const row = radio ? (
    <Radio.Root {...attributes}>{inside}</Radio.Root>
  ) : (
    <Checkbox.Root {...attributes}>{inside}</Checkbox.Root>
  );

  if (!card) return row;
  const rows = look === CHOICE_LOOK.ROWS;

  return (
    <div
      className={cn(
        rows ? (compact ? ROWS_ROW_COMPACT : ROWS_ROW) : CARD,
        rows && flush && ROWS_ROW_FLUSH,
        rows && nested && ROWS_ROW_NESTED,
        !rows && (checked ? CARD_RING.picked : CARD_RING.rest),
        (option.detail !== undefined || option.locked === true) && "opacity-55",
      )}
      data-checked={checked}
      data-unavailable={option.detail === undefined ? undefined : true}
    >
      <div className="ui-choice-card-head flex items-center justify-between gap-2">
        {row}
        {option.aside === undefined ? null : (
          <span className="ui-choice-aside text-caption-inline">{option.aside}</span>
        )}
      </div>
      {option.below === undefined || option.below === null ? null : (
        <div className={cn("ui-choice-card-body flex flex-col gap-1.5", rows && ROWS_BODY_INSET)}>
          {option.below}
        </div>
      )}
    </div>
  );
}

function listClass(look: ChoiceLook, flow: ChoiceFlow): string {
  const down = look !== CHOICE_LOOK.PILL && flow === CHOICE_FLOW.DOWN;

  return cn(LIST, LIST_LOOK[look], down ? "flex-col" : "flex-row");
}

function OpenChoices<Value extends string>(props: ChoiceListOpen<Value>): React.JSX.Element {
  const {
    legend,
    options,
    value,
    disabled = false,
    readOnly = false,
    describedBy,
    invalid,
    required,
    busy,
    focusRef,
    words,
    select = CHOICE_SELECT.ONE,
    look = CHOICE_LOOK.PLAIN,
    density = CHOICE_DENSITY.REGULAR,
    flush = false,
    nested = false,
    numbered = false,
    flow = CHOICE_FLOW.DOWN,
  } = props;

  const one = select === CHOICE_SELECT.ONE;
  const still = disabled || readOnly;
  const open = options.filter((option) => !unavailable(option));
  const landing = open.find((option) => value.includes(option.value)) ?? open[0];

  const roving = useRovingKeys<HTMLElement>({
    orientation: ROVING_ORIENTATION.BOTH,
    stop: one ? ROVING_STOP.CHOSEN : ROVING_STOP.NONE,
    moveTo: (row) => {
      row.focus();
      const landed = options.find((option) => option.value === row.dataset.value);

      if (one && landed !== undefined && !value.includes(landed.value)) {
        props.onChange([landed.value]);
      }
    },
  });

  const press = (pressed: Value) => {
    const next = afterPress(props, pressed);

    if (next !== undefined) props.onChange(next);
  };

  const onKeyDown = (
    event: React.KeyboardEvent<HTMLElement> & { preventBaseUIHandler: () => void },
  ) => {
    event.preventBaseUIHandler();

    if (!still) roving.onKeyDown(event);
  };

  const rows = options.map((option, index) => (
    <ChoiceRow
      key={option.value}
      radio={one}
      option={option}
      checked={value.includes(option.value)}
      tabStop={!one}
      disabled={disabled || unavailable(option)}
      readOnly={readOnly}
      dims={!readOnly && !held(look)}
      look={look}
      compact={density === CHOICE_DENSITY.COMPACT}
      flush={flush}
      nested={nested}
      across={flow === CHOICE_FLOW.ACROSS}
      number={numbered && index < CHOICE_NUMBERED_ROWS ? index + 1 : undefined}
      focusRef={option === landing ? focusRef : undefined}
      words={words}
      onPress={() => press(option.value)}
    />
  ));

  const group = {
    "aria-label": legend,
    "aria-describedby": describedBy,
    "aria-invalid": invalid,
    "aria-required": required,
    "aria-busy": busy,
    className: listClass(look, flow),
    "data-flow": flow,
    "data-look": look,
    "data-read-only": readOnly || undefined,
  };

  if (!one) {
    return (
      <CheckboxGroup
        {...group}
        {...roving}
        render={<fieldset />}
        value={[...value]}
        onKeyDown={onKeyDown}
      >
        {rows}
      </CheckboxGroup>
    );
  }

  return (
    <RadioGroup
      {...group}
      value={value[0] ?? null}
      readOnly={readOnly || undefined}
      {...roving}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        event.preventBaseUIHandler();
        roving.onFocus(event);
      }}
    >
      {rows}
    </RadioGroup>
  );
}

function SettledChoices<Value extends string>({
  legend,
  options,
  value,
  pickedNote,
  words,
}: ChoiceListSettled<Value>): React.JSX.Element {
  return (
    <ul aria-label={legend} className={listClass(CHOICE_LOOK.PLAIN, CHOICE_FLOW.DOWN)}>
      {options.map((option) => {
        const picked = value.includes(option.value);

        return (
          <li key={option.value} className={ROW} data-picked={picked}>
            {option.mark === undefined ? null : (
              <span
                className={cn(
                  "ui-choice-mark inline-flex flex-none",
                  option.replayMasked === true && REPLAY_PRIVATE,
                )}
              >
                {option.mark}
              </span>
            )}
            <ChoiceWords
              option={option}
              words={words}
              after={
                picked ? (
                  <span className="ui-choice-picked ml-2 text-muted-foreground text-caption leading-body font-caption whitespace-nowrap">
                    <PickedCheck className="mr-0.5" />
                    {pickedNote}
                  </span>
                ) : null
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

export function ChoiceList<Value extends string>(
  props: ChoiceListOpen<Value> | ChoiceListSettled<Value>,
): React.JSX.Element {
  return props.settled === true ? <SettledChoices {...props} /> : <OpenChoices {...props} />;
}
