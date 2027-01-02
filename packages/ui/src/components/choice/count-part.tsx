import { STATUS_TONE, type StatusTone } from "@repo/brand/status-tone";
import { Fragment, type ReactNode } from "react";
import { CheckIcon, XIcon } from "../../icons/icons.js";
import { countText } from "../../number-text.js";
import { SPINNER_SIZE, SpinnerRing } from "../spinner/spinner.js";

const CHECK_SUMMARY = {
  FAILING: "failing",
  PENDING: "pending",
  PASSING: "passing",
  NONE: "none",
} as const;

type CheckSummary = (typeof CHECK_SUMMARY)[keyof typeof CHECK_SUMMARY];

const CHECK_SUMMARY_WORDS = {
  [CHECK_SUMMARY.FAILING]: "failing",
  [CHECK_SUMMARY.PENDING]: "running",
  [CHECK_SUMMARY.PASSING]: "passing",
  [CHECK_SUMMARY.NONE]: "none",
} as const satisfies Record<CheckSummary, string>;

type CountGlyph =
  | { glyph?: undefined; glyphLabel?: undefined }
  | { glyph: ReactNode; glyphLabel: string };

export type CountPart = {
  readonly text: string;
  readonly tone?: StatusTone | undefined;
  readonly folds?: boolean | undefined;
} & Readonly<CountGlyph>;

const PART =
  "ui-count-part inline-flex items-center gap-icon-gap-compact [&:not([data-tone=neutral])]:text-tone-ink";

const GLYPH = "ui-count-glyph inline-flex [&>svg]:size-caption-glyph";

function CountPartView({ part }: { part: CountPart }): React.JSX.Element {
  return (
    <span
      className={PART}
      data-tone={part.tone ?? STATUS_TONE.NEUTRAL}
      data-folds={part.folds === true ? "" : undefined}
    >
      {part.glyph === undefined ? null : (
        <span className={GLYPH} role="img" aria-label={part.glyphLabel}>
          {part.glyph}
        </span>
      )}
      {part.text}
    </span>
  );
}

export function CountParts({ parts }: { parts: readonly CountPart[] }): React.JSX.Element {
  return (
    <>
      {parts.map((part, at) => (
        <Fragment key={at}>
          {at === 0 ? null : " "}
          <CountPartView part={part} />
        </Fragment>
      ))}
    </>
  );
}

export function linesCount(additions: number, deletions: number): readonly CountPart[] {
  return [
    { text: `+${countText(additions)}`, tone: STATUS_TONE.COMPLETE },
    { text: `−${countText(deletions)}`, tone: STATUS_TONE.DANGER },
  ];
}

const SUMMARY_GLYPHS = {
  [CHECK_SUMMARY.FAILING]: <XIcon />,
  [CHECK_SUMMARY.PENDING]: <SpinnerRing size={SPINNER_SIZE.SMALL} />,
  [CHECK_SUMMARY.PASSING]: <CheckIcon />,
  [CHECK_SUMMARY.NONE]: null,
} as const satisfies Record<CheckSummary, ReactNode>;

const SUMMARY_TONES = {
  [CHECK_SUMMARY.FAILING]: STATUS_TONE.DANGER,
  [CHECK_SUMMARY.PENDING]: STATUS_TONE.NEUTRAL,
  [CHECK_SUMMARY.PASSING]: STATUS_TONE.COMPLETE,
  [CHECK_SUMMARY.NONE]: STATUS_TONE.NEUTRAL,
} as const satisfies Record<CheckSummary, StatusTone>;

export function checksCount(
  summary: CheckSummary,
  count: number | undefined,
): readonly CountPart[] | undefined {
  const glyph = SUMMARY_GLYPHS[summary];

  if (glyph === null && count === undefined) return undefined;
  const text = count === undefined ? "" : countText(count);
  const tone = SUMMARY_TONES[summary];

  return [
    glyph === null
      ? { text, tone }
      : { text, tone, glyph, glyphLabel: CHECK_SUMMARY_WORDS[summary] },
  ];
}
