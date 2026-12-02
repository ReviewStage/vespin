import { draftKindOf } from "@repo/features/draft-text";
import {
  ASK_PRESS,
  INBOX_MISSING,
  type InboxMissing,
  unnamedStep,
} from "@repo/features/inbox-ask-words";
import {
  answeredDraft,
  askNumberedPick,
  doDecision,
  EMPTY_INBOX_DRAFT,
  fieldValueOf,
  type InboxDraft,
  picksNone,
  shownTicks,
  stepParts,
  withDoPress,
  withNoneOfThese,
  withPicks,
  withStep,
  withValue,
} from "@repo/features/inbox-draft";
import {
  ANSWER_TONE,
  type AnswerTone,
  decideButtons,
  type InboxKnownAsk,
  knownAsk,
  RECOMMENDED,
} from "@repo/features/inbox-list-model";
import { askHasControls } from "@repo/features/inbox-settled-asks";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_REPLY,
  type InboxAnswers,
  type InboxAsk,
  type InboxChoice,
  type InboxField,
  type InboxForm,
  type InboxItem,
  type InboxReadAsk,
  NONE_OF_THESE,
  optionsCarryMedia,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { CHAT_ASK_RESOLVED_WORDS } from "@repo/features/manager-chat-ask";
import { FIELD_WORDS } from "@repo/features/words";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_LOOK,
  CHOICE_SELECT,
  Checkbox,
  ChoiceList,
  type ChoiceOption,
  COMPOSER_LOOK,
  CodeCard,
  ComposerFrame,
  type FieldControl,
  FormField,
  GAP,
  IconButton,
  LAYOUT_ELEMENT,
  QuietWords,
  ReadableControls,
  Stack,
  SteppedBack,
  TEXT_ELEMENT,
  TEXT_FIELD_TYPE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
  Tooltip,
  type WordsDrawer,
} from "@repo/ui";
import { isComposingKey } from "@repo/ui/composing-key";
import { CheckIcon, GLYPH, Undo2Icon } from "@repo/ui/icons";
import { createContext, Fragment, useCallback, useEffect, useRef } from "react";
import { copyThroughShell } from "../copy-feedback.js";
import { MarkdownMessage } from "../markdown-message.js";
import { type InboxResolver, resolveAction } from "./inbox-close.js";
import { type FormTextDoors, type FormTextProps, InboxFormText } from "./inbox-form-text.js";
import { OptionCardMedia } from "./inbox-option-media.js";
import { ANSWER_STATUS_TONE } from "./inbox-stamp.js";
import { REPLY_SCOPE } from "./reply-to-selection.js";
import { SentWords } from "./skill-chip.js";
import { useMentionLink } from "./task-mentions.js";
import { DraftFence } from "./transcript-markdown.js";
import { useOpenLink } from "./use-open-link.js";

/**
 * inbox-ask-controls.tsx -- what an ask asks for, drawn as the Inbox draws it: a `decide`'s options or its two presses, a `do`'s steps and presses, an `answer`'s fields, open or as an answer left them, and the words an ask stands at once it no longer waits.
 *
 * The pieces here are the Inbox's own (`inbox-pane.tsx`). An open ask's controls attach its answer to a draft as they
 * are pressed, picked, ticked, or filled, the box's Send sending it; an
 * answered ask's stand as the answer left them, read-only and at full
 * strength. Enter on an option or in a field sends the box the controls
 * stand in (`DraftQuestion`), a form of several fields too, where Space or
 * a press picks an option. An ask's words, its options, its steps, and its
 * fields' names, select and copy whether it is open or not
 * (`ReadableControls`), as do the presses an answer gave and the values it
 * filled in, a drag over them picking and ticking nothing, and stand Reply
 * over them as the words around them do (`reply-to-selection.tsx`), a
 * field's own typing aside.
 */

/** An ask's box, in an Inbox thread, which gives way to its column. */
export const INBOX_ASK_BOX = "inbox-ask min-w-0";

/** An ask's kind at its head, in the label's weight. */
export const INBOX_ASK_KIND = "inbox-ask-kind font-ui-medium text-foreground";

/** Where an ask stands at its head, its glyph at the caption's glyph size before its words. */
export const INBOX_ASK_STANDING =
  "inbox-ask-standing inline-flex min-w-0 items-center gap-tight-gap [&>svg]:size-ui-12 [&>svg]:flex-none";

/** An ask's presses on one line, wrapping where the column is narrow. */
const INBOX_ASK_PRESSES = "inbox-ask-presses flex flex-wrap gap-control-gap";

/** The words a choice's open options are named by, for a reader that does not see the question over them. */
const CHOICE_LEGEND = "Options";

/**
 * The value None of these stands under among a choice's cards. Note that
 * it is no label an option could spell, since a label is words and this
 * opens with a character no one types.
 */
const NONE_VALUE = "\u0000none";

/**
 * Draws an option's words as a step's are drawn, its inline Markdown with
 * each link of ours as its chip, whose press opens it and picks nothing
 * (`ChoiceList`'s `words`).
 */
