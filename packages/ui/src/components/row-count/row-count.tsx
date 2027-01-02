import type { StatusTone } from "@repo/brand/status-tone";
import { Predicate } from "effect";
import { CountFigure } from "../count-figure/count-figure.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export function RowCount({
  value,
  noun,
  tone,
}: {
  value: number | string;
  noun?: string | undefined;
  tone?: StatusTone | undefined;
}): React.JSX.Element | null {
  if (value === 0) return null;

  return (
    <span
      className="ui-row-count flex-none text-caption-inline text-muted-foreground tabular-nums data-[tone]:text-tone-ink"
      data-tone={tone}
    >
      {Predicate.isNumber(value) ? <CountFigure value={value} /> : value}
      {noun === undefined ? null : <VisuallyHidden> {noun}</VisuallyHidden>}
    </span>
  );
}
