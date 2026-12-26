import type { ReactNode } from "react";
import { TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

const LEFT = "left";

const TIMED_OUT = "Timed out";

export function AskDeadline({ left }: { left: ReactNode }): React.JSX.Element {
  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {left === undefined ? (
        TIMED_OUT
      ) : (
        <>
          {left} {LEFT}
        </>
      )}
    </Text>
  );
}
