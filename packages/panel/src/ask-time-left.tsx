import { TIME_LOOK } from "@repo/features/time-look";
import { AskDeadline, useSecond } from "@repo/ui";
import { Time } from "./time.js";

export function AskTimeLeft({ expiresAt }: { expiresAt: number }): React.JSX.Element {
  const now = useSecond();

  return (
    <AskDeadline
      left={now >= expiresAt ? undefined : <Time at={expiresAt} look={TIME_LOOK.LEFT} now={now} />}
    />
  );
}
