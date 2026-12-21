import {
  PROGRESS_STATE,
  PROGRESS_STATE_WORDS,
  type ProgressRetry,
  type ProgressState,
  type ProgressStep,
  progressStanding,
} from "@repo/features/agent-progress-model";
import { countWords, type Noun } from "@repo/features/words";
import { type ComponentPropsWithRef, type ReactNode, type RefObject, useId, useRef } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { RetryIcon } from "../../icons/lucide-glyphs.js";
import { ReplayPrivate, ReplayUnmask } from "../../session-replay-marks.js";
import { BUTTON_SIZE } from "../button/button.js";
import { CARD_ELEMENT, CARD_LOOK, CARD_PADDING, CARD_SHADOW, Card } from "../card/card.js";
import { CardPress } from "../card-press/card-press.js";
import { type ListRowDrop, rowDropProps } from "../list-row/list-row.js";
import type { ListRowHint } from "../list-row/list-row-hint.js";
import { OneLine } from "../one-line/one-line.js";
import { type ListRowMenu, useRowMenu } from "../row-menu/row-menu.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

const RETRY_NOUN: Noun = { one: "retry", many: "retries" };

const SEGMENTS_APART = 12;

const SEGMENT_INK = {
  [PROGRESS_STATE.DONE]: "bg-complete",
  [PROGRESS_STATE.WORKING]: "bg-working",
  [PROGRESS_STATE.FAILED]: "bg-destructive",
  [PROGRESS_STATE.STOPPED]: "bg-fill-selected",
} as const satisfies Record<ProgressState, string>;

const LINE_INK = {
  [PROGRESS_STATE.DONE]: "bg-progress-line",
  [PROGRESS_STATE.WORKING]: "bg-border-strong",
  [PROGRESS_STATE.FAILED]: "bg-border-strong",
  [PROGRESS_STATE.STOPPED]: "bg-border-strong",
} as const satisfies Record<ProgressState, string>;

const RETRY_GROUND = {
  [PROGRESS_STATE.DONE]: "bg-progress-done",
  [PROGRESS_STATE.WORKING]: "bg-progress-working",
  [PROGRESS_STATE.FAILED]: "bg-progress-failed",
  [PROGRESS_STATE.STOPPED]: "bg-muted",
} as const satisfies Record<ProgressState, string>;

const RETRY_INK = {
  [PROGRESS_STATE.DONE]: "text-complete",
  [PROGRESS_STATE.WORKING]: "text-working",
  [PROGRESS_STATE.FAILED]: "text-danger",
  [PROGRESS_STATE.STOPPED]: "text-muted-foreground",
} as const satisfies Record<ProgressState, string>;

