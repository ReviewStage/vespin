import { labelFill } from "@repo/features/label-fill";
import { formatCount } from "@repo/features/number-format";
import type { ComponentPropsWithRef, CSSProperties, ReactNode } from "react";
import { cssCustomProperties } from "../../css.js";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";

export type BadgeProps = ComponentPropsWithRef<"span"> & {
  tone?: StatusTone;
  size?: "sm" | "md";
  dot?: boolean;
  live?: boolean;
  icon?: ReactNode;
  count?: number;
  max?: number;
  fill?: string;
};

export function Badge({
  tone = STATUS_TONE.NEUTRAL,
  size = "sm",
  dot,
  live,
  icon,
  count,
  max = 99,
  fill,
  className,
  children,
  ...rest
}: BadgeProps): React.JSX.Element | null {
  const isCount = count !== undefined && Number.isFinite(count);

  const lead = isCount
    ? null
    : live || dot
      ? "dot"
      : icon != null && icon !== false
        ? "icon"
        : null;

  const empty = !isCount && !lead && (children == null || children === false || children === "");

  if (empty) return null;

  return (
    <span
      className={["ui-badge", className].filter(Boolean).join(" ")}
      data-tone={tone}
      data-size={size}
      data-count={isCount ? "" : undefined}
      data-lead={lead ?? undefined}
      style={fillColors(fill)}
      {...rest}
    >
      {lead === "dot" && (
        <span className="ui-badge-dot" data-live={live ? "" : undefined} aria-hidden="true" />
      )}
      {lead === "icon" && (
        <span className="ui-badge-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      {isCount ? (
        cappedCount(count, max)
      ) : (
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.INHERIT}
          truncate
          className="ui-badge-label block"
        >
          {children}
        </Text>
      )}
    </span>
  );
}

function fillColors(fill: string | undefined): CSSProperties | undefined {
  const inks = fill === undefined ? undefined : labelFill(fill);

  if (inks === undefined) return undefined;

  return cssCustomProperties({
    "--ui-badge-bg": `light-dark(${inks.light.fill}, ${inks.dark.fill})`,
    "--ui-badge-fg": `light-dark(${inks.light.words}, ${inks.dark.words})`,
  });
}

function cappedCount(count: number, max: number): string {
  const n = Math.max(0, Math.floor(count));
  const top = Math.max(0, Math.floor(max));

  return n > top ? `${formatCount(top)}+` : formatCount(n);
}
