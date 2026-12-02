import { TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TIME_LOOK, Time } from "../time/time.js";
import { useSecond } from "../time/time-clock.js";

const LEFT = "left";

const TIMED_OUT = "Timed out";

export function AskDeadline({ expiresAt }: { expiresAt: number }): React.JSX.Element {
  const now = useSecond();

  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {now >= expiresAt ? (
        TIMED_OUT
      ) : (
        <>
          <Time at={expiresAt} look={TIME_LOOK.LEFT} now={now} /> {LEFT}
        </>
      )}
    </Text>
  );
}