function useAskWords(): WordsDrawer {
  const openLink = useOpenLink();
  const link = useMentionLink();

  return useCallback(
    (written: string) => <MarkdownMessage words={written} inline link={link} openLink={openLink} />,
    [link, openLink],
  );
}

/** A choice's options as `@repo/ui`'s ChoiceList draws them, each the agent recommends wearing its badge, and each card its media. */
function choiceOptions(
  options: readonly (InboxChoice["options"][number] & { recommended: boolean })[],
  cards: boolean,
  words: WordsDrawer,
): ChoiceOption<string>[] {
  // Note that a card's detail would step it back as unavailable, so a card says its trade-off as its state.
  const drawn = options.map((option) => ({
    value: option.label,
    label: option.label,
    ...(cards
      ? {
          state: option.detail === undefined ? undefined : words(option.detail),
          below: <OptionCardMedia option={option} />,
        }
      : { detail: option.detail }),
    badge: option.recommended ? RECOMMENDED : undefined,
  }));

  return cards ? [...drawn, { value: NONE_VALUE, label: NONE_OF_THESE }] : drawn;
}

/** What a choice's cards hold picked: the options the draft picks, or None of these alone. */
function cardValues(draft: InboxDraft): readonly string[] {
  return picksNone(draft) ? [NONE_VALUE] : draft.choices;
}

/**
 * The draft after a choice's cards change to `values`: None of these picked
 * where it is newly among them, letting every option go, and else the
 * options among them, letting None of these go.
 */
function withCardValues(draft: InboxDraft, values: readonly string[]): InboxDraft {
  const none = values.includes(NONE_VALUE);

  if (none && !picksNone(draft)) return withNoneOfThese(draft);
  const choices = values.filter((value) => value !== NONE_VALUE);

  if (none && choices.length === 0) return draft;

  return withPicks(picksNone(draft) ? withNoneOfThese(draft) : draft, choices);
}

/** Where a choice's open options stand, which a number key and Enter's way to what is missing find them by. */
const OPTIONS_ATTRIBUTE = "data-inbox-options";

/** The options of the open item's choice, in their order. */
function optionRows(pane: HTMLElement): HTMLButtonElement[] {
  return [
    ...pane.querySelectorAll<HTMLButtonElement>(
      `[${OPTIONS_ATTRIBUTE}] [role="radio"], [${OPTIONS_ATTRIBUTE}] [role="checkbox"]`,
    ),
  ];
}

/**
 * A choice's options, a radio list where it takes one and a checkbox list
 * where it takes several, each pressed to pick it and pressed again to let
 * it go. Where `numbered`, each of the first nine wears the number that
 * picks it, which the Inbox's pane answers (`useOptionNumbers`). Read-only,
 * it is the choice as it was answered, the picks checked, which no press,
 * key, or number reaches, and which Enter's way to an option passes by.
 */
function ChoiceOptions({
  choice,
  draft,
  disabled,
  numbered = false,
  readOnly = false,
  onDraft,
}: {
  choice: Pick<InboxChoice, "options" | "multiple" | "recommended" | "recommendations">;
  draft: InboxDraft;
  disabled: boolean;
  numbered?: boolean;
  readOnly?: boolean;
  onDraft: (draft: InboxDraft) => void;
}): React.JSX.Element {
  const cards = optionsCarryMedia(choice);
  const words = useAskWords();

  const options = choiceOptions(
    choice.options.map((option) => ({
      ...option,
      recommended: recommendedLabels(choice).includes(option.label),
    })),
    cards,
    words,
  );

  return (
    <div {...(readOnly ? {} : { [OPTIONS_ATTRIBUTE]: "" })}>
      <ChoiceList
        legend={CHOICE_LEGEND}
        options={options}
        words={words}
        value={cards ? cardValues(draft) : draft.choices}
        select={choice.multiple === true ? CHOICE_SELECT.MANY : CHOICE_SELECT.ONE}
        look={cards ? CHOICE_LOOK.CARD : CHOICE_LOOK.MARKED}
        numbered={numbered && !readOnly && !cards}
        clearable
        disabled={disabled}
        readOnly={readOnly}
        onChange={(choices) =>
          onDraft(cards ? withCardValues(draft, choices) : { ...draft, choices: [...choices] })
        }
      />
    </div>
  );
}

/** Whether a field may be left empty, since most must be filled. */
function optionalField(field: InboxField): boolean {
  return field.required !== true;
}

/** A yes or no's name, and "Optional" after it where it may be left empty, in the muted caption `FormField` sets it in. */
function CheckboxWords({ field }: { field: InboxField }): React.JSX.Element {
  return (
    <>
      {field.label}
      {optionalField(field) ? (
        <>
          {" "}
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {FIELD_WORDS.OPTIONAL}
          </Text>
        </>
      ) : null}
    </>
  );
}

/** How a form's text fields are drawn where the caller draws its own: the Inbox's composer field. */
type FormText = (props: FormTextProps) => React.ReactNode;

/**
 * The parts of a field a frame's attributes name, which Enter's way to an
 * empty field finds it by; a field filled in as answered is named apart,
 * so that way never lands on one.
 */
