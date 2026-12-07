import { SETTLED_SAID, type SettledSaid } from "@repo/features/manager-chat-ask";
import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";

const GLYPHS = {
  [SETTLED_SAID.RESOLVED]: <GLYPH.RESOLVED aria-hidden="true" />,
  [SETTLED_SAID.WITHDREW]: <GLYPH.WITHDRAWN aria-hidden="true" />,
} as const satisfies Record<SettledSaid, ReactNode>;

export function SettledGlyph({ settled }: { settled: SettledSaid }): React.JSX.Element {
  return (
    <span
      className="ui-settled-glyph inline-flex h-lh items-center justify-center text-body leading-reading text-muted-foreground [&>svg]:size-ui-16"
      data-settled={settled}
    >
      {GLYPHS[settled]}
    </span>
  );
}
