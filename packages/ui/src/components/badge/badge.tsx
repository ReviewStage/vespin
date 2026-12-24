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

const SWATCH = "ui-badge-swatch size-badge-swatch flex-none rounded-full bg-muted-foreground";

const DOT = "ui-badge-dot relative size-status-dot flex-none rounded-full bg-tone-ink";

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

function FilledWords({ children }: { children: string }): React.JSX.Element {
  return (
    <Text
      as={TEXT_ELEMENT.SPAN}
      variant={TEXT_VARIANT.INHERIT}
      truncate
      className="ui-badge-line block"
      dir="auto"
    >
      {children}
    </Text>
  );
}

type BadgeWords = { children: ReactNode; count?: never } | { count: number; children?: never };

export function Badge({
  tone = STATUS_TONE.NEUTRAL,
  icon,
  swatch,
  fill,
  lit = false,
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
  live?: boolean | undefined;
  hideWordsUnder?: VisuallyHiddenUnder | undefined;
  replayMasked?: boolean | undefined;
} & BadgeWords): React.JSX.Element {
  const color = swatch === undefined ? undefined : PROVIDER_COLOR.exec(swatch)?.[1];
  const filled = fill === undefined ? undefined : fillColors(fill);
  const counted = count !== undefined;
  const iconed = icon != null || swatch !== undefined;
  const dotted = live || (tone !== STATUS_TONE.NEUTRAL && !iconed && !counted);
  const face = lit ? BADGE_FACE.LIT : filled === undefined ? BADGE_FACE.PLAIN : BADGE_FACE.FILLED;

  return (
    <ShadcnBadge
      className={lit && filled !== undefined ? "ui-badge whitespace-nowrap" : "ui-badge"}
      variant={tone}
      face={face}
      count={counted}
      data-tone={tone}
      data-fill={filled === undefined ? undefined : "true"}
      data-lit={lit ? "true" : undefined}
      style={filled}
    >
      {dotted ? (
        <span className={DOT} data-live={live ? "true" : undefined} aria-hidden="true" />
      ) : null}
      {swatch === undefined ? null : (
        <span
          className={SWATCH}
          aria-hidden="true"
          style={color === undefined ? undefined : { background: `#${color}` }}
        />
      )}
      {icon}
      <span
        className="ui-badge-words min-w-0 wrap-break-word"
        data-under={iconed || dotted ? hideWordsUnder : undefined}
      >
        <ReplayWords masked={replayMasked}>
          {counted ? (
            <CountFigure value={count} />
          ) : filled !== undefined && Predicate.isString(children) ? (
            <FilledWords>{children}</FilledWords>
          ) : (
            children
          )}
        </ReplayWords>
      </span>
    </ShadcnBadge>
  );
}
