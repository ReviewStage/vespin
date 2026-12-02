/**
 * launch-trace.ts -- main's timing of a launch: the process starting to the panel window's first frame drawn, split at each step of the account gate's opening.
 *
 * The panel's own spans start at its renderer's root (`window.first_paint`),
 * so they never see what a launch waits on before the window exists: the
 * host's standup, its account gate opening on this Mac's kept lists, and the
 * window's creation and load. This one span does, as one trace kept every
 * time (`SENTRY_LAUNCH_SPAN`), one launch being one sample. Each step the
 * gate passes (`GateWatch`) is a child from the step before it, the first
 * from the process's start, so a slow launch says which step held it.
 *
 * Note that only the launch's own opening is heard: a step that ends after
 * the first frame, a sign-in's later on, times nothing. A launch signed out
 * opens no gate, so its span holds no steps. A span's attributes are none
 * and its names are the steps', so it carries nothing of the account.
 */

import { SENTRY_LAUNCH_SPAN } from "@repo/features/sentry-tracing";
import type { GateStep } from "@repo/host";
import * as Sentry from "@sentry/electron/main";

/** The op each step of the gate's opening is listed under. */
const GATE_STEP_OP = "launch.gate";

/** Each step the launch's gate passed, in order, and when; none once the launch's span ended. */
let passed: { readonly step: GateStep; readonly at: number }[] | undefined = [];

/**
 * Now, on the process's own clock rather than the wall's, so a launch
 * through a clock correction still times what it waited.
 */
function now(): number {
  return performance.timeOrigin + performance.now();
}

/** Hears the launch's gate pass `step` (`GateWatch`), until the launch's span ends. */
export function watchLaunchGate(step: GateStep): void {
  passed?.push({ step, at: now() });
}

/**
 * Ends the launch's span as the panel window draws its first frame, once:
 * from the process's start to now, with a child for each step the gate
 * passed before it.
 */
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
