import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export const QUIET_MARK = {
  FAILED: "failed",
} as const;

export type QuietMark = (typeof QUIET_MARK)[keyof typeof QUIET_MARK];

function FailedGlyph(): React.JSX.Element {
  return (
    <span
      className="ui-quiet-failed inline-flex size-row-mark flex-none items-center justify-center text-destructive [&>svg]:size-full"
      aria-hidden="true"
    >
      <GLYPH.FAILED aria-hidden="true" />
    </span>
  );
}

export function QuietWords({
  mark,
  children,
}: {
  mark?: QuietMark | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-quiet-words inline-flex min-w-0 items-center gap-icon-gap-compact">
      {mark === QUIET_MARK.FAILED ? <FailedGlyph /> : null}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {children}
      </Text>
    </span>
  );
}
