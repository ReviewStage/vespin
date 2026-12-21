import {
  PROGRESS_STATE,
  PROGRESS_STATE_WORDS,
  type ProgressState,
  type ProgressStep,
} from "@repo/features/agent-progress-model";
import { countWords, type Noun } from "@repo/features/words";
import {
  type ComponentPropsWithRef,
  type ReactNode,
  type RefObject,
  useId,
  useRef,
  useState,
} from "react";
import { RetryIcon } from "../../icons/lucide-glyphs.js";
import { ReplayPrivate, ReplayUnmask } from "../../session-replay-marks.js";
import { BUTTON_SIZE } from "../button/button.js";
import {
  CARD_PRESS_CARD,
  CARD_PRESS_REACH,
  CARD_PRESS_REACH_ATTRIBUTE,
  CardPress,
} from "../card-press/card-press.js";
import { type ListRowDrop, rowDropProps } from "../list-row/list-row.js";
import type { ListRowHint } from "../list-row/list-row-hint.js";
import { OneLine } from "../one-line/one-line.js";
import { type ListRowMenu, useRowMenu } from "../row-menu/row-menu.js";
import { ShowMoreRow } from "../show-more-row/show-more-row.js";
import { Time } from "../time/time.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

const RETRY_NOUN: Noun = { one: "retry", many: "retries" };

const STEPS_SHOWN = 3;

const STEP_MARKS = {
  [PROGRESS_STATE.DONE]: <path className="stroke-soft-foreground" d="M3 7.4l2.8 2.8 5.4-5.6" />,
  [PROGRESS_STATE.FAILED]: (
    <>
      <circle className="fill-destructive" cx="7" cy="7" r="6" />
      <path className="stroke-surface" d="M5 5l4 4M9 5l-4 4" />
    </>
  ),
  [PROGRESS_STATE.WORKING]: (
    <>
      <circle className="stroke-border-strong" cx="7" cy="7" r="5.25" />
      <path className="stroke-working" d="M7 1.75a5.25 5.25 0 0 1 5.25 5.25" />
    </>
  ),
  [PROGRESS_STATE.STOPPED]: <circle className="stroke-soft-foreground" cx="7" cy="7" r="5.25" />,
} as const satisfies Record<ProgressState, ReactNode>;

function StepMark({ state }: { state: ProgressState }): React.JSX.Element {
  return (
    <span className="flex h-lh w-ui-16 flex-none items-center justify-center">
      <svg
        className="size-check-glyph fill-none [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.6]"
        viewBox="0 0 14 14"
        aria-hidden="true"
      >
        {STEP_MARKS[state]}
      </svg>
      <VisuallyHidden>{PROGRESS_STATE_WORDS[state]}</VisuallyHidden>
    </span>
  );
}

function StepRow({ step, last }: { step: ProgressStep; last: boolean }): React.JSX.Element {
  const { state, title, at, retries } = step;

  return (
    <li className="flex items-start gap-ui-8" data-progress-state={state}>
      <StepMark state={state} />
      <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
      {retries === 0 ? null : (
        <span className="flex h-lh flex-none items-center gap-icon-gap-compact text-muted-foreground tabular-nums [&>svg]:size-ui-12">
          <RetryIcon />
          <span aria-hidden="true">{retries}</span>
          <VisuallyHidden>{countWords(retries, RETRY_NOUN)}</VisuallyHidden>
        </span>
      )}
      {last ? (
        <span className="flex-none text-muted-foreground tabular-nums">
          <ReplayUnmask>
            <Time at={at} hint={false} />
          </ReplayUnmask>
        </span>
      ) : null}
    </li>
  );
}

function Steps({
  label,
  steps,
}: {
  label: string;
  steps: readonly ProgressStep[];
}): React.JSX.Element {
  const [all, setAll] = useState(false);
  const shown = all ? steps : steps.slice(-STEPS_SHOWN);

  return (
    <div className="flex flex-col gap-ui-6 ps-ui-32 pe-ui-8 pb-ui-8 text-caption text-muted-foreground">
      <ReplayUnmask>
        <ShowMoreRow
          more={steps.length - STEPS_SHOWN}
          shown={all}
          onToggle={() => setAll((was) => !was)}
        />
      </ReplayUnmask>
      <ol className="m-0 flex list-none flex-col gap-ui-6 p-0" aria-label={label}>
        {shown.map((step, index) => (
          <StepRow key={index} step={step} last={index === shown.length - 1} />
        ))}
      </ol>
    </div>
  );
}

