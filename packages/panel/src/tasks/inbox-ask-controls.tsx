import { draftKindOf } from "@repo/features/draft-text";
import {
  INBOX_MISSING,
  type InboxMissing,
  STEP_WORDS,
  stepsDoneWords,
  stepsTallyWords,
  unnamedStep,
  unpickedAskWords,
} from "@repo/features/inbox-ask-words";
import {
  ALL_STEPS,
  type AllSteps,
  allStepsTicked,
  askNumberedPick,
  EMPTY_INBOX_DRAFT,
  fieldValueOf,
  type InboxDraft,
  picksNone,
  shownTicks,
  withAllSteps,
  withNoneOfThese,
  withPicks,
  withTick,
  withValue,
} from "@repo/features/inbox-draft";
import {
  ANSWER_TONE,
  type AnswerTone,
  decideButtons,
  type InboxKnownAsk,
  RECOMMENDED,
} from "@repo/features/inbox-list-model";
import { threadAnsweredAsk, threadAnsweredInWords } from "@repo/features/inbox-settled-asks";
import { stepParts } from "@repo/features/inbox-step-parts";
import {
  answeredAsk,
  answerOfBoolean,
  answerWords,
  BOOLEAN_ANSWER,
  booleanOfAnswer,
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_REPLY,
  type InboxAnswers,
  type InboxAsk,
  type InboxChoice,
  type InboxField,
  type InboxForm,
  type InboxMessage,
  type InboxPerson,
  type InboxReadAsk,
  knownOptionMedia,
  NONE_OF_THESE,
  optionsCarryMedia,
  recommendedLabels,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { SELECTION_WORDS } from "@repo/features/words";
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
  DISCLOSURE_SUMMARY,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  DocumentRule,
  type FieldControl,
  FormField,
  GAP,
  Inline,
  LAYOUT_ELEMENT,
  QuietWords,
  ReadableControls,
  Stack,
  TEXT_ELEMENT,
  TEXT_FIELD_TYPE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
  useKeptShown,
  type WordsDrawer,
  whileKeptShown,
} from "@repo/ui";
import { isComposingKey } from "@repo/ui/composing-key";
import { CheckIcon, Undo2Icon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { isWireBoolean } from "@repo/wire";
import { createContext, Fragment, useCallback, useEffect, useRef } from "react";
import { ActorRef } from "../actor-ref.js";
import { copyThroughShell } from "../copy-feedback.js";
import { MarkdownMessage } from "../markdown-message.js";
import { usePerson } from "../member-directory.js";
import { type FormTextDoors, type FormTextProps, InboxFormText } from "./inbox-form-text.js";
import { OptionCardMedia } from "./inbox-option-media.js";
import { ANSWER_STATUS_TONE } from "./inbox-stamp.js";
import { REPLY_SCOPE } from "./reply-to-selection.js";
import { SentWords } from "./skill-chip.js";
import { useMentionLink } from "./task-mentions.js";
import { DraftFence } from "./transcript-markdown.js";
import { useOpenLink } from "./use-open-link.js";

const INBOX_ASK_PRESSES = "inbox-ask-presses flex flex-wrap gap-control-gap";

const CHOICE_LEGEND = "Options";

const NONE_VALUE = "\u0000none";

function useAskWords(): WordsDrawer {
  const openLink = useOpenLink();
  const link = useMentionLink();

  return useCallback(
    (written: string) => <MarkdownMessage words={written} inline link={link} openLink={openLink} />,
    [link, openLink],
  );
}

function choiceOptions(
  options: readonly (InboxChoice["options"][number] & { recommended: boolean })[],
  cards: boolean,
  words: WordsDrawer,
): ChoiceOption<string>[] {
  const drawn = options.map((option) => ({
    value: option.label,
    label: option.label,
    ...(cards
      ? {
          state: option.detail === undefined ? undefined : words(option.detail),
          below:
            knownOptionMedia(option).length === 0 ? undefined : <OptionCardMedia option={option} />,
        }
      : { detail: option.detail }),
    badge: option.recommended ? RECOMMENDED : undefined,
  }));

  return cards ? [...drawn, { value: NONE_VALUE, label: NONE_OF_THESE }] : drawn;
}

function cardValues(draft: InboxDraft): readonly string[] {
  return picksNone(draft) ? [NONE_VALUE] : draft.choices;
}

function withCardValues(draft: InboxDraft, values: readonly string[]): InboxDraft {
  const none = values.includes(NONE_VALUE);

  if (none && !picksNone(draft)) return withNoneOfThese(draft);
  const choices = values.filter((value) => value !== NONE_VALUE);

  if (none && choices.length === 0) return draft;

  return withPicks(picksNone(draft) ? withNoneOfThese(draft) : draft, choices);
}

const OPTIONS_ATTRIBUTE = "data-inbox-options";

function optionRows(pane: HTMLElement): HTMLButtonElement[] {
  return [
    ...pane.querySelectorAll<HTMLButtonElement>(
      `[${OPTIONS_ATTRIBUTE}] [role="radio"], [${OPTIONS_ATTRIBUTE}] [role="checkbox"]`,
    ),
  ];
}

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
  onDraft?: ((draft: InboxDraft) => void) | undefined;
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
          onDraft?.(cards ? withCardValues(draft, choices) : { ...draft, choices: [...choices] })
        }
      />
    </div>
  );
}

