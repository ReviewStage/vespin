import { Tooltip } from "../tooltip/hint.js";

export function TimeText({
  words,
  dateTime,
  timer = false,
  hint,
  className,
}: {
  words: string;
  dateTime: string;
  timer?: boolean | undefined;
  hint?: string | undefined;
  className?: string | undefined;
}): React.JSX.Element {
  const time = (
    <time
      className={className === undefined ? "ui-time" : `ui-time ${className}`}
      dateTime={dateTime}
      role={timer ? "timer" : undefined}
      aria-live={timer ? "off" : undefined}
    >
      {words}
    </time>
  );

  return hint === undefined ? time : <Tooltip label={hint}>{time}</Tooltip>;
}