function TitlePress({
  unread,
  fills,
  onPress,
  children,
  ...rest
}: Omit<ComponentPropsWithRef<"button">, "className" | "type" | "onClick"> & {
  unread: boolean;
  fills: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <button
      {...rest}
      type="button"
      className={`z-1 m-0 flex min-w-0 max-w-full cursor-press border-0 bg-transparent p-0 text-start text-foreground decoration-1 underline-offset-[0.24em] hover:underline ${fills ? "after:absolute after:inset-0" : "relative"} ${unread ? "font-emphasis" : "font-ui-medium"}`}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

export function ProgressCards({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col p-0" aria-label={label}>
      {children}
    </ul>
  );
}

export function ProgressCard({
  name,
  state,
  steps,
  at,
  facts,
  open,
  onOpenChange,
  onOpen,
  editor,
  note,
  menu,
  more = true,
  unread = false,
  hint,
  pressRef,
  drop,
  children,
}: {
  name: string;
  state: ProgressState;
  steps: readonly ProgressStep[];
  at: number;
  facts?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpen: () => void;
  editor?: ReactNode;
  note?: ReactNode;
  menu?: ListRowMenu | undefined;
  more?: boolean | undefined;
  unread?: boolean | undefined;
  hint?: { readonly Hint: ListRowHint; readonly label: string } | undefined;
  pressRef?: RefObject<HTMLButtonElement | null> | undefined;
  drop?: ListRowDrop | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const item = useRef<HTMLLIElement | null>(null);
  const own = useRef<HTMLButtonElement | null>(null);
  const press = pressRef ?? own;
  const nameId = useId();
  const rowMenu = useRowMenu(menu, { opener: press, more });
  const opens = steps.length > 0;
  const stepsLabel = `${name} steps`;

  const title = (
    <TitlePress ref={press} id={nameId} unread={unread} fills={!opens} onPress={onOpen}>
      <OneLine words={name}>
        <ReplayPrivate>{name}</ReplayPrivate>
      </OneLine>
    </TitlePress>
  );

  return (
    <li ref={item} className="ui-progress-card" {...rowMenu.props} {...rowDropProps(drop)}>
      <div
        className="relative flex min-h-tasks-list-row min-w-0 items-center gap-ui-8 px-ui-8 text-label"
        {...{ [CARD_PRESS_REACH_ATTRIBUTE]: "" }}
      >
        {opens ? (
          <div className="absolute inset-0 grid">
            <CardPress
              label={stepsLabel}
              expanded={open}
              reach={CARD_PRESS_REACH.CARD}
              reachCard={CARD_PRESS_CARD.MARKED}
              onPress={() => onOpenChange(!open)}
            >
              {null}
            </CardPress>
          </div>
        ) : null}
        <StepMark state={state} />
        <div className="flex min-w-0 flex-1">
          {editor === undefined ? (
            hint === undefined ? (
              title
            ) : (
              <hint.Hint label={hint.label} row={item}>
                {title}
              </hint.Hint>
            )
          ) : (
            <span className="relative z-1 min-w-0 flex-1">{editor}</span>
          )}
        </div>
        <span className="relative z-1 flex flex-none items-center gap-ui-8 text-caption empty:hidden">
          {facts}
        </span>
        <span className="relative flex flex-none items-center">
          <span className="ui-progress-card-more absolute -right-ui-4 z-1">
            {rowMenu.more({ size: BUTTON_SIZE.COMPACT, describedBy: nameId })}
          </span>
          <span className="ui-progress-card-time text-caption text-muted-foreground tabular-nums">
            <ReplayUnmask>
              <Time at={at} hint={false} />
            </ReplayUnmask>
          </span>
        </span>
      </div>
      {note === undefined ? null : (
        <div className="ps-ui-32 pb-ui-8 text-caption text-danger">{note}</div>
      )}
      {open && opens ? <Steps label={stepsLabel} steps={steps} /> : null}
      {rowMenu.popup}
      {children}
    </li>
  );
}