function optionalField(field: InboxField): boolean {
  return field.required !== true;
}

type FormText = (props: FormTextProps) => React.ReactNode;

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
        {words === "" ? null : <SentWords text={words} autolinks={false} />}
      </div>
    </ComposerFrame>
  );
}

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
  onDraft?: ((draft: InboxDraft) => void) | undefined;
}): React.JSX.Element {
  const value = fieldValueOf(draft, field.label);

  const set = (next: string | number | boolean | undefined) =>
    onDraft?.(withValue(draft, field.label, next));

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
          <FormField label={field.label} optional={optionalField(field)}>
            {(control) => (
              <ChoiceList
                legend={field.label}
                describedBy={control["aria-describedby"]}
                required={control["aria-required"]}
                options={Object.values(BOOLEAN_ANSWER).map((answer) => ({
                  value: answer,
                  label: answer,
                  badge: field.recommended === answer ? RECOMMENDED : undefined,
                }))}
                value={isWireBoolean(value) ? [answerOfBoolean(value)] : []}
                look={CHOICE_LOOK.PILL}
                clearable
                disabled={disabled}
                readOnly={readOnly}
                onChange={([picked]) =>
                  set(picked === undefined ? undefined : booleanOfAnswer(picked))
                }
              />
            )}
          </FormField>
        </div>
      );
  }
}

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
  onDraft?: ((draft: InboxDraft) => void) | undefined;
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

const WRITES_LINES = 'textarea, [contenteditable]:not([contenteditable="false"])';

function takesTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  return target.isContentEditable || target.matches(`input, select, ${WRITES_LINES}`);
}

function writesLines(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  return target.isContentEditable || target.matches(WRITES_LINES);
}

function bareKey(event: { metaKey: boolean; ctrlKey: boolean; altKey: boolean }): boolean {
  return !event.metaKey && !event.ctrlKey && !event.altKey;
}

export function sendFromPane(pane: HTMLElement | null): void {
  pane?.querySelector<HTMLFormElement>("form.inbox-answer")?.requestSubmit();
}

const FIELD_CONTROL = 'input, [contenteditable="true"], button:not([tabindex="-1"]):not(:disabled)';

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

function opensLink(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches("a[href], [role='button']");
}

function onResponseKey(
  pane: React.RefObject<HTMLElement | null>,
  event: React.KeyboardEvent,
): void {
  if (event.key !== "Enter" || event.shiftKey || event.altKey || isComposingKey(event)) return;

  if (writesLines(event.target) || opensLink(event.target)) return;
  event.preventDefault();
  sendFromPane(pane.current);
}

