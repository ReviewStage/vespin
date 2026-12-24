import { type ReactNode, useId } from "react";
import { SEPARATOR_LINE, SEPARATOR_ORIENTATION } from "../separator/separator.js";

const LINE = `min-w-ui-12 flex-1 ${SEPARATOR_LINE.horizontal}`;

export function LabeledRule({ children }: { children: ReactNode }): React.JSX.Element {
  const label = useId();

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> holds no children, and this rule holds its label.
    <div
      role="separator"
      aria-orientation={SEPARATOR_ORIENTATION.HORIZONTAL}
      aria-labelledby={label}
      className="labeled-rule flex items-center gap-ui-12 text-caption font-caption text-soft-foreground"
    >
      <span aria-hidden className={LINE} />
      <span id={label} className="min-w-0 max-w-separator-label text-center wrap-anywhere">
        {children}
      </span>
      <span aria-hidden className={LINE} />
    </div>
  );
}
