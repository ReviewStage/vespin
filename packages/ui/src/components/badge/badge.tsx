import { labelFill, PROVIDER_COLOR } from "@repo/features/label-fill";
import { Predicate } from "effect";
import type { CSSProperties, ReactNode } from "react";
import { cssCustomProperties } from "../../css.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { Badge as ShadcnBadge } from "../../shadcn/badge.js";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import type { VisuallyHiddenUnder } from "../visually-hidden/visually-hidden.js";

const BADGE_FACE = {
  PLAIN: "plain",
  FILLED: "filled",
  LIT: "lit",
  TINTED: "tinted",
} as const;

const SWATCH = "ui-badge-swatch size-badge-swatch flex-none rounded-full bg-muted-foreground";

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

export function Badge({
  tone = STATUS_TONE.NEUTRAL,
  icon,
  swatch,
  fill,
  lit = false,
  tinted = false,
  hideWordsUnder,
  replayMasked = false,
  children,
}: {
  tone?: StatusTone;
  icon?: ReactNode;
  swatch?: string | undefined;
  fill?: string | undefined;
  lit?: boolean;
  tinted?: boolean;
  hideWordsUnder?: VisuallyHiddenUnder | undefined;
  replayMasked?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const color = swatch === undefined ? undefined : PROVIDER_COLOR.exec(swatch)?.[1];
  const filled = fill === undefined ? undefined : fillColors(fill);
  const marked = icon != null || swatch !== undefined || tone !== STATUS_TONE.NEUTRAL;
  const toneDot = tone !== STATUS_TONE.NEUTRAL && icon == null && swatch === undefined;

  const face = lit
    ? BADGE_FACE.LIT
    : tinted
      ? BADGE_FACE.TINTED
      : filled === undefined
        ? BADGE_FACE.PLAIN
        : BADGE_FACE.FILLED;

  return (
    <ShadcnBadge
      className={lit && filled !== undefined ? "ui-badge whitespace-nowrap" : "ui-badge"}
      variant={tone}
      face={face}
      dot={toneDot}
      data-tone={tone}
      data-fill={filled === undefined ? undefined : "true"}
      data-lit={lit ? "true" : undefined}
      style={filled}
    >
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
        data-under={marked ? hideWordsUnder : undefined}
      >
        <ReplayWords masked={replayMasked}>
          {filled !== undefined && Predicate.isString(children) ? (
            <FilledWords>{children}</FilledWords>
          ) : (
            children
          )}
        </ReplayWords>
      </span>
    </ShadcnBadge>
  );
}
