import { Questionnaire as QuestionnairePrimitive } from "@shadcn/react/questionnaire";
import type * as React from "react";
import { cn } from "../cn.js";
import {
  CHOICE_BOX_CORNER,
  CHOICE_BOX_FRAME,
  CHOICE_BOX_MARK,
  CHOICE_BOX_MARK_INK,
} from "../components/choice-list/choice-box.js";
import { REPLAY_IGNORED_INPUT } from "../session-replay-marks.js";

const NESTED_PRESS = "[role='button'], [role='link']";

const FOCUS_RING =
  "[:root[data-keyboard=true]_&]:focus-within:outline-(length:--ui-focus-ring-width) [:root[data-keyboard=true]_&]:focus-within:outline-solid [:root[data-keyboard=true]_&]:focus-within:outline-(--ui-color-focus-ring) outline-offset-(--ui-focus-ring-inset)";

function Questionnaire({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Root>) {
  return (
    <QuestionnairePrimitive.Root
      data-slot="questionnaire"
      className={cn("flex w-full min-w-0 flex-col", className)}
      {...props}
    />
  );
}

function QuestionnaireItem({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Item>) {
  return (
    <QuestionnairePrimitive.Item
      data-slot="questionnaire-item"
      className={cn("m-0 flex min-w-0 flex-col border-0 p-0", className)}
      {...props}
    />
  );
}

function QuestionnaireChoices({
  className,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Choices>) {
  return (
    <QuestionnairePrimitive.Choices
      data-slot="questionnaire-choices"
      className={cn("flex min-w-0 flex-col gap-1", className)}
      {...props}
    />
  );
}

function QuestionnaireChoice({
  badge,
  checked,
  children,
  className,
  description,
  onClear,
  onClick,
  ...props
}: React.ComponentProps<typeof QuestionnairePrimitive.Choice> & {
  badge?: string | undefined;
  checked: boolean;
  description?: React.ReactNode;
  onClear?: (() => void) | undefined;
}) {
  return (
    <QuestionnairePrimitive.Choice
      data-slot="questionnaire-choice"
      className={cn(
        "group/questionnaire-choice flex min-w-0 items-center gap-3 rounded-control bg-muted px-list-inset py-row-inset font-ui text-body text-foreground cursor-press transition-[background-color] duration-(--ui-duration-hover) ease-motion-exit hover:not-data-disabled:bg-fill-strong data-checked:bg-fill-strong data-disabled:cursor-default data-disabled:opacity-disabled",
        FOCUS_RING,
        className,
      )}
      checked={checked}
      onClick={(event) => {
        onClick?.(event);

        if (event.target instanceof Element && event.target.closest(NESTED_PRESS) !== null) {
          event.preventDefault();
        }
      }}
      {...props}
    >
      <span
        data-slot="questionnaire-choice-indicator"
        className={cn(
          "relative mt-[calc((var(--ui-type-body-leading)-var(--ui-space-16))/2)] box-border inline-grid flex-none place-items-center self-start border-solid border-muted-foreground transition-[background-color,border-color] duration-(--ui-duration-hover) ease-motion-exit group-data-checked/questionnaire-choice:border-accent-fill group-data-checked/questionnaire-choice:bg-accent-fill group-data-[type=radio]/questionnaire-choice:rounded-ui-full",
          CHOICE_BOX_FRAME,
          CHOICE_BOX_CORNER,
        )}
      >
        <QuestionnairePrimitive.ChoiceInput
          data-slot="questionnaire-choice-input"
          className={cn(
            "absolute inset-0 z-1 m-0 size-full cursor-[inherit] opacity-0",
            REPLAY_IGNORED_INPUT,
          )}
          onClick={() => {
            if (checked) onClear?.();
          }}
        />
        <span className="hidden size-1.5 rounded-ui-full bg-on-accent group-data-checked/questionnaire-choice:group-data-[type=radio]/questionnaire-choice:block" />
        <span
          className={cn(
            "hidden group-data-checked/questionnaire-choice:group-data-[type=checkbox]/questionnaire-choice:flex",
            CHOICE_BOX_MARK,
            CHOICE_BOX_MARK_INK,
          )}
        />
      </span>
      <QuestionnairePrimitive.ChoiceLabel
        data-slot="questionnaire-choice-label"
        className="flex min-w-0 flex-auto flex-col gap-0.5"
      >
        <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
          <span
            className={cn(
              "min-w-0 font-label wrap-anywhere",
              badge === undefined ? "flex-[1_1_0]" : "flex-[1_1_10em]",
            )}
          >
            {children}
          </span>
          <span className="inline-flex flex-none items-center gap-2 text-caption leading-body text-muted-foreground not-has-[>:not([hidden])]:hidden">
            {badge === undefined ? null : <span className="whitespace-nowrap">{badge}</span>}
            <QuestionnairePrimitive.ChoiceShortcut
              data-slot="questionnaire-choice-shortcut"
              className="min-w-[1ch] text-center tabular-nums pointer-coarse:hidden"
            />
          </span>
        </span>
        {description === undefined ? null : (
          <span
            data-slot="questionnaire-choice-description"
            className="text-caption text-muted-foreground"
          >
            {description}
          </span>
        )}
      </QuestionnairePrimitive.ChoiceLabel>
    </QuestionnairePrimitive.Choice>
  );
}

export { Questionnaire, QuestionnaireChoice, QuestionnaireChoices, QuestionnaireItem };