function fieldFrame(field: InboxField, readOnly: boolean) {
  return readOnly
    ? ({
        className: "inbox-field flex min-w-0 flex-col gap-item-gap",
        "data-inbox-answered-field": field.type,
      } as const)
    : ({
        className: "inbox-field flex min-w-0 flex-col gap-item-gap",
        "data-inbox-field": field.type,
        "data-inbox-field-label": field.label,
      } as const);
}

/**
 * A text or number field's value as an answer gave it, in the field's own
 * frame: drawn as the agent's tab draws a sent message, so a mention it
 * holds is its chip, and empty where the field was left empty. Note that
 * the composer's editor is not loaded for it, since nothing is written
 * here, and that a number is words here rather than a read-only field,
 * since a reply quotes no selection inside a field
 * (`reply-to-selection.tsx`).
 */
function AnsweredText({
  control,
  words,
}: {
  control: FieldControl;
  words: string;
}): React.JSX.Element {
  return (
    <ComposerFrame look={COMPOSER_LOOK.INPUT} className="inbox-field-composer" data-read-only="">
      {/* biome-ignore lint/a11y/useSemanticElements: the words hold mention chips, which no native field can, and speak as the read-only field they stand for. */}
      <div
        className="inbox-field-words m-0 box-border min-h-inbox-field-words px-control-inset py-item-gap wrap-anywhere select-text"
        role="textbox"
        aria-readonly="true"
        aria-multiline="true"
        aria-labelledby={control.labelId}
        aria-describedby={control["aria-describedby"]}
        tabIndex={-1}
      >
        {words === "" ? null : <SentWords text={words} />}
      </div>
    </ComposerFrame>
  );
}

/**
 * One field of a form, its name over its control and left-aligned as every
 * field is, "Optional" after the name of one that may be left empty: a
 * text field the caller's own or `@repo/ui`'s, a number a short field, a
 * select its options as pills that wrap, the one the agent recommends
 * wearing its badge, its pick taken back by pressing it again, since a
 * field left empty, required or not, is sent without it, and a yes or no a
 * checkbox beside its name. Read-only, each
 * control stands as the answer filled it, which nothing changes.
 */
function InboxFormField({
  field,
  draft,
  disabled,
  readOnly,
  text,
  onDraft,
}: {
  field: InboxField;
  draft: InboxDraft;
  disabled: boolean;
  readOnly: boolean;
  text: FormText | undefined;
  onDraft: (draft: InboxDraft) => void;
}): React.JSX.Element {
  const value = fieldValueOf(draft, field.label);

  const set = (next: string | number | boolean | undefined) =>
    onDraft(withValue(draft, field.label, next));

  switch (field.type) {
    case INBOX_FIELD.TEXT:
      return (
        <div {...fieldFrame(field, readOnly)}>
          <FormField
            label={field.label}
            optional={optionalField(field)}
            count={
              readOnly
                ? undefined
                : {
                    length: value === undefined ? 0 : String(value).length,
                    limit: INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS,
                  }
            }
          >
            {(control) => {
              const words = value === undefined ? "" : String(value);

              const onChange = (typed: string | undefined) =>
                set(typed === undefined || typed === "" ? undefined : typed);

              if (readOnly) return <AnsweredText control={control} words={words} />;

              return text === undefined ? (
                <TextField
                  field={control}
                  maxLength={INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS}
                  value={words}
                  disabled={disabled}
                  onChange={onChange}
                />
              ) : (
                text({ field, control, value: words, disabled, onChange })
              );
            }}
          </FormField>
        </div>
      );
    case INBOX_FIELD.NUMBER:
      return (
        <div {...fieldFrame(field, readOnly)}>
          <FormField label={field.label} optional={optionalField(field)}>
            {(control) => (
              <div className="inbox-field-short max-w-inbox-field-short">
                {readOnly ? (
                  <AnsweredText
                    control={control}
                    words={value === undefined ? "" : String(value)}
                  />
                ) : (
                  <TextField
                    field={control}
                    type={TEXT_FIELD_TYPE.NUMBER}
                    maxLength={INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS}
                    value={value === undefined ? undefined : Number(value)}
                    disabled={disabled}
                    onChange={set}
                  />
                )}
              </div>
            )}
          </FormField>
        </div>
      );
    case INBOX_FIELD.SELECT:
      return (
        <div {...fieldFrame(field, readOnly)}>
          <FormField label={field.label} optional={optionalField(field)}>
            {(control) => (
              <ChoiceList
                legend={field.label}
                describedBy={control["aria-describedby"]}
                required={control["aria-required"]}
                options={(field.options ?? []).map((option) => ({
                  value: option,
                  label: option,
                  badge: field.recommended === option ? RECOMMENDED : undefined,
                }))}
                value={(field.options ?? []).filter((option) => option === value)}
                look={CHOICE_LOOK.PILL}
                clearable
                disabled={disabled}
                readOnly={readOnly}
                onChange={(picked) => set(picked[0])}
              />
            )}
          </FormField>
        </div>
      );
    case INBOX_FIELD.BOOLEAN:
      return (
        <div {...fieldFrame(field, readOnly)}>
          <Checkbox checked={value === true} disabled={disabled} readOnly={readOnly} onChange={set}>
            <CheckboxWords field={field} />
          </Checkbox>
        </div>
      );
  }
}

