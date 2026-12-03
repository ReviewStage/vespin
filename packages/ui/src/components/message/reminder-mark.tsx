import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { GLYPH } from "../../icons/icons.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { Tooltip } from "../tooltip/hint.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export const REMINDER_MARK_TONE = {
  MUTED: "muted",
  ATTENTION: "attention",
} as const;

export type ReminderMarkTone = (typeof REMINDER_MARK_TONE)[keyof typeof REMINDER_MARK_TONE];

const MARK_INK = {
  [REMINDER_MARK_TONE.MUTED]: "text-muted-foreground",
  [REMINDER_MARK_TONE.ATTENTION]: "font-ui-semibold text-attention",
} as const satisfies Record<ReminderMarkTone, string>;

export function ReminderMark({
  at,
  now,
  tone = REMINDER_MARK_TONE.MUTED,
  onRemove,
}: {
  at?: number | undefined;
  now?: number | undefined;
  tone?: ReminderMarkTone | undefined;
  onRemove?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-reminder-mark inline-flex min-w-0 flex-none items-center gap-icon-gap-compact text-caption [&_svg]:size-ui-12">
      <span className={`inline-flex items-center gap-icon-gap-compact ${MARK_INK[tone]}`}>
        <GLYPH.TIME aria-hidden="true" />
        <ReplayUnmask>{REMIND_WORDS.DUE}</ReplayUnmask>
      </span>
      {at === undefined ? null : (
        <>
          <span className="text-muted-foreground" aria-hidden="true">
            ·
          </span>
          <Time
            at={at}
            look={TIME_LOOK.DUE}
            now={now}
            hint={false}
            className="text-muted-foreground"
          />
        </>
      )}
      {onRemove === undefined ? null : (
        <span className="-my-ui-4 inline-flex">
          <Tooltip label={REMIND_WORDS.REMOVE}>
            <IconButton
              icon={<GLYPH.CLOSE />}
              label={REMIND_WORDS.REMOVE}
              size={BUTTON_SIZE.COMPACT}
              onClick={onRemove}
            />
          </Tooltip>
        </span>
      )}
    </span>
  );
}

export function ReminderGlyph(): React.JSX.Element {
  return (
    <span className="ui-reminder-glyph inline-flex items-center text-muted-foreground [&_svg]:size-ui-12">
      <GLYPH.TIME aria-hidden="true" />
      <VisuallyHidden>
        <ReplayUnmask>{REMIND_WORDS.DUE}</ReplayUnmask>
      </VisuallyHidden>
    </span>
  );
}

export function ReminderDue({
  at,
  now,
}: {
  at: number;
  now?: number | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-reminder-due inline-flex items-center gap-tight-gap text-accent-ink [&>svg]:size-caption-glyph">
      <GLYPH.TIME />
      <VisuallyHidden>{REMIND_WORDS.DUE}</VisuallyHidden>
      <Time at={at} look={TIME_LOOK.DUE} now={now} hint={false} />
    </span>
  );
}
