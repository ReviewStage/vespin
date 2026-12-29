import { SENTRY_LAUNCH_SPAN } from "@repo/features/sentry-tracing";
import type { GateStep } from "@repo/host";
import * as Sentry from "@sentry/electron/main";

const GATE_STEP_OP = "launch.gate";

let passed: { readonly step: GateStep; readonly at: number }[] | undefined = [];

function now(): number {
  return performance.timeOrigin + performance.now();
}

export function watchLaunchGate(gate: { readonly step: GateStep; readonly at: number }): void {
  passed?.push(gate);
}

export function endLaunchTrace(): void {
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