const STEP_MARKS = {
  [PROGRESS_STATE.DONE]: (
    <>
      <circle className="fill-complete" cx="7" cy="7" r="6" />
      <path className="stroke-surface" d="M4.4 7.2l1.8 1.8 3.5-3.6" />
    </>
  ),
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
    <span className="flex h-lh flex-none items-center">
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

function StepTime({ at }: { at: number | undefined }): React.JSX.Element | null {
  return at === undefined ? null : (
    <span className="flex-none text-muted-foreground tabular-nums">
      <ReplayUnmask>
        <Time at={at} hint={false} />
      </ReplayUnmask>
    </span>
  );
}

function RetryBranch({ retry }: { retry: ProgressRetry }): React.JSX.Element {
  const { state, title, at, count } = retry;

  return (
    <div className="relative ms-progress-branch-inset pt-ui-6" data-progress-retry={count}>
      <span
        className="absolute top-0 -start-progress-branch h-progress-elbow w-progress-branch rounded-es-ui-8 border-s border-b border-border-strong"
        aria-hidden="true"
      />
      <div
        className={`flex items-start gap-ui-8 rounded-control px-ui-8 py-ui-6 ${RETRY_GROUND[state]}`}
      >
        <StepMark state={state} />
        {count === 0 ? null : (
          <span
            className={`flex flex-none items-center gap-icon-gap-compact tabular-nums [&>svg]:size-ui-12 ${RETRY_INK[state]}`}
          >
            <RetryIcon />
            <span aria-hidden="true">{count}</span>
            <VisuallyHidden>{countWords(count, RETRY_NOUN)}</VisuallyHidden>
          </span>
        )}
        <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
        <StepTime at={at} />
      </div>
    </div>
  );
}

function StepRow({ step, last }: { step: ProgressStep; last: boolean }): React.JSX.Element {
  const { state, title, detail, at, retry } = step;

  return (
    <li className={`relative ${last ? "" : "pb-ui-12"}`} data-progress-state={state}>
      {last ? null : (
        <span
          className={`absolute top-lh bottom-0 start-progress-line w-px ${LINE_INK[state]}`}
          aria-hidden="true"
        />
      )}
      <div className="relative flex items-start gap-ui-12">
        {last && retry !== undefined ? (
          <span
            className={`absolute top-lh bottom-0 start-progress-line w-px ${LINE_INK[state]}`}
            aria-hidden="true"
          />
        ) : null}
        <StepMark state={state} />
        <span className="min-w-0 flex-1 wrap-anywhere">
          {title}
          {detail === undefined ? null : (
            <span className="block text-muted-foreground tabular-nums">{detail}</span>
          )}
        </span>
        <StepTime at={at} />
      </div>
      {retry === undefined ? null : <RetryBranch retry={retry} />}
    </li>
  );
}

function Segments({ steps }: { steps: readonly ProgressStep[] }): React.JSX.Element {
  return (
    <span
      className={`flex w-progress-segments flex-none justify-end overflow-hidden ${steps.length > SEGMENTS_APART ? "gap-px" : "gap-ui-2"}`}
      aria-hidden="true"
    >
      {steps.map((step, index) => (
        <span
          key={index}
          className={`h-ui-4 max-w-ui-12 min-w-px flex-1 rounded-full ${SEGMENT_INK[progressStanding(step)]}`}
          data-progress-segment={progressStanding(step)}
        />
      ))}
    </span>
  );
}

function Lead({ working, children }: { working: boolean; children: ReactNode }): React.JSX.Element {
  return (
    <span className="relative flex size-ui-24 flex-none items-center justify-center rounded-ui-6 bg-fill-strong text-muted-foreground [&>svg:first-child]:size-check-glyph">
      {children}
      {working ? (
        <>
          <svg
            className="absolute -inset-ui-4 size-ui-32 fill-none stroke-working [stroke-linecap:round] [stroke-width:1.75]"
            viewBox="0 0 32 32"
            aria-hidden="true"
          >
            <path d="M30 16a14 14 0 0 1-14 14" />
          </svg>
          <VisuallyHidden>{PROGRESS_STATE_WORDS[PROGRESS_STATE.WORKING]}</VisuallyHidden>
        </>
      ) : null}
    </span>
  );
}

export interface ProgressRun {
  readonly startedAt: number;
  readonly endedAt?: number | undefined;
}

function TitlePress({
  unread,
  onPress,
  children,
  ...rest
}: Omit<ComponentPropsWithRef<"button">, "className" | "type" | "onClick"> & {
  unread: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <button
      {...rest}
      type="button"
      className={`relative z-1 m-0 flex min-w-0 max-w-full cursor-press border-0 bg-transparent p-0 text-start text-foreground decoration-1 underline-offset-[0.24em] hover:underline ${unread ? "font-emphasis" : "font-ui-medium"}`}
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
    <ul className="m-0 flex list-none flex-col gap-ui-8 p-0" aria-label={label}>
      {children}
    </ul>
  );
}

export function ProgressCard({
  name,
  mark,
  working,
  steps,
  done,
  run,
  facts,
  models,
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
  mark: ReactNode;
  working: boolean;
  steps: readonly ProgressStep[];
  done: number;
  run: ProgressRun | undefined;
  facts?: ReactNode;
  models?: ReactNode;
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
  const item = useRef<HTMLElement | null>(null);
  const own = useRef<HTMLButtonElement | null>(null);
  const press = pressRef ?? own;
  const nameId = useId();
  const rowMenu = useRowMenu(menu, { opener: press, more });

  const title = (
    <TitlePress ref={press} id={nameId} unread={unread} onPress={onOpen}>
      <OneLine words={name}>
        <ReplayPrivate>{name}</ReplayPrivate>
      </OneLine>
    </TitlePress>
  );

  return (
    <Card
      as={CARD_ELEMENT.LI}
      ref={item}
      look={CARD_LOOK.OUTLINE}
      padding={CARD_PADDING.FLUSH}
      shadow={CARD_SHADOW.NONE}
      className="ui-progress-card"
      {...rowMenu.props}
      {...rowDropProps(drop)}
    >
      <div className="ui-progress-card-head relative flex flex-col gap-ui-6 p-ui-12">
        <div className="absolute inset-0 grid">
          <CardPress label={`${name} steps`} expanded={open} onPress={() => onOpenChange(!open)}>
            {null}
          </CardPress>
        </div>
        <div className="flex min-w-0 items-center gap-ui-8">
          <Lead working={working}>{mark}</Lead>
          <div className="flex min-w-0 flex-1 text-label">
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
          <span className="relative flex flex-none items-center">
            <span className="ui-progress-card-more absolute -right-ui-4 z-1">
              {rowMenu.more({ size: BUTTON_SIZE.COMPACT, describedBy: nameId })}
            </span>
            <span className="ui-progress-card-count text-caption text-muted-foreground tabular-nums">
              <ReplayUnmask>{`${done} of ${steps.length}`}</ReplayUnmask>
            </span>
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-ui-12 ps-ui-32 text-caption text-muted-foreground">
          {run === undefined ? null : (
            <span
              className={`flex flex-none items-center gap-icon-gap-regular tabular-nums [&>svg]:size-check-glyph ${working ? "[&>svg]:text-working" : ""}`}
            >
              <GLYPH.TIME />
              <ReplayUnmask>
                <Time at={run.startedAt} look={TIME_LOOK.DURATION} now={run.endedAt} hint={false} />
              </ReplayUnmask>
            </span>
          )}
          <span className="relative z-1 flex flex-none items-center gap-ui-8 empty:hidden">
            {facts}
          </span>
          <span className="ms-auto flex flex-none items-center gap-ui-8">
            <span className="ui-progress-card-segments">
              <Segments steps={steps} />
            </span>
            {models === undefined ? null : (
              <span className="flex flex-none items-center [&_svg]:size-check-glyph">{models}</span>
            )}
          </span>
        </div>
        {note === undefined ? null : (
          <div className="ps-ui-32 text-caption text-danger">{note}</div>
        )}
      </div>
      {open ? (
        <ol
          className="m-0 list-none border-t border-border ps-progress-steps pe-ui-12 py-ui-12 text-caption text-foreground"
          aria-label={`${name} steps`}
        >
          {steps.map((step, index) => (
            <StepRow key={index} step={step} last={index === steps.length - 1} />
          ))}
        </ol>
      ) : null}
      {rowMenu.popup}
      {children}
    </Card>
  );
}
