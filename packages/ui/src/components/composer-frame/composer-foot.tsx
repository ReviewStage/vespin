import type { ShortcutChord } from "@repo/settings/shortcuts";
import { type MouseEvent, memo, type ReactNode, type Ref, useId } from "react";
import { cn } from "../../cn.js";
import { ChevronDownIcon, PencilIcon } from "../../icons/lucide-glyphs.js";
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

export interface ComposerSendMenu {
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
  menu?: ComposerSendMenu | undefined;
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

const SEND_SPLIT = cn(
  "ui-composer-send-split inline-flex flex-none items-center",
  "[&>.ui-button:first-child]:rounded-e-none [&>:first-child_.ui-button]:rounded-e-none",
  "[&>.ui-button:last-child]:rounded-s-none [&>.ui-button:last-child]:w-ui-24",
  "[&>.ui-button:last-child_svg]:text-current",
  "data-ready:[&>.ui-button:last-child]:border-s-[color-mix(in_srgb,var(--ui-button-ink)_30%,transparent)]",
);

function DraftCount({
  count,
}: {
  count: NonNullable<ComposerSendMenu["count"]>;
}): React.JSX.Element {
  return (
    <span
      className="ui-composer-draft-count inline-flex flex-none items-center gap-ui-2 whitespace-nowrap text-caption text-muted-foreground tabular-nums [&_svg]:size-ui-12"
      aria-label={count.words}
      role="img"
    >
      <PencilIcon aria-hidden="true" />
      {count.shown}
    </span>
  );
}

function SendSplit({
  menu,
  ready,
  variant,
  children,
}: {
  menu: ComposerSendMenu;
  ready: boolean;
  variant: ButtonVariant;
  children: ReactNode;
}): React.JSX.Element {
  const { label, count, ...trigger } = menu;

  return (
    <span className="ui-composer-send-drafts inline-flex flex-none items-center gap-ui-8">
      {count === undefined ? null : <DraftCount count={count} />}
      <span className={SEND_SPLIT} data-ready={ready || undefined}>
        {children}
        <Tooltip label={label}>
          <IconButton
            variant={ready ? variant : BUTTON_VARIANT.QUIET}
            corners={BUTTON_CORNERS.ROUND}
            icon={<ChevronDownIcon />}
            label={label}
            type={BUTTON_TYPE.BUTTON}
            {...trigger}
          />
        </Tooltip>
      </span>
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
  const { menu } = send;

  if (stop !== undefined) {
    const stopping = <StopButton stop={stop} />;

    if (menu === undefined) return stopping;

    return (
      <SendSplit menu={menu} ready variant={BUTTON_VARIANT.INK}>
        {stopping}
      </SendSplit>
    );
  }

  if (talk !== undefined && send.empty && send.busy !== true) {
    const talking = (
      <TalkButton keyMissing={talk.keyMissing} disabled={talk.disabled} onPress={talk.onPress} />
    );

    if (menu === undefined) return talking;

    return (
      <SendSplit menu={menu} ready={talk.disabled !== true} variant={BUTTON_VARIANT.INK}>
        {talking}
      </SendSplit>
    );
  }

  const sending = <SendButton send={send} refusalId={refusalId} />;

  if (menu === undefined) return sending;

  return (
    <SendSplit
      menu={menu}
      ready={!send.empty && send.held !== true}
      variant={SEND_VARIANT[send.tone ?? COMPOSER_SEND_TONE.INK]}
    >
      {sending}
    </SendSplit>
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
