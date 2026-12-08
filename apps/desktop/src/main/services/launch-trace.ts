import { SENTRY_LAUNCH_SPAN } from "@repo/features/sentry-tracing";
import type { GateStep } from "@repo/host";
import * as Sentry from "@sentry/electron/main";
import { Deferred, type Effect, Exit } from "effect";

const GATE_STEP_OP = "launch.gate";

let passed: { readonly step: GateStep; readonly at: number }[] | undefined = [];

const drawn = Deferred.makeUnsafe<void>();

export const launchDrawn: Effect.Effect<void> = Deferred.await(drawn);

function now(): number {
  return performance.timeOrigin + performance.now();
}

export function watchLaunchGate(step: GateStep): void {
  passed?.push({ step, at: now() });
}

export function endLaunchTrace(): void {
  Deferred.doneUnsafe(drawn, Exit.void);

  if (passed === undefined) return;
  const steps = passed;
  passed = undefined;
  const startedAt = performance.timeOrigin;

  const launch = Sentry.startNewTrace(() =>
    Sentry.startInactiveSpan({ name: SENTRY_LAUNCH_SPAN.FIRST_PAINT, startTime: startedAt }),
  );

  let from = startedAt;

  for (const { step, at } of steps) {
    Sentry.startInactiveSpan({
      name: step,
      op: GATE_STEP_OP,
      startTime: from,
      parentSpan: launch,
    }).end(at);
    from = at;
  }

  launch.end(now());
}
