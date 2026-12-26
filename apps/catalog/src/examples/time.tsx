import { countsSeconds, shownTime, TIME_LOOK, type TimeLook } from "@repo/features/time-look";
import { TimeText, useMinute, useSecond } from "@repo/ui";

interface TimeProps {
  at: number;
  look?: TimeLook | undefined;
  now?: number | undefined;
  className?: string | undefined;
  hint?: boolean | undefined;
}

type TimeAtProps = TimeProps & { look: TimeLook; now: number };

function TimeAt({ at, look, now, className, hint }: TimeAtProps): React.JSX.Element {
  return <TimeText {...shownTime(at, now, look, hint)} className={className} />;
}

function MinuteTime(props: Omit<TimeAtProps, "now">): React.JSX.Element {
  return <TimeAt {...props} now={useMinute()} />;
}

function SecondTime(props: Omit<TimeAtProps, "now">): React.JSX.Element {
  return <TimeAt {...props} now={useSecond()} />;
}

export function Time({ now, look = TIME_LOOK.SINCE, ...props }: TimeProps): React.JSX.Element {
  if (now !== undefined) return <TimeAt {...props} look={look} now={now} />;

  return countsSeconds(look) ? (
    <SecondTime {...props} look={look} />
  ) : (
    <MinuteTime {...props} look={look} />
  );
}