/** A form's fields, stacked in the agent's order; its text fields drawn by `text` where it is given; read-only, as an answer filled them. */
function FormFields({
  form,
  draft,
  disabled,
  readOnly = false,
  text,
  onDraft,
}: {
  form: Pick<InboxForm, "fields">;
  draft: InboxDraft;
  disabled: boolean;
  readOnly?: boolean;
  text?: FormText | undefined;
  onDraft: (draft: InboxDraft) => void;
}): React.JSX.Element {
  return (
    <Stack gap={GAP.FIELD}>
      {form.fields.map((field) => (
        <InboxFormField
          key={field.label}
          field={field}
          draft={draft}
          disabled={disabled}
          readOnly={readOnly}
          text={text}
          onDraft={onDraft}
        />
      ))}
    </Stack>
  );
}

/** Answers no change, for the controls of an answer already given. */
function heldStill(): void {}

/** What an editor's own element matches, its words written in place, and a field of several lines. */
const WRITES_LINES = 'textarea, [contenteditable]:not([contenteditable="false"])';

/** Whether a key goes to whatever takes typing: a field, a select, or an editor. */
function takesTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  return target.isContentEditable || target.matches(`input, select, ${WRITES_LINES}`);
}

/** Whether a key goes to something written in lines, whose own Enter breaks one: an editor or a field of several lines. */
function writesLines(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  return target.isContentEditable || target.matches(WRITES_LINES);
}

/** Whether a key comes alone, with no modifier but perhaps Shift. */
function bareKey(event: { metaKey: boolean; ctrlKey: boolean; altKey: boolean }): boolean {
  return !event.metaKey && !event.ctrlKey && !event.altKey;
}

/**
 * Sends the open item's answer from wherever in its pane the developer
 * pressed Enter, through its box's own send, so the box's checks stand: an
 * answer complete goes, and one that is not takes the keyboard to what it
 * lacks (`InboxAnswerBox`).
 */
export function sendFromPane(pane: HTMLElement | null): void {
  pane?.querySelector<HTMLFormElement>("form.inbox-answer")?.requestSubmit();
}

/** What a field's own control matches, which takes the keyboard where the field is missing. */
const FIELD_CONTROL = 'input, [contenteditable="true"], button:not([tabindex="-1"]):not(:disabled)';

/**
 * Takes the keyboard, in the answer box `box`, to what its unfinished
 * answer lacks: the option a reader's Tab lands on, or the first of an
 * ask's two presses; the missing field's first control; or the note line
 * the box's words are written on, which stands outside the question's own.
 */
export function focusMissing(box: HTMLElement | null, missing: InboxMissing): void {
  if (box === null) return;

  switch (missing.kind) {
    case INBOX_MISSING.OPTION: {
      const rows = optionRows(box);

      const option =
        rows.find((row) => row.tabIndex === 0) ??
        rows[0] ??
        box.querySelector<HTMLElement>(`[${OPTIONS_ATTRIBUTE}] button`);

      option?.focus();

      return;
    }

    case INBOX_MISSING.FIELD: {
      const field = [...box.querySelectorAll<HTMLElement>("[data-inbox-field-label]")].find(
        (each) => each.dataset.inboxFieldLabel === missing.label,
      );

      field?.querySelector<HTMLElement>(FIELD_CONTROL)?.focus();

      return;
    }

    case INBOX_MISSING.WORDS:
      [...box.querySelectorAll<HTMLElement>('form.inbox-answer [contenteditable="true"]')]
        .find((editor) => editor.closest("[data-inbox-draft-ask]") === null)
        ?.focus();
  }
}

/** Whether a key goes to a link or a chip, in a step's say or an option's words, whose own Enter opens it. */
function opensLink(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches("a[href], [role='button']");
}

/**
 * Enter in an open item's question, on an option or in a form's field,
 * sends the answer, and never presses the option it stands on, which Space
 * or a press picks. Shift+Enter is no send, and an editor's Enter and a
 * link's are their own to hand on.
 */
function onResponseKey(
  pane: React.RefObject<HTMLElement | null>,
  event: React.KeyboardEvent,
): void {
  if (event.key !== "Enter" || event.shiftKey || event.altKey || isComposingKey(event)) return;

  if (writesLines(event.target) || opensLink(event.target)) return;
  // Note that the key is held back here, as it bubbles, which keeps a focused option's button from pressing it.
  event.preventDefault();
  sendFromPane(pane.current);
}

/** The keys 1 to 9, each the option of its number. */
const OPTION_NUMBER = /^[1-9]$/u;

/** Whether the number keys pick the options drawn in a place now, read as a key is pressed. */
export type OptionKeys = () => boolean;

/**
 * The place that gives the number keys to the open asks drawn under it,
 * which draws their options numbered: the classic Inbox's pane, a feed card
 * the keyboard stands on, or a thread standing in the column of its page
 * that holds the keys (`useColumnFocus`). None where no place gives them,
 * whose options are drawn unnumbered, since no key would pick them.
 */
