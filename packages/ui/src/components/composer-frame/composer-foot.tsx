import type { ShortcutChord } from "@repo/settings/shortcuts";
import { type MouseEvent, memo, type ReactNode, type Ref, useId } from "react";
import { PencilIcon } from "../../icons/lucide-glyphs.js";
import { inputProblem, type ReportedFailure, type Unreported } from "../../reported-failure.js";
import {
  BUTTON_CORNERS,
  BUTTON_TYPE,
  BUTTON_VARIANT,
  type BusyProps,
  Button,
  type ButtonVariant,
  IconButton,
  SUBMIT_STATE,
} from "../button/button.js";
import { TalkButton } from "../call/call-controls.js";
import { ErrorLine } from "../error-line/error-line.js";
import { ErrorState, type ErrorStateRemedy } from "../error-state/error-state.js";
import { HoldPress } from "../hold-press/hold-press.js";
import { LengthCounter } from "../length-counter/length-counter.js";
import { Tooltip } from "../tooltip/hint.js";

export const COMPOSER_SEND_TONE = {
  INK: "ink",
  DANGER: "danger",
} as const;

export type ComposerSendTone = (typeof COMPOSER_SEND_TONE)[keyof typeof COMPOSER_SEND_TONE];

const SEND_VARIANT = {
  [COMPOSER_SEND_TONE.INK]: BUTTON_VARIANT.INK,
  [COMPOSER_SEND_TONE.DANGER]: BUTTON_VARIANT.DANGER,
} as const satisfies Record<ComposerSendTone, ButtonVariant>;

export interface ComposerDrafts {
  readonly label: string;
  readonly "aria-haspopup": "menu";
  readonly "aria-expanded": boolean;
  readonly "aria-controls"?: string | undefined;
  readonly onClick: (event: MouseEvent<HTMLElement>) => void;
  readonly ref?: Ref<HTMLButtonElement> | undefined;
  readonly count?: { readonly shown: number; readonly words: string } | undefined;
}

export type ComposerSend = {
  label: string;
  empty: boolean;
  held?: boolean | undefined;
  onSend?: (() => void) | undefined;
  inWords?: boolean | undefined;
  tone?: ComposerSendTone | undefined;
  icon?: ReactNode;
  onHold?: (() => void) | undefined;
  chord?: ShortcutChord | undefined;
  refuses?: ComposerRefusal | undefined;
} & BusyProps;

export interface ComposerRefusal {
  readonly onRefused: () => void;
  readonly words: string | undefined;
}

export type ComposerStop = {
  label: string;
  onStop: () => void;
} & BusyProps;

export type ComposerTalk = {
  readonly keyMissing?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
};

export interface ComposerNote {
  readonly words: string;
  readonly failure: ReportedFailure | Unreported;
  readonly onRetry?: (() => void) | undefined;
  readonly remedy?: ErrorStateRemedy | undefined;
  readonly mends?: ReactNode;
}

const FOOT =
  "ui-composer-foot @container/ui-composer-foot flex flex-col gap-tight-gap px-ui-12 pt-0 pb-ui-12 " +
  "group-data-[look=field]/composer:px-ui-6 group-data-[look=field]/composer:pt-ui-2 group-data-[look=field]/composer:pb-ui-6 " +
  "group-data-[look=input]/composer:px-ui-6 group-data-[look=input]/composer:pt-ui-2 group-data-[look=input]/composer:pb-ui-6 " +
  "group-data-[look=bare]/composer:px-0";