const OPTION_NUMBER = /^[1-9]$/u;

export type OptionKeys = () => boolean;

export const OptionKeysContext = createContext<OptionKeys | undefined>(undefined);

export function useOptionKeysIn(page: React.RefObject<HTMLElement | null>): OptionKeys {
  return useCallback(() => {
    const focused = document.activeElement;

    return (
      focused === null || focused === document.body || page.current?.contains(focused) === true
    );
  }, [page]);
}

export function useOptionNumbers({
  box,
  ask,
  draft,
  onPicks,
  hears,
}: {
  box: React.RefObject<HTMLElement | null>;
  ask: InboxReadAsk | undefined;
  draft: InboxDraft;
  onPicks: (draft: InboxDraft) => void;
  hears: (event: KeyboardEvent) => boolean;
}): void {
  const latest = useRef({ ask, draft, onPicks, hears });
  latest.current = { ask, draft, onPicks, hears };
  const shownPage = useKeptShown();
  const numbered = ask !== undefined;
  useEffect(() => {
    if (!numbered) return undefined;

    return whileKeptShown(shownPage, () => {
      const onKey = (event: KeyboardEvent) => {
        const { ask, draft, onPicks, hears } = latest.current;
        const shown = box.current;

        if (!OPTION_NUMBER.test(event.key) || !bareKey(event) || event.shiftKey) return;

        if (event.defaultPrevented || event.isComposing || takesTyping(event.target)) return;

        if (shown === null || document.querySelector('[aria-modal="true"]') !== null) return;

        if (ask === undefined || !hears(event)) return;
        const number = Number(event.key);
        const row = optionRows(shown)[number - 1];
        const picked = askNumberedPick(ask, draft, number);

        if (row === undefined || picked === undefined) return;
        event.preventDefault();
        onPicks(picked);
        row.focus();
      };

      document.addEventListener("keydown", onKey);

      return () => document.removeEventListener("keydown", onKey);
    });
  }, [numbered, box, shownPage]);
}

interface AskDoors {
  readonly draft: InboxDraft;
  readonly disabled: boolean;
  readonly text: FormTextDoors;
  readonly onDraft: (draft: InboxDraft) => void;
}