export const OptionKeysContext = createContext<OptionKeys | undefined>(undefined);

/** The number keys heard while nothing holds the keyboard or what does stands inside `page`, so a focused row outside it, as a sidebar row, keeps its own keys. */
export function useOptionKeysIn(page: React.RefObject<HTMLElement | null>): OptionKeys {
  return useCallback(() => {
    const focused = document.activeElement;

    return (
      focused === null || focused === document.body || page.current?.contains(focused) === true
    );
  }, [page]);
}

/**
 * The number keys pick the options of `ask`, an open `decide`, 1 the
 * first, as a press on the option would, and take the keyboard to it,
 * while the place they stand in `hears` the key, but never from a field or
 * an editor, whose keys are its own, and never under a dialog. Note that
 * the keys are heard on the document, because a reader stepping a list with
 * J and K holds the keyboard on its row rather than in `box`, which holds
 * the options drawn: a number picks only an option drawn there.
 */
export function useOptionNumbers({
  box,
  ask,
  draft,
  onPicks,
  hears,
}: {
  box: React.RefObject<HTMLElement | null>;
  /** The open ask the keys pick from; none where nothing waits to be picked. */
  ask: InboxReadAsk | undefined;
  draft: InboxDraft;
  onPicks: (draft: InboxDraft) => void;
  hears: (event: KeyboardEvent) => boolean;
}): void {
  const latest = useRef({ ask, draft, onPicks, hears });
  latest.current = { ask, draft, onPicks, hears };
  const numbered = ask !== undefined;
  useEffect(() => {
    if (!numbered) return;

    const onKey = (event: KeyboardEvent) => {
      const { ask, draft, onPicks, hears } = latest.current;
      const shown = box.current;

      if (!OPTION_NUMBER.test(event.key) || !bareKey(event) || event.shiftKey) return;

      if (event.defaultPrevented || event.isComposing || takesTyping(event.target)) return;

      if (shown === null || document.querySelector('[aria-modal="true"]') !== null) return;

      if (ask === undefined || !hears(event)) return;
      const number = Number(event.key);
      // Note that a number picks only an option drawn, never one stepped aside while the box starts a new thread.
      const row = optionRows(shown)[number - 1];
      const picked = askNumberedPick(ask, draft, number);

      if (row === undefined || picked === undefined) return;
      event.preventDefault();
      onPicks(picked);
      row.focus();
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [numbered, box]);
}

/** What an open ask's presses send, and what they are drawn with. */
interface AskDoors {
  readonly draft: InboxDraft;
  readonly disabled: boolean;
  readonly text: FormTextDoors;
  readonly onDraft: (draft: InboxDraft) => void;
}

/**
 * A press of a two-press ask, open or as an answer left it, wearing the
 * glyph of the way it goes (`ToneGlyph`) either way, so a press reads the
 * same before and after it is given. Open, it attaches its answer to the
 * reply while pressed and takes it off pressed again; with no `onPress`, it
 * records the press given and takes none.
 */
function AskPress({
  label,
  variant = BUTTON_VARIANT.OUTLINE,
  recommended = false,
  tone,
  pressed,
  disabled = false,
  onPress,
}: {
  label: string;
  variant?: typeof BUTTON_VARIANT.OUTLINE | typeof BUTTON_VARIANT.QUIET;
  /** Whether the agent recommends it, which its badge says. */
  recommended?: boolean;
  tone: AnswerTone;
  pressed: boolean;
  disabled?: boolean;
  /** Attaches or takes off its answer; none where it records an answer already given. */
  onPress?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <Button
      variant={variant}
      size={BUTTON_SIZE.COMPACT}
      badge={recommended ? RECOMMENDED : undefined}
      pressed={pressed}
      disabled={disabled}
      readOnly={onPress === undefined}
      icon={<ToneGlyph tone={tone} pressed={pressed} />}
      onClick={onPress}
    >
      {label}
    </Button>
  );
}

/** What a step's card is headed where its fence names no language. */
const STEP_CODE_TITLE = "code";

/**
 * A to-do's step as its box and the box's words: its inline Markdown drawn,
 * bold, code, and links among it, a list in it run into the line (`inline`),
 * and a link pressed opening its page without ticking the box (`TextLink`).
 * Each fence standing in the step draws under the words as the window's one
 * code card, its lines kept and its Copy taking them whole, or as a draft to
 * be sent elsewhere where it is fenced ```slack, ```email, or ```draft
 * (`DraftFence`), outside the box's press (`stepParts`); a step of a fence alone is named by its place.
 */
function StepBox({
  step,
  at,
  checked,
  disabled,
  readOnly,
  onChange,
}: {
  step: string;
  at: number;
  checked: boolean;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onChange: () => void;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const link = useMentionLink();
  const { say, fences } = stepParts(step);

  const detail =
    fences.length === 0 ? undefined : (
      <Stack gap={GAP.CONTROL}>
        {fences.map((fence, place) => (
          // A step's fences have no key of their own, and are never reordered.
          <Fragment key={place}>
            {draftKindOf(fence.lang ?? "") === undefined ? (
              <CodeCard
                title={fence.lang ?? STEP_CODE_TITLE}
                code={fence.code}
                copy={copyThroughShell}
              />
            ) : (
              <DraftFence language={fence.lang} code={fence.code} />
            )}
          </Fragment>
        ))}
      </Stack>
    );

  return (
    <Checkbox
      checked={checked}
      disabled={disabled}
      readOnly={readOnly}
      onChange={onChange}
      detail={detail}
    >
      {say === "" ? (
        unnamedStep(at)
      ) : (
        <MarkdownMessage words={say} inline link={link} openLink={openLink} />
      )}
    </Checkbox>
  );
}

/** An ask's controls, whose words select and copy, and a Reply quotes as the words around them. */
function AskWords({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="inbox-ask-words contents" {...{ [REPLY_SCOPE]: "" }}>
      <ReadableControls>{children}</ReadableControls>
    </div>
  );
}

/**
 * An open ask's controls, each attaching its answer to the reply rather
 * than sending it, and each press taking it off again: a `decide`'s options
 * numbered where the keys reach them, or its two small buttons where it is a yes or no
 * in other words; a `do`'s steps as
 * checkboxes, then Mark done, which ticks every one, and Couldn't do it;
 * an `answer`'s fields, whose values attach to the reply as they are
 * filled, with no press, a form filled in part sending what was filled;
 * nothing for an `answer` of words alone, whose reply's words are the answer.
 */
export function AskControls(props: {
  ask: InboxAsk;
  /** The item's title, which stands as the one step of a to-do that names none; none where nothing names that step. */
  title: string | undefined;
  doors: AskDoors;
  /** Whether a `decide`'s options wear the numbers that pick them, only where the number keys reach them. */
  numbered: boolean;
}): React.JSX.Element {
  return (
    <AskWords>
      <OpenControls {...props} />
    </AskWords>
  );
}

/** An open ask's controls, as `AskControls` holds them. */
function OpenControls({
  ask,
  title,
  doors,
  numbered,
}: {
  ask: InboxAsk;
  title: string | undefined;
  doors: AskDoors;
  numbered: boolean;
}): React.JSX.Element | null {
  const { draft, disabled, onDraft } = doors;

  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return decideButtons(ask) ? (
        <div className={INBOX_ASK_PRESSES} {...{ [OPTIONS_ATTRIBUTE]: "" }}>
          {ask.options.map((option, at) => {
            const picked = draft.choices.includes(option.label);

            return (
              <AskPress
                key={option.label}
                label={option.label}
                recommended={recommendedLabels(ask).includes(option.label)}
                tone={at === 0 ? ANSWER_TONE.AHEAD : ANSWER_TONE.BACK}
                pressed={picked}
                disabled={disabled}
                onPress={() => onDraft({ ...draft, choices: picked ? [] : [option.label] })}
              />
            );
          })}
        </div>
      ) : (
        <div className="inbox-ask-options">
          <ChoiceOptions
            choice={ask}
            draft={draft}
            disabled={disabled}
            numbered={numbered}
            onDraft={onDraft}
          />
        </div>
      );
    case INBOX_ASK.DO: {
      const steps = stepsOf(ask, title);
      const ticked = new Set(shownTicks(ask, draft));
      const decision = doDecision(ask, draft);

      return (
        <>
          {steps.length === 0 ? null : (
            <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.CONTROL} aria-label="Steps">
              {steps.map((step, at) => (
                // Steps have no key of their own, and are never reordered.
                <li key={at} data-inbox-step="">
                  <StepBox
                    step={step}
                    at={at}
                    checked={ticked.has(at)}
                    disabled={disabled}
                    onChange={() => onDraft(withStep(ask, draft, at))}
                  />
                </li>
              ))}
            </Stack>
          )}
          {/* Note that the two presses are the to-do's options, which Enter's way to what is missing finds. */}
          <div className={INBOX_ASK_PRESSES} {...{ [OPTIONS_ATTRIBUTE]: "" }}>
            <AskPress
              label={ASK_PRESS.DONE}
              tone={ANSWER_TONE.AHEAD}
              pressed={decision === INBOX_REPLY.DONE}
              disabled={disabled}
              onPress={() => onDraft(withDoPress(ask, draft, INBOX_REPLY.DONE))}
            />
            <AskPress
              label={ASK_PRESS.NOT_DONE}
              variant={BUTTON_VARIANT.QUIET}
              tone={ANSWER_TONE.BACK}
              pressed={decision === INBOX_REPLY.NOT_DONE}
              disabled={disabled}
              onPress={() => onDraft(withDoPress(ask, draft, INBOX_REPLY.NOT_DONE))}
            />
          </div>
        </>
      );
    }

    case INBOX_ASK.ANSWER:
      // An ask of words alone has no controls: the box's line is its answer.
      return ask.fields === undefined ? null : (
        <div className="inbox-ask-fields">
          <FormFields
            form={{ fields: ask.fields }}
            draft={draft}
            disabled={disabled}
            text={(props) => <InboxFormText {...props} doors={doors.text} />}
            onDraft={onDraft}
          />
        </div>
      );
  }
}

/**
 * The glyph a press wears for the way it goes, as the answer's stamp does:
 * a check going ahead, a turn back holding back. Only the press given spends
 * its answer's tone (`ANSWER_STATUS_TONE`), green or gray; the rest wear
 * their words' ink.
 */
function ToneGlyph({ tone, pressed }: { tone: AnswerTone; pressed: boolean }): React.JSX.Element {
  return (
    <span
      className="inbox-ask-pressed inline-flex text-tone-ink"
      data-tone={pressed ? ANSWER_STATUS_TONE[tone] : undefined}
    >
      {tone === ANSWER_TONE.AHEAD ? (
        <CheckIcon aria-hidden="true" />
      ) : (
        <Undo2Icon aria-hidden="true" />
      )}
    </span>
  );
}

/**
 * An ask's controls as they were left, in the look they had while it
 * waited and taking nothing: a `decide`'s options with `draft`'s picks
 * checked, or its two small buttons with the one pressed marked; a `do`'s
 * steps ticked as `draft` holds them, over Mark done and Couldn't do it
 * with the one `draft` pressed marked; an `answer`'s fields, each holding
 * what `draft` gives it. An `answer` of no fields has none, and draws nothing.
 */
export function HeldControls(props: {
  ask: InboxAsk;
  /** The item's title, which stands as the one step of a to-do that names none; none where nothing names that step. */
  title: string | undefined;
  draft: InboxDraft;
}): React.JSX.Element {
  return (
    <AskWords>
      <LeftControls {...props} />
    </AskWords>
  );
}

/** An ask's controls as they were left, as `HeldControls` holds them. */
function LeftControls({
  ask,
  title,
  draft,
}: {
  ask: InboxAsk;
  title: string | undefined;
  draft: InboxDraft;
}): React.JSX.Element | null {
  switch (ask.type) {
    case INBOX_ASK.DECIDE:
      return decideButtons(ask) ? (
        <div className={INBOX_ASK_PRESSES}>
          {ask.options.map((option, at) => (
            <AskPress
              key={option.label}
              label={option.label}
              recommended={recommendedLabels(ask).includes(option.label)}
              tone={at === 0 ? ANSWER_TONE.AHEAD : ANSWER_TONE.BACK}
              pressed={draft.choices.includes(option.label)}
            />
          ))}
        </div>
      ) : (
        <ChoiceOptions choice={ask} draft={draft} disabled={false} readOnly onDraft={heldStill} />
      );
    case INBOX_ASK.DO: {
      const steps = stepsOf(ask, title);
      const ticked = new Set(draft.steps ?? []);

      return (
        <>
          {steps.length === 0 ? null : (
            <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.CONTROL} aria-label="Steps">
              {steps.map((step, at) => (
                // Steps have no key of their own, and are never reordered.
                <li key={at} data-inbox-step="">
                  <StepBox
                    step={step}
                    at={at}
                    checked={ticked.has(at)}
                    readOnly
                    onChange={heldStill}
                  />
                </li>
              ))}
            </Stack>
          )}
          <div className={INBOX_ASK_PRESSES}>
            <AskPress
              label={ASK_PRESS.DONE}
              tone={ANSWER_TONE.AHEAD}
              pressed={draft.press === INBOX_REPLY.DONE}
            />
            <AskPress
              label={ASK_PRESS.NOT_DONE}
              variant={BUTTON_VARIANT.QUIET}
              tone={ANSWER_TONE.BACK}
              pressed={draft.press === INBOX_REPLY.NOT_DONE}
            />
          </div>
        </>
      );
    }

    case INBOX_ASK.ANSWER:
      return ask.fields === undefined ? null : (
        <FormFields
          form={{ fields: ask.fields }}
          draft={draft}
          disabled={false}
          readOnly
          onDraft={heldStill}
        />
      );
  }
}

