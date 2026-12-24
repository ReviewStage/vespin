import { type ReactNode, type Ref, useState } from "react";
import { CheckIcon } from "../../icons/lucide-glyphs.js";
import type { ShownError } from "../../reported-failure.js";
import {
  SECRET_FIELD_STATUS,
  SecretField,
  type SecretFieldStatus,
} from "../secret-field/secret-field.js";
import { TEXT_VARIANT, Text } from "../text/text.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import { WaitingLine } from "../waiting-line/waiting-line.js";

export const STEP_STATE = {
  TO_DO: "to_do",
  CURRENT: "current",
  DONE: "done",
} as const;

export type StepState = (typeof STEP_STATE)[keyof typeof STEP_STATE];

const DISC_SLOT = "flex h-lh flex-none items-center justify-center text-label";

const DISC_BASE =
  "inline-grid size-ui-16 place-items-center rounded-full text-caption leading-none tabular-nums [&_svg]:size-ui-12";

const DISC = {
  [STEP_STATE.TO_DO]: "border border-border-strong text-muted-foreground",
  [STEP_STATE.CURRENT]: "border border-accent-ink text-accent-ink",
  [STEP_STATE.DONE]: "bg-complete text-primary-foreground [&_svg]:text-primary-foreground",
} as const satisfies Record<StepState, string>;

const DONE = "Done";

export function Steps({ children }: { children: ReactNode }): React.JSX.Element {
  return <ol className="m-0 flex list-none flex-col gap-field-gap p-0">{children}</ol>;
}

export function Step({
  number,
  title,
  state,
  children,
}: {
  number: number;
  title?: ReactNode;
  state: StepState;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-ui-12" data-state={state}>
      <span className={DISC_SLOT} aria-hidden="true">
        <span className={`${DISC_BASE} ${DISC[state]}`}>
          {state === STEP_STATE.DONE ? <CheckIcon /> : number}
        </span>
      </span>
      <div className="flex min-w-0 flex-col gap-ui-8">
        {title === undefined ? null : (
          <Text variant={TEXT_VARIANT.LABEL}>
            {title}
            {state === STEP_STATE.DONE ? <VisuallyHidden>{` (${DONE})`}</VisuallyHidden> : null}
          </Text>
        )}
        {children}
      </div>
    </li>
  );
}

export function OutsideSteps({
  waiting,
  children,
}: {
  waiting?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-field-gap">
      <Steps>{children}</Steps>
      {waiting === undefined ? null : <WaitingLine>{waiting}</WaitingLine>}
    </div>
  );
}

export interface PasteFirstStep {
  readonly title: ReactNode;
  readonly body: (done: () => void) => ReactNode;
}

export function PasteSteps({
  first,
  fieldRef,
  label,
  description,
  placeholder,
  saved = false,
  busy = false,
  busyWords,
  accepted = false,
  acceptedWords,
  error,
  value,
  onChange,
  onSave,
  onEscape,
  beforeField,
  firstDone: firstDoneHeld,
  preservePastedLines = false,
}: {
  first: PasteFirstStep;
  fieldRef?: Ref<HTMLInputElement> | undefined;
  label: string;
  description?: string | undefined;
  placeholder: string;
  saved?: boolean | undefined;
  busy?: boolean | undefined;
  busyWords?: string | undefined;
  accepted?: boolean | undefined;
  acceptedWords?: string | undefined;
  error?: ShownError | undefined;
  value: string;
  onChange: (value: string) => void;
  onSave: (value: string) => void;
  onEscape?: (() => void) | undefined;
  beforeField?: ReactNode;
  firstDone?: boolean | undefined;
  preservePastedLines?: boolean | undefined;
}): React.JSX.Element {
  const [firstDoneOnce, setFirstDone] = useState(false);
  const firstDone = firstDoneHeld ?? firstDoneOnce;

  const status: SecretFieldStatus | undefined = accepted
    ? SECRET_FIELD_STATUS.ACCEPTED
    : busy
      ? SECRET_FIELD_STATUS.CHECKING
      : undefined;

  const fieldStep = accepted ? STEP_STATE.DONE : firstDone ? STEP_STATE.CURRENT : STEP_STATE.TO_DO;

  return (
    <form
      className="m-0 flex min-w-0 flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();

        if (busy || accepted) return;
        onSave(value);
      }}
    >
      <Steps>
        <Step
          number={1}
          title={first.title}
          state={firstDone ? STEP_STATE.DONE : STEP_STATE.CURRENT}
        >
          {first.body(() => setFirstDone(true))}
        </Step>
        <Step number={2} state={fieldStep}>
          {beforeField}
          <SecretField
            ref={fieldRef}
            label={label}
            description={description}
            status={status}
            statusLabel={accepted ? acceptedWords : busyWords}
            error={error}
            saved={saved}
            placeholder={placeholder}
            value={value}
            onChange={onChange}
            onEnter={() => {
              if (!busy && !accepted) onSave(value);
            }}
            onPasted={onSave}
            preservePastedLines={preservePastedLines}
            onEscape={onEscape}
          />
        </Step>
      </Steps>
    </form>
  );
}
