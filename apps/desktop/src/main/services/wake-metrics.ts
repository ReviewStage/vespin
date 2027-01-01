import { stallClockMs } from "@repo/host/main-stall";
import type * as Sentry from "@sentry/electron/main";
import { Effect, type Scope } from "effect";

const WAKE_METRIC = "desktop.wake.interactive";

interface WakePower {
  on(event: "suspend" | "resume", heard: () => void): void;
  removeListener(event: "suspend" | "resume", heard: () => void): void;
}

interface WakeMetricsOptions {
  readonly power: WakePower;
  readonly windowAnswers: () => Promise<void> | undefined;
  readonly metrics: Pick<typeof Sentry.metrics, "distribution">;
  readonly appVersion: string;
  readonly now?: () => number;
}

export const timeWakes = ({
  power,
  windowAnswers,
  metrics,
  appVersion,
  now = stallClockMs,
}: WakeMetricsOptions): Effect.Effect<void, never, Scope.Scope> =>
  Effect.asVoid(
    Effect.acquireRelease(
      Effect.sync(() => {
        let wake = 0;

        const suspended = () => {
          wake += 1;
        };

        const resumed = () => {
          wake += 1;
          const waking = wake;
          const resumedAt = now();

          void windowAnswers()?.then(
            () => {
              if (waking !== wake) return;
              metrics.distribution(WAKE_METRIC, now() - resumedAt, {
                unit: "millisecond",
                attributes: { "app.version": appVersion, "os.arch": process.arch },
              });
            },
            () => undefined,
          );
        };

        power.on("suspend", suspended);
        power.on("resume", resumed);

        return { suspended, resumed };
      }),
      ({ suspended, resumed }) =>
        Effect.sync(() => {
          suspended();
          power.removeListener("suspend", suspended);
          power.removeListener("resume", resumed);
        }),
    ),
  );