function AskPress({
  label,
  recommended = false,
  tone,
  pressed,
  disabled = false,
  onPress,
}: {
  label: string;
  recommended?: boolean;
  tone: AnswerTone;
  pressed: boolean;
  disabled?: boolean;
  onPress?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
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

const STEP_CODE_TITLE = "code";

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
  onChange?: (() => void) | undefined;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const link = useMentionLink();
  const { say, fences } = stepParts(step);

  const detail =
    fences.length === 0 ? undefined : (
      <Stack gap={GAP.CONTROL}>
        {fences.map((fence, place) => (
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
      onChange={() => onChange?.()}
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

function StepList({
  steps,
  ticked,
  all,
  disabled,
  readOnly,
  onAll,
  onStep,
}: {
  steps: readonly string[];
  ticked: ReadonlySet<number>;
  all: AllSteps;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onAll?: (() => void) | undefined;
  onStep?: ((at: number) => void) | undefined;
}): React.JSX.Element | null {
  if (steps.length === 0) return null;

  return (
    <Stack gap={GAP.CONTROL} {...(readOnly === true ? {} : { [OPTIONS_ATTRIBUTE]: "" })}>
      {steps.length > 1 ? (
        <Stack gap={GAP.CONTROL} data-inbox-select-all="">
          <Inline wrap={false}>
            <Checkbox
              label={
                all === ALL_STEPS.ALL ? SELECTION_WORDS.SELECT_NONE : SELECTION_WORDS.SELECT_ALL
              }
              aside={
                <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                  {stepsDoneWords(ticked, steps.length)}
                </Text>
              }
              checked={all === ALL_STEPS.ALL}
              mixed={all === ALL_STEPS.SOME}
              disabled={disabled}
              readOnly={readOnly}
              onChange={() => onAll?.()}
            />
          </Inline>
          <DocumentRule />
        </Stack>
      ) : null}
      <StepItems
        steps={steps}
        ticked={ticked}
        disabled={disabled}
        readOnly={readOnly}
        onStep={onStep}
      />
    </Stack>
  );
}

function StepItems({
  steps,
  ticked,
  disabled,
  readOnly,
  onStep,
}: {
  steps: readonly string[];
  ticked: ReadonlySet<number>;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onStep?: ((at: number) => void) | undefined;
}): React.JSX.Element {
  return (
    <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.CONTROL} aria-label={STEP_WORDS.LIST}>
      {steps.map((step, at) => (
        <li key={at} data-inbox-step="">
          <StepBox
            step={step}
            at={at}
            checked={ticked.has(at)}
            disabled={disabled}
            readOnly={readOnly}
            onChange={() => onStep?.(at)}
          />
        </li>
      ))}
    </Stack>
  );
}

function AskWords({
  faded = false,
  children,
}: {
  faded?: boolean | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="inbox-ask-words contents" {...{ [REPLY_SCOPE]: "" }}>
      <ReadableControls faded={faded}>{children}</ReadableControls>
    </div>
  );
}

export function AskControls(props: {
  ask: InboxAsk;
  title: string | undefined;
  doors: AskDoors;
  numbered: boolean;
}): React.JSX.Element {
  return (
    <AskWords>
      <OpenControls {...props} />
    </AskWords>
  );
}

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
    case INBOX_ASK.SETUP:
      return null;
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
      const ticked = new Set(shownTicks(ask, draft));

      return (
        <StepList
          steps={stepsOf(ask, title)}
          ticked={ticked}
          all={allStepsTicked(ask, draft)}
          disabled={disabled}
          onAll={() => onDraft(withAllSteps(ask, draft))}
          onStep={(at) => onDraft(withTick(ask, draft, at))}
        />
      );
    }

    case INBOX_ASK.ANSWER:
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

export function HeldControls({
  faded = false,
  ...props
}: {
  ask: InboxAsk;
  title: string | undefined;
  draft: InboxDraft;
  faded?: boolean | undefined;
}): React.JSX.Element {
  return (
    <AskWords faded={faded}>
      <LeftControls {...props} />
    </AskWords>
  );
}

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
    case INBOX_ASK.SETUP:
      return null;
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
        <ChoiceOptions choice={ask} draft={draft} disabled={false} readOnly />
      );
    case INBOX_ASK.DO: {
      const steps = stepsOf(ask, title);
      const ticked = new Set(draft.steps ?? []);

      return (
        <>
          <StepList
            steps={steps}
            ticked={ticked}
            all={allStepsTicked({ steps }, { steps: draft.steps })}
            readOnly
          />
          {draft.press === undefined ? null : (
            <Text>
              {answerWords(
                answeredAsk(ask, {
                  reply: draft.press,
                  steps: ask.steps.length === 0 ? [] : draft.steps,
                }),
              )}
            </Text>
          )}
        </>
      );
    }

    case INBOX_ASK.ANSWER:
      return ask.fields === undefined ? null : (
        <FormFields form={{ fields: ask.fields }} draft={draft} disabled={false} readOnly />
      );
  }
}

export function DraftQuestion({
  pane,
  close,
  children,
}: {
  pane: React.RefObject<HTMLElement | null>;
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

function stepsOf(ask: Extract<InboxAsk, { type: typeof INBOX_ASK.DO }>, title: string | undefined) {
  if (ask.steps.length > 0) return ask.steps;

  return title === undefined ? [] : [title];
}

function AnswerWordsOf({
  thread,
  answers,
}: {
  thread: readonly InboxMessage[];
  answers: InboxAnswers;
}): React.JSX.Element | null {
  const said = threadAnswered(thread, answers);

  if (said.reply === INBOX_REPLY.ANSWERED && said.ticked === 0) return null;

  return <Text>{answerWords(said)}</Text>;
}

export function FoldedAsk({
  ask,
  title,
}: {
  ask: InboxKnownAsk;
  title?: string | undefined;
}): React.JSX.Element {
  return (
    <div
      className="inbox-ask-answered mb-tight-gap flex min-w-0 flex-col gap-block-gap"
      data-inbox-answered=""
    >
      <Disclosure>
        <DisclosureSummary look={DISCLOSURE_SUMMARY.QUIET}>
          {unpickedAskWords(ask)}
        </DisclosureSummary>
        <DisclosureBody>
          <HeldControls ask={ask} title={title} draft={EMPTY_INBOX_DRAFT} />
        </DisclosureBody>
      </Disclosure>
    </div>
  );
}

function AnsweredSteps({
  ask,
  title,
  draft,
}: {
  ask: Extract<InboxAsk, { type: typeof INBOX_ASK.DO }>;
  title: string | undefined;
  draft: InboxDraft;
}): React.JSX.Element {
  const steps = stepsOf(ask, title);
  const ticked = new Set(draft.steps ?? []);

  return (
    <div className="inbox-ask-answered flex min-w-0 flex-col" data-inbox-answered="">
      <Disclosure>
        <DisclosureSummary look={DISCLOSURE_SUMMARY.QUIET}>
          {stepsTallyWords(ticked, steps.length)}
        </DisclosureSummary>
        <DisclosureBody>
          <ReplayPrivate>
            <AskWords>
              <StepItems steps={steps} ticked={ticked} readOnly />
            </AskWords>
          </ReplayPrivate>
        </DisclosureBody>
      </Disclosure>
    </div>
  );
}

function AnswerLead({
  thread,
  answers,
  title,
}: {
  thread: readonly InboxMessage[];
  answers: InboxAnswers;
  title: string | undefined;
}): React.JSX.Element | null {
  const picked = threadAnsweredAsk(thread, answers);
  const answered = picked ?? threadAnsweredInWords(thread, answers);

  if (answered === undefined) return <AnswerWordsOf thread={thread} answers={answers} />;

  if (answered.ask.type === INBOX_ASK.DO) {
    return <AnsweredSteps ask={answered.ask} title={title} draft={answered.draft} />;
  }

  if (picked === undefined) return <FoldedAsk ask={answered.ask} title={title} />;

  return (
    <div
      className="inbox-ask-answered mb-tight-gap flex min-w-0 flex-col gap-block-gap"
      data-inbox-answered=""
    >
      <HeldControls ask={answered.ask} title={title} draft={answered.draft} />
    </div>
  );
}

function answersDo(thread: readonly InboxMessage[], answers: InboxAnswers): boolean {
  const answered = threadAnsweredAsk(thread, answers) ?? threadAnsweredInWords(thread, answers);

  return answered?.ask.type === INBOX_ASK.DO;
}

export function ThreadAnswer({
  thread,
  answers,
  title,
  scope = (answer) => answer,
  children,
}: {
  thread: readonly InboxMessage[];
  answers: InboxAnswers | undefined;
  title?: string | undefined;
  scope?: ((answer: React.ReactNode) => React.ReactNode) | undefined;
  children?: React.ReactNode;
}): React.JSX.Element {
  if (answers === undefined) return <>{children}</>;

  const answer = scope(<AnswerLead thread={thread} answers={answers} title={title} />);

  return answersDo(thread, answers) ? (
    <>
      {children}
      {answer}
    </>
  ) : (
    <>
      {answer}
      {children}
    </>
  );
}

export function WaitingMarker({ on }: { on: InboxPerson }): React.JSX.Element {
  const person = usePerson(on);

  return (
    <span data-inbox-marker="">
      <QuietWords>
        Waiting on <ActorRef actor={person} sentence chip />
      </QuietWords>
    </span>
  );
}