function FootBox({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className={FOOT}>{children}</div>;
}

function FootBar({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-composer-foot-bar flex min-h-control items-center justify-between gap-block-gap">
      {children}
    </div>
  );
}

function FootTools({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-composer-foot-tools flex min-w-0 items-center gap-tight-gap">{children}</div>
  );
}

function FootEnd({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="ui-composer-foot-end ms-auto flex flex-none items-center gap-tight-gap">
      {children}
    </div>
  );
}

export function ComposerDraftsButton({ drafts }: { drafts: ComposerDrafts }): React.JSX.Element {
  const { label, count, ...trigger } = drafts;

  return (
    <span className="ui-composer-drafts flex [&>.ui-button]:px-control-glyph-inset">
      <Tooltip label={label}>
        {count === undefined ? (
          <IconButton icon={<PencilIcon />} label={label} type={BUTTON_TYPE.BUTTON} {...trigger} />
        ) : (
          <Button
            variant={BUTTON_VARIANT.SUBTLE}
            icon={<PencilIcon />}
            label={count.words}
            type={BUTTON_TYPE.BUTTON}
            {...trigger}
          >
            <span className="tabular-nums">{count.shown}</span>
          </Button>
        )}
      </Tooltip>
    </span>
  );
}

function SendButton({
  send,
  refusalId,
}: {
  send: ComposerSend;
  refusalId: string;
}): React.JSX.Element {
  const { onHold, empty, held = false } = send;

  if (onHold === undefined) return <SendPress send={send} refusalId={refusalId} />;

  return (
    <HoldPress onHold={onHold} disabled={empty || held || send.busy === true}>
      <SendPress send={send} refusalId={refusalId} />
    </HoldPress>
  );
}

function SendPress({
  send,
  refusalId,
}: {
  send: ComposerSend;
  refusalId: string;
}): React.JSX.Element {
  const {
    label,
    empty,
    held = false,
    inWords = false,
    tone = COMPOSER_SEND_TONE.INK,
    icon,
    onSend,
    chord,
    refuses,
  } = send;

  const variant = SEND_VARIANT[tone];
  const busy = send.busy === true ? { busy: true, busyLabel: send.busyLabel } : {};
  const type = onSend === undefined ? BUTTON_TYPE.SUBMIT : BUTTON_TYPE.BUTTON;

  const refusing =
    refuses === undefined
      ? {}
      : {
          focusableWhenDisabled: empty && !held,
          onRefused: refuses.onRefused,
          "aria-describedby": refusalId,
        };

  if (inWords) {
    return (
      <Button
        variant={variant}
        type={type}
        icon={icon}
        disabled={empty || held}
        onClick={onSend}
        {...refusing}
        {...busy}
      >
        {label}
      </Button>
    );
  }

  return (
    <Tooltip label={label} chord={chord}>
      {icon === undefined ? (
        <IconButton
          submit={SUBMIT_STATE.READY}
          variant={variant}
          label={label}
          type={type}
          disabled={empty || held}
          onClick={onSend}
          {...refusing}
          {...busy}
        />
      ) : (
        <IconButton
          icon={icon}
          corners={BUTTON_CORNERS.ROUND}
          variant={variant}
          label={label}
          type={type}
          disabled={empty || held}
          onClick={onSend}
          {...refusing}
          {...busy}
        />
      )}
    </Tooltip>
  );
}

function StopButton({ stop }: { stop: ComposerStop }): React.JSX.Element {
  const busy = stop.busy === true ? { busy: true, busyLabel: stop.busyLabel } : {};

  return (
    <Tooltip label={stop.busy === true ? stop.busyLabel : stop.label}>
      <IconButton
        submit={SUBMIT_STATE.STREAMING}
        variant={BUTTON_VARIANT.INK}
        label={stop.label}
        type={BUTTON_TYPE.BUTTON}
        onClick={stop.onStop}
        {...busy}
      />
    </Tooltip>
  );
}

export function ComposerFootNote({ note }: { note: ComposerNote }): React.JSX.Element {
  return (
    <div className="ui-composer-foot-note flex flex-col items-start gap-tight-gap">
      <ErrorState onRetry={note.onRetry} remedy={note.remedy} failure={note.failure}>
        {note.words}
      </ErrorState>
      {note.mends}
    </div>
  );
}

const SendPlace = memo(function SendPlace({
  send,
  stop,
  talk,
  refusalId,
}: {
  send: ComposerSend;
  stop: ComposerStop | undefined;
  talk: ComposerTalk | undefined;
  refusalId: string;
}): React.JSX.Element {
  if (stop !== undefined) return <StopButton stop={stop} />;

  if (talk !== undefined && send.empty && send.busy !== true) {
    return (
      <TalkButton keyMissing={talk.keyMissing} disabled={talk.disabled} onPress={talk.onPress} />
    );
  }

  return <SendButton send={send} refusalId={refusalId} />;
});

export function ComposerFoot({
  send,
  stop,
  talk,
  tools,
  actions,
  counter,
  strip,
  notes,
}: {
  send: ComposerSend;
  stop?: ComposerStop | undefined;
  talk?: ComposerTalk | undefined;
  tools?: ReactNode;
  actions?: ReactNode;
  counter?: { readonly length: number; readonly limit: number } | undefined;
  strip?: ReactNode;
  notes?: readonly (ComposerNote | undefined)[] | undefined;
}): React.JSX.Element {
  const refusalId = useId();

  return (
    <FootBox>
      <FootBar>
        {strip === undefined || strip === null ? (
          <>
            <FootTools>{tools}</FootTools>
            <FootEnd>
              {counter === undefined ? null : (
                <LengthCounter length={counter.length} limit={counter.limit} />
              )}
              {actions}
              <SendPlace send={send} stop={stop} talk={talk} refusalId={refusalId} />
            </FootEnd>
          </>
        ) : (
          <div className="ui-composer-foot-strip flex min-w-0 flex-1 items-center">{strip}</div>
        )}
      </FootBar>
      {send.refuses === undefined ? null : (
        <ErrorLine id={refusalId} error={inputProblem(send.refuses.words)} />
      )}
      {(notes ?? []).map((note, at) =>
        note === undefined ? null : <ComposerFootNote key={at} note={note} />,
      )}
    </FootBox>
  );
}
