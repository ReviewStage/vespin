import {
  INBOX_MISSING,
  type InboxMissing,
  STEP_WORDS,
  stepsDoneWords,
  stepsTallyWords,
  unpickedAskWords,
} from "@repo/features/inbox-ask-words";
import {
  ALL_STEPS,
  type AllSteps,
  allStepsTicked,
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
import { decideButtons, type InboxKnownAsk, RECOMMENDED } from "@repo/features/inbox-list-model";
import { threadAnsweredAsk, threadAnsweredInWords } from "@repo/features/inbox-settled-asks";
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
  knownOptionMedia,
  NONE_OF_THESE,
  optionsCarryMedia,
  recommendedLabels,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { namedPlainLinks } from "@repo/features/place-chip-model";
import { plainWords } from "@repo/features/plain-words";
import { SELECTION_WORDS } from "@repo/features/words";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_LOOK,
  Checkbox,
  ChoiceList,
  COMPOSER_LOOK,
  ComposerFrame,
  cn,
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
  Questionnaire,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireItem,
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
  whileKeptShown,
} from "@repo/ui";
import { isComposingKey } from "@repo/ui/composing-key";
import { REPLAY_PRIVATE, ReplayPrivate } from "@repo/ui/session-replay-marks";
import { isTypingKey } from "@repo/ui/typing-target";
import { isWireBoolean } from "@repo/wire";
import { createContext, useCallback, useEffect, useRef } from "react";
import { ActorRef } from "../actor-ref.js";
import { MarkdownMessage } from "../markdown-message.js";
import { usePerson } from "../member-directory.js";
import { type FormTextDoors, type FormTextProps, InboxFormText } from "./inbox-form-text.js";
import { OptionCardMedia } from "./inbox-option-media.js";
import { REPLY_SCOPE } from "./reply-to-selection.js";
import { SentWords } from "./skill-chip.js";
import { useMentionLink } from "./task-mentions.js";
import { usePlainLinkNames } from "./use-link-standing.js";
import { useOpenLink } from "./use-open-link.js";

const INBOX_ASK_PRESSES = "inbox-ask-presses flex flex-wrap gap-control-gap";

const CHOICE_LEGEND = "Options";

const NONE_VALUE = "\u0000none";

function useAskWords(): (written: string) => React.ReactNode {
  const openLink = useOpenLink();
  const link = useMentionLink();

  return useCallback(
    (written: string) => (
      <ReplayPrivate>
        <MarkdownMessage words={written} inline link={link} openLink={openLink} />
      </ReplayPrivate>
    ),
    [link, openLink],
  );
}

const OPTIONS_ATTRIBUTE = "data-inbox-options";

const OPTIONS_NAME = "options";

const OPTION_INPUT = '[data-slot="questionnaire-choice-input"]';

const OPTION_CARD =
  "relative flex flex-col gap-2 rounded-control p-3 inset-ring inset-ring-border data-picked:inset-ring-border-selected [&_:is(a[href],button,[role='button'],[role='link'])]:relative [&_:is(a[href],button,[role='button'],[role='link'])]:z-1";

const OPTION_CARD_CHOICE =
  "bg-transparent p-0 after:absolute after:inset-0 after:rounded-control after:content-[''] hover:not-data-disabled:bg-transparent data-checked:bg-transparent";

const READ_ONLY_CHOICE = "data-disabled:opacity-100";

