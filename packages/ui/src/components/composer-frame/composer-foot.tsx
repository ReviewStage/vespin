import type { ShortcutChord } from "@repo/settings/shortcuts";
import { AnimatePresence, m } from "motion/react";
import { memo, type ReactNode, useId } from "react";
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
  readonly reason?: string | undefined;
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

  const heldFor = held ? refuses?.reason : undefined;

  const refusing =
    refuses === undefined
      ? {}
      : {
          focusableWhenDisabled: refuses.reason === undefined ? empty && !held : held,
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
    <Tooltip label={heldFor ?? label} chord={heldFor === undefined ? chord : undefined}>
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

const SEND_PLACE = {
  STOP: "stop",
  TALK: "talk",
  SEND: "send",
} as const;

const PLACE_AWAY = { opacity: 0, scale: 0.8, pointerEvents: "none" } as const;

const PLACE_HERE = { opacity: 1, scale: 1, pointerEvents: "auto" } as const;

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
  const talks = talk !== undefined && send.empty && send.busy !== true;
  const kind = stop !== undefined ? SEND_PLACE.STOP : talks ? SEND_PLACE.TALK : SEND_PLACE.SEND;

  return (
    <span className="ui-composer-send-place inline-grid place-items-center *:[grid-area:1/1]">
      <AnimatePresence initial={false}>
        <m.span
          key={kind}
          className="inline-grid place-items-center"
          initial={PLACE_AWAY}
          animate={PLACE_HERE}
          exit={PLACE_AWAY}
        >
          {stop !== undefined ? (
            <StopButton stop={stop} />
          ) : talk !== undefined && talks ? (
            <TalkButton
              keyMissing={talk.keyMissing}
              disabled={talk.disabled}
              onPress={talk.onPress}
            />
          ) : (
            <SendButton send={send} refusalId={refusalId} />
          )}
        </m.span>
      </AnimatePresence>
    </span>
  );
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
