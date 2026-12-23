import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { LATER_WORDS } from "@repo/features/later-words";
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

export const LATER_MARK = {
  SET_ASIDE: "set-aside",
  UPCOMING: "upcoming",
  DUE: "due",
} as const;

export type LaterMark =
  | { readonly standing: typeof LATER_MARK.SET_ASIDE }
  | {
      readonly standing: typeof LATER_MARK.UPCOMING | typeof LATER_MARK.DUE;
      readonly at: number;
      readonly onRemove?: (() => void) | undefined;
    };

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
    <span className="ui-reminder-mark inline-flex min-w-0 flex-none items-center gap-icon-gap-compact text-caption [&_svg]:size-caption-glyph">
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
          <Tooltip label={REMIND_WORDS.REMOVE} fixedCopy>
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

export function LaterMarkShown({ mark }: { mark: LaterMark }): React.JSX.Element {
  const upcoming = mark.standing === LATER_MARK.UPCOMING ? mark.at : undefined;

  const tone =
    mark.standing === LATER_MARK.DUE ? REMINDER_MARK_TONE.ATTENTION : REMINDER_MARK_TONE.MUTED;

  const onRemove = mark.standing === LATER_MARK.SET_ASIDE ? undefined : mark.onRemove;

  return (
    <span className="ui-later-mark inline-flex min-w-0 flex-none items-center gap-icon-gap-compact text-caption [&_svg]:size-caption-glyph">
      <span className={`inline-flex items-center gap-icon-gap-compact ${MARK_INK[tone]}`}>
        <GLYPH.TIME aria-hidden="true" />
        <ReplayUnmask>
          {upcoming === undefined ? LATER_WORDS.LATER : `${LATER_WORDS.LATER}:`}
        </ReplayUnmask>
      </span>
      {upcoming === undefined ? null : (
        <Time at={upcoming} look={TIME_LOOK.DUE} hint={false} className="text-muted-foreground" />
      )}
      {onRemove === undefined ? null : (
        <span className="-my-ui-4 inline-flex">
          <Tooltip label={LATER_WORDS.REMOVE} fixedCopy>
            <IconButton
              icon={<GLYPH.CLOSE />}
              label={LATER_WORDS.REMOVE}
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
    <span className="ui-reminder-glyph inline-flex items-center text-muted-foreground [&_svg]:size-caption-glyph">
      <GLYPH.TIME aria-hidden="true" />
      <VisuallyHidden>
        <ReplayUnmask>{LATER_WORDS.LATER}</ReplayUnmask>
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
