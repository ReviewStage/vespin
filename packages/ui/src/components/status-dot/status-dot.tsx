import type { ReactNode } from "react";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { Tooltip } from "../tooltip/hint.js";

export function StatusGlyph({
  tone = STATUS_TONE.NEUTRAL,
  label,
  hinted = true,
  children,
}: {
  tone?: StatusTone | undefined;
  label: string;
  hinted?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Tooltip label={hinted ? label : undefined}>
      <span
        className="ui-status-glyph relative inline-flex"
        data-tone={tone}
        role="img"
        aria-label={label}
      >
        {children}
        <span className="ui-status-glyph-dot" aria-hidden="true" />
      </span>
    </Tooltip>
  );
}

export function StatusWords({
  tone = STATUS_TONE.NEUTRAL,
  children,
}: {
  tone?: StatusTone | undefined;
  children: string;
}): React.JSX.Element {
  return (
    <span className="ui-status-words inline-flex items-center gap-icon-gap" data-tone={tone}>
      <span className="ui-status-words-dot" aria-hidden="true" />
      {children}
    </span>
  );
}