/**
 * The open question's controls as the draft reply's card's body, over its
 * foot, with no card, border, or head of their own, since the agent's
 * message says what it asks: an Enter on an option or in a field sends the
 * card, a form of several fields too. Its × at the top end, where the item
 * can be closed, resolves it without answering, asked first
 * (`inbox-close.tsx`); its Enter presses the × rather than sending.
 */
export function DraftQuestion({
  pane,
  close,
  children,
}: {
  pane: React.RefObject<HTMLElement | null>;
  /** The Resolve that settles the item without answering; none where it cannot be resolved. */
  close?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className="inbox-draft-ask flex min-w-0 items-start gap-tight-gap px-list-inset pt-list-inset pb-tight-gap"
      data-inbox-draft-ask=""
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys it hears come from the options and fields inside it, whose Enter sends the card. */}
      <div
        className="flex min-w-0 flex-1 flex-col gap-block-gap"
        onKeyDown={(event) => onResponseKey(pane, event)}
      >
        {children}
      </div>
      {close}
    </div>
  );
}

/**
 * The open question's ×, at its card's top end: Resolve, as the item's ⋯
 * offers it, resolving at once with Undo (`inbox-close.tsx`), so Send only
 * ever sends an answer. Note that it wears ×, not Resolve's circle-check,
 * because on the card it turns down the very question it sits on, which
 * reads clearest as ×, and it takes no room from the options; its name and
 * tooltip say Resolve.
 */
