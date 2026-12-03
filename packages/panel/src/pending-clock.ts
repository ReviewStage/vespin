import { forkEffect, streamInto } from "@repo/ui";
import { useCreateStore, useSelector } from "@tanstack/react-store";
import { Clock, Duration, Schedule, Stream } from "effect";
import { useEffect } from "react";

const PENDING_TICK = Duration.seconds(5);

const pendingClock = Stream.fromEffectSchedule(
  Clock.currentTimeMillis,
  Schedule.spaced(PENDING_TICK),
);

export function usePendingNow(waiting: boolean): number | undefined {
  const now = useCreateStore<number | undefined>(undefined);
  useEffect(() => {
    if (!waiting) return undefined;
    const stop = forkEffect(streamInto(pendingClock, now));

    return () => {
      stop();
      now.setState(() => undefined);
    };
  }, [waiting, now]);
  const reading = useSelector(now);

  return waiting ? reading : undefined;
}
