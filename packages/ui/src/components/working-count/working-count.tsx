import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import { WorkingMark } from "../working-mark/working-mark.js";

export function WorkingCount({
  count,
  words,
  label,
}: {
  readonly count: number;
  readonly words: string;
  readonly label: string;
}): React.JSX.Element | null {
  if (count === 0) return null;

  return (
    <span className="ui-working-count inline-flex flex-none items-center gap-icon-gap-compact text-caption-inline text-muted-foreground tabular-nums [--ui-working-mark-size:var(--spacing-control-icon)]">
      <WorkingMark />
      <span aria-hidden="true">{words}</span>
      <VisuallyHidden>{label}</VisuallyHidden>
    </span>
  );
}
