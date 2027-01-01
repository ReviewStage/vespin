import type * as Sentry from "@sentry/electron/utility";
import { Effect, Layer } from "effect";
import { mainSleeps } from "../main/services/main-loop-stalls";
import { reportStall, STALLED_PROCESS, type StallSdk, watchStalls } from "../process-stalls";

const STOP_FLUSH_MS = 1_000;

export function hostStallReports(
  sentry: StallSdk & Pick<typeof Sentry, "flush">,
  appVersion: string,
): Layer.Layer<never> {
  return Layer.effectDiscard(
    Effect.andThen(
      Effect.addFinalizer(() => Effect.promise(() => sentry.flush(STOP_FLUSH_MS))),
      watchStalls({
        sleeps: mainSleeps,
        report: (stall, collected) =>
          reportStall(sentry, STALLED_PROCESS.HOST, stall, collected, {
            "app.version": appVersion,
          }),
      }),
    ),
  );
}