export function QuestionResolve({
  item,
  resolver,
}: {
  item: InboxItem;
  resolver: InboxResolver | undefined;
}): React.JSX.Element | null {
  const resolve = resolveAction([item], resolver);

  return resolve === undefined ? null : (
    <Tooltip label={resolve.label}>
      <IconButton
        icon={<GLYPH.CLOSE />}
        label={resolve.label}
        size={BUTTON_SIZE.COMPACT}
        onClick={resolve.onSelect}
      />
    </Tooltip>
  );
}

/** The steps a `do` ask shows: its own, or the one its title names where it names none; none where nothing names that step. */
function stepsOf(ask: Extract<InboxAsk, { type: typeof INBOX_ASK.DO }>, title: string | undefined) {
  if (ask.steps.length > 0) return ask.steps;

  return title === undefined ? [] : [title];
}

/**
 * The ask a member's reply answered, at the head of that reply under their
 * face and name, in the reply's stamp's place: the ask's controls alone
 * (`HeldControls`), standing in the reply with no card around them, as the
 * answer left them, which say how it was answered. An `answer` of no fields
 * draws no card, its reply's words being the answer and the agent's message
 * saying it was answered (`AskBox`).
 */
export function AnsweredCard({
  ask,
  title,
  answers,
}: {
  ask: InboxAsk;
  /** The item's title, which stands as the one step of a to-do that names none; none where nothing names that step. */
  title: string | undefined;
  answers: InboxAnswers;
}): React.JSX.Element | null {
  if (!askHasControls(ask)) return null;

  return (
    // Note that it is no `inbox-ask` card: the controls stand in the reply itself, at its words' left edge.
    <div
      className="inbox-ask-answered mb-tight-gap flex min-w-0 flex-col gap-block-gap"
      data-inbox-answered=""
    >
      <HeldControls ask={ask} title={title} draft={answeredDraft(ask, answers)} />
    </div>
  );
}