function optionInputs(pane: HTMLElement): HTMLInputElement[] {
  return [...pane.querySelectorAll<HTMLInputElement>(`[${OPTIONS_ATTRIBUTE}] ${OPTION_INPUT}`)];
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
  const multiple = choice.multiple === true;
  const recommended = recommendedLabels(choice);
  const still = disabled || readOnly;

  const items = [
    {
      name: OPTIONS_NAME,
      choices: [
        ...choice.options.map(({ label }) => ({ value: label, disabled: still })),
        ...(cards ? [{ value: NONE_VALUE, disabled: still }] : []),
      ],
    },
  ];

  const press = (label: string) => {
    const others = multiple ? draft.choices.filter((each) => each !== label) : [];

    onDraft?.(withPicks(draft, draft.choices.includes(label) ? others : [...others, label]));
  };

  const pressed = (picked: boolean, onPress: () => void) => ({
    checked: picked,
    disabled: still,
    onChange: onPress,
    onClear: multiple ? undefined : onPress,
    className: cn(cards && OPTION_CARD_CHOICE, readOnly && READ_ONLY_CHOICE),
  });

  return (
    <Questionnaire
      items={items}
      onSubmit={(event) => event.preventDefault()}
      {...(numbered && !readOnly && !cards ? { shortcuts: "numbers" } : {})}
      {...(readOnly ? {} : { [OPTIONS_ATTRIBUTE]: "" })}
    >
      <QuestionnaireItem
        name={OPTIONS_NAME}
        multiple={multiple}
        role={multiple ? undefined : "radiogroup"}
        aria-label={CHOICE_LEGEND}
      >
        <QuestionnaireChoices className={cn(cards && "gap-2")}>
          {choice.options.map((option) => {
            const picked = draft.choices.includes(option.label);

            const row = (
              <QuestionnaireChoice
                key={option.label}
                value={option.label}
                badge={recommended.includes(option.label) ? RECOMMENDED : undefined}
                description={option.detail === undefined ? undefined : words(option.detail)}
                {...pressed(picked, () => press(option.label))}
              >
                {words(option.label)}
              </QuestionnaireChoice>
            );

            return cards ? (
              <div key={option.label} className={OPTION_CARD} data-picked={picked ? "" : undefined}>
                {row}
                {knownOptionMedia(option).length === 0 ? null : <OptionCardMedia option={option} />}
              </div>
            ) : (
              row
            );
          })}
          {cards ? (
            <div className={OPTION_CARD} data-picked={picksNone(draft) ? "" : undefined}>
              <QuestionnaireChoice
                value={NONE_VALUE}
                {...pressed(picksNone(draft), () => onDraft?.(withNoneOfThese(draft)))}
              >
                {NONE_OF_THESE}
              </QuestionnaireChoice>
            </div>
          ) : null}
        </QuestionnaireChoices>
      </QuestionnaireItem>
    </Questionnaire>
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
  form: InboxForm;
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

const COMPOSER_FORM = ".inbox-answer > form";

const WRITES_LINES = 'textarea, [contenteditable]:not([contenteditable="false"])';

function writesLines(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  return target.isContentEditable || target.matches(WRITES_LINES);
}

function bareKey(event: { metaKey: boolean; ctrlKey: boolean; altKey: boolean }): boolean {
  return !event.metaKey && !event.ctrlKey && !event.altKey;
}

export function sendFromPane(pane: HTMLElement | null): void {
  pane?.querySelector<HTMLFormElement>(COMPOSER_FORM)?.requestSubmit();
}

const FIELD_CONTROL = 'input, [contenteditable="true"], button:not([tabindex="-1"]):not(:disabled)';

export function focusMissing(box: HTMLElement | null, missing: InboxMissing): void {
  if (box === null) return;

  switch (missing.kind) {
    case INBOX_MISSING.OPTION:
      box
        .querySelector<HTMLElement>(
          `[${OPTIONS_ATTRIBUTE}] :is(${OPTION_INPUT}, [role="checkbox"], button)`,
        )
        ?.focus();

      return;

    case INBOX_MISSING.FIELD: {
      const field = [...box.querySelectorAll<HTMLElement>("[data-inbox-field-label]")].find(
        (each) => each.dataset.inboxFieldLabel === missing.label,
      );

      field?.querySelector<HTMLElement>(FIELD_CONTROL)?.focus();

      return;
    }

    case INBOX_MISSING.WORDS:
      box.querySelector<HTMLElement>(`${COMPOSER_FORM} [contenteditable="true"]`)?.focus();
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
  numbered,
  hears,
}: {
  box: React.RefObject<HTMLElement | null>;
  numbered: boolean;
  hears: () => boolean;
}): void {
  const latest = useRef(hears);
  latest.current = hears;
  const shownPage = useKeptShown();
  useEffect(() => {
    if (!numbered) return undefined;

    return whileKeptShown(shownPage, () => {
      const onKey = (event: KeyboardEvent) => {
        const shown = box.current;

        if (!OPTION_NUMBER.test(event.key) || !bareKey(event) || event.shiftKey) return;

        if (event.defaultPrevented || event.repeat || event.isComposing) return;

        if (isTypingKey(event) || writesLines(event.target)) return;

        if (shown === null || document.querySelector('[aria-modal="true"]') !== null) return;

        if (!latest.current()) return;
        const option = optionInputs(shown)[Number(event.key) - 1];

        if (option === undefined || option.disabled) return;
        event.preventDefault();
        option.focus();
        option.click();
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
  pressed,
  disabled = false,
  onPress,
}: {
  label: string;
  recommended?: boolean;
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
      onClick={onPress}
    >
      {label}
    </Button>
  );
}

function StepBox({
  step,
  checked,
  disabled,
  readOnly,
  onChange,
}: {
  step: string;
  checked: boolean;
  disabled?: boolean | undefined;
  readOnly?: boolean | undefined;
  onChange: () => void;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const link = useMentionLink();
  const names = usePlainLinkNames();

  return (
    <Checkbox
      label={namedPlainLinks(plainWords(step), names)}
      beside={
        <ReplayPrivate>
          <MarkdownMessage words={step} link={link} openLink={openLink} />
        </ReplayPrivate>
      }
      checked={checked}
      disabled={disabled}
      readOnly={readOnly}
      onChange={onChange}
    />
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
    <div className={`inbox-ask-words contents ${REPLAY_PRIVATE}`} {...{ [REPLY_SCOPE]: "" }}>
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
          {ask.options.map((option) => {
            const picked = draft.choices.includes(option.label);

            return (
              <AskPress
                key={option.label}
                label={option.label}
                recommended={recommendedLabels(ask).includes(option.label)}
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
          {ask.options.map((option) => (
            <AskPress
              key={option.label}
              label={option.label}
              recommended={recommendedLabels(ask).includes(option.label)}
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
    <div className="inbox-ask-answered mb-tight-gap flex min-w-0 flex-col" data-inbox-answered="">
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

export function ThreadAnswer({
  thread,
  answers,
  title,
}: {
  thread: readonly InboxMessage[];
  answers: InboxAnswers | undefined;
  title?: string | undefined;
}): React.JSX.Element | null {
  if (answers === undefined) return null;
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
