import { labelFill, PROVIDER_COLOR } from "@repo/features/label-fill";
import { Predicate } from "effect";
import type { CSSProperties, ReactNode } from "react";
import { cssCustomProperties } from "../../css.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { Badge as ShadcnBadge } from "../../shadcn/badge.js";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { CountFigure } from "../count-figure/count-figure.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import type { VisuallyHiddenUnder } from "../visually-hidden/visually-hidden.js";

const BADGE_FACE = {
  PLAIN: "plain",
  FILLED: "filled",
  LIT: "lit",
} as const;

const BADGE_INSET = {
  WORDS: "words",
  LED: "led",
  COUNT: "count",
} as const;

const SWATCH = "ui-badge-swatch size-badge-swatch flex-none rounded-full bg-muted-foreground";

const DOT = "ui-badge-dot relative mx-px size-badge-dot flex-none rounded-full";

function fillColors(color: string): CSSProperties | undefined {
  const inks = labelFill(color);

  if (inks === undefined) return undefined;

  return cssCustomProperties({
    "--ui-badge-fill-light": inks.light.fill,
    "--ui-badge-edge-light": inks.light.edge,
    "--ui-badge-words-light": inks.light.words,
    "--ui-badge-fill-dark": inks.dark.fill,
    "--ui-badge-edge-dark": inks.dark.edge,
    "--ui-badge-words-dark": inks.dark.words,
  });
}

type BadgeWords = { children: ReactNode; count?: never } | { count: number; children?: never };

export function Badge({
  tone = STATUS_TONE.NEUTRAL,
  icon,
  swatch,
  fill,
  lit = false,
  dot = false,
  live = false,
  count,
  hideWordsUnder,
  replayMasked = false,
  children,
}: {
  tone?: StatusTone;
  icon?: ReactNode;
  swatch?: string | undefined;
  fill?: string | undefined;
  lit?: boolean;
  dot?: boolean | undefined;
  live?: boolean | undefined;
  hideWordsUnder?: VisuallyHiddenUnder | undefined;
  replayMasked?: boolean | undefined;
} & BadgeWords): React.JSX.Element {
  const color = swatch === undefined ? undefined : PROVIDER_COLOR.exec(swatch)?.[1];
  const filled = fill === undefined ? undefined : fillColors(fill);
  const counted = count !== undefined;
  const iconed = icon != null || swatch !== undefined;
  const dotted = live || dot || (hideWordsUnder !== undefined && !iconed);

  const inset = counted
    ? BADGE_INSET.COUNT
    : iconed || dotted
      ? BADGE_INSET.LED
      : BADGE_INSET.WORDS;

  const face = lit ? BADGE_FACE.LIT : filled === undefined ? BADGE_FACE.PLAIN : BADGE_FACE.FILLED;

  return (
    <ShadcnBadge
      className="ui-badge"
      variant={tone}
      face={face}
      inset={inset}
      data-tone={tone}
      data-fill={filled === undefined ? undefined : "true"}
      data-lit={lit ? "true" : undefined}
      style={filled}
    >
      {dotted ? (
        <span
          className={`${DOT} ${tone === STATUS_TONE.NEUTRAL ? "bg-badge-dot-quiet" : "bg-tone-ink"}`}
          data-live={live ? "true" : undefined}
          aria-hidden="true"
        />
      ) : null}
      {swatch === undefined ? null : (
        <span
          className={SWATCH}
          aria-hidden="true"
          style={color === undefined ? undefined : { background: `#${color}` }}
        />
      )}
      {icon}
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.INHERIT}
        truncate
        className="ui-badge-words block"
        dir={filled !== undefined && Predicate.isString(children) ? "auto" : undefined}
        data-under={hideWordsUnder}
      >
        <ReplayWords masked={replayMasked}>
          {counted ? <CountFigure value={count} /> : children}
        </ReplayWords>
      </Text>
    </ShadcnBadge>
  );
}