/**
 * What ends an agent's message whose ask was replaced or withdrawn: its
 * controls as it offered them (`HeldControls`), stepped back to the muted
 * ink (`SteppedBack`), nothing picked and taking nothing, so what it used to
 * ask still reads in the thread and never as an answer; what became of it
 * is the thread's own line (`ThreadEvent`). An `answer` of words alone,
 * which has no controls, keeps none.
 */
export function HeldAsk({
  ask,
  title,
}: {
  ask: InboxKnownAsk;
  /** The item's title, which stands as the one step of a to-do that names none. */
  title: string;
}): React.JSX.Element | null {
  // A to-do naming no steps draws the item's title as its one step, and a later post may have renamed the item since, so the title it drew then is not known.
  if (!askHasControls(ask) || (ask.type === INBOX_ASK.DO && ask.steps.length === 0)) return null;

  return (
    <div
      className="inbox-ask-replaced flex min-w-0 flex-col gap-control-gap"
      data-inbox-replaced=""
    >
      <div
        className="inbox-ask-replaced-controls flex min-w-0 flex-col gap-block-gap"
        aria-disabled="true"
      >
        <SteppedBack>
          <HeldControls ask={ask} title={title} draft={EMPTY_INBOX_DRAFT} />
        </SteppedBack>
      </div>
    </div>
  );
}

/**
 * What heads a member's resolve of an ask without an answer, in the place an
 * answer's card stands (`AnsweredCard`): the ask's controls as it offered
 * them, stepped back with nothing picked (`HeldAsk`), where the read still
 * carries the ask and this build knows it, then the quiet words saying it
 * was resolved without an answer.
 */
export function ResolvedCard({
  ask,
  title,
}: {
  ask: InboxReadAsk | undefined;
  /** The item's title, which stands as the one step of a to-do that names none. */
  title: string;
}): React.JSX.Element {
  return (
    <div
      className="inbox-ask-answered mb-tight-gap flex min-w-0 flex-col gap-block-gap"
      data-inbox-resolved=""
    >
      {ask === undefined || !knownAsk(ask) ? null : <HeldAsk ask={ask} title={title} />}
      <QuietWords>{CHAT_ASK_RESOLVED_WORDS}</QuietWords>
    </div>
  );
}

/** What an ask's line says of one answered, where the answer itself is not drawn beside it. */
export const ANSWERED = "Answered";

/** Why an ask was taken back, as a muted sentence under the line saying so; nothing where none was said. */
export function WithdrawnWhy({ reason }: { reason: string | undefined }): React.JSX.Element | null {
  if (reason === undefined) return null;

  return (
    <p
      className="inbox-ask-why m-0 text-muted-foreground wrap-anywhere"
      data-inbox-withdrawn-why=""
    >
      {reason}
    </p>
  );
}

/** The quiet words an ask waiting on someone else ends its message with: "Waiting on" them. */
export function WaitingMarker({ on }: { on: string }): React.JSX.Element {
  return (
    <span data-inbox-marker="">
      <QuietWords>Waiting on {on}</QuietWords>
    </span>
  );
}
