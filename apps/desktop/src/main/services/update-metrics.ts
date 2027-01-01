import type { MainSleeps } from "@repo/host/main-stall";
import {
  type InstallMode,
  isNetworkErrorMessage,
  type UpdaterEngine,
} from "@repo/host/update-service";
import type * as Sentry from "@sentry/electron/main";

const UPDATE_METRIC = {
  CHECK: "desktop.update.check",
  DOWNLOAD: "desktop.update.download",
  INSTALL: "desktop.update.install",
} as const;

type UpdateMetric = (typeof UPDATE_METRIC)[keyof typeof UPDATE_METRIC];

const UPDATE_OUTCOME = {
  AVAILABLE: "available",
  UP_TO_DATE: "up_to_date",
  DOWNLOADED: "downloaded",
  CACHED: "cached",
  HANDED_OFF: "handed_off",
  STALLED: "stalled",
  UNREACHABLE: "unreachable",
  FAILED: "failed",
} as const;

type UpdateOutcome = (typeof UPDATE_OUTCOME)[keyof typeof UPDATE_OUTCOME];

const QUIT_FLUSH_MS = 2_000;

interface UpdateMetricsSdk {
  readonly metrics: Pick<typeof Sentry.metrics, "distribution">;
  readonly flush: typeof Sentry.flush;
}

interface UpdateMetricsOptions {
  readonly sentry: UpdateMetricsSdk;
  readonly sleeps: Pick<MainSleeps, "sleptWithin">;
  readonly now: () => number;
  readonly appVersion: string;
}

interface HandOff {
  readonly mode: InstallMode;
  readonly beforeRestart: () => Promise<void>;
  readonly install: () => void;
}

export interface TimedUpdater {
  readonly engine: UpdaterEngine;
  readonly handOff: (handOff: HandOff) => Promise<void>;
  readonly stalled: () => Promise<void>;
}

interface Fetching {
  readonly metric: typeof UPDATE_METRIC.CHECK | typeof UPDATE_METRIC.DOWNLOAD;
  readonly startedAt: number;
  progressed: boolean;
}

interface Installing {
  readonly mode: InstallMode;
  readonly startedAt: number;
}

export function timedUpdater(
  engine: UpdaterEngine,
  { sentry, sleeps, now, appVersion }: UpdateMetricsOptions,
): TimedUpdater {
  let fetching: Fetching | undefined;
  let installing: Installing | undefined;

  const record = (
    metric: UpdateMetric,
    startedAt: number,
    outcome: UpdateOutcome,
    mode?: InstallMode,
  ) => {
    const endedAt = now();

    if (sleeps.sleptWithin({ startedAt, endedAt })) return;
    sentry.metrics.distribution(metric, endedAt - startedAt, {
      unit: "millisecond",
      attributes: {
        "update.outcome": outcome,
        ...(mode === undefined ? undefined : { "update.install_mode": mode }),
        "app.version": appVersion,
        "os.arch": process.arch,
      },
    });
  };

  const begin = (metric: Fetching["metric"]) => {
    fetching = { metric, startedAt: now(), progressed: false };
  };

  const settle = (metric: Fetching["metric"], outcome: UpdateOutcome) => {
    if (fetching?.metric !== metric) return;
    const { startedAt } = fetching;
    fetching = undefined;
    record(metric, startedAt, outcome);
  };

  const settleInstall = (outcome: UpdateOutcome) => {
    if (installing === undefined) return;
    const { startedAt, mode } = installing;
    installing = undefined;
    record(UPDATE_METRIC.INSTALL, startedAt, outcome, mode);
  };

  const fail = (message: string) => {
    const outcome = isNetworkErrorMessage(message)
      ? UPDATE_OUTCOME.UNREACHABLE
      : UPDATE_OUTCOME.FAILED;

    if (installing !== undefined) settleInstall(outcome);
    else if (fetching !== undefined) settle(fetching.metric, outcome);
  };

  return {
    engine: {
      ...engine,
      wire: (events) =>
        engine.wire({
          ...events,
          onAvailable: (version) => {
            settle(UPDATE_METRIC.CHECK, UPDATE_OUTCOME.AVAILABLE);
            begin(UPDATE_METRIC.DOWNLOAD);
            events.onAvailable(version);
          },
          onNotAvailable: () => {
            settle(UPDATE_METRIC.CHECK, UPDATE_OUTCOME.UP_TO_DATE);
            events.onNotAvailable();
          },
          onProgress: (progress) => {
            if (fetching !== undefined) fetching.progressed = true;
            events.onProgress(progress);
          },
          onDownloaded: (version) => {
            settle(
              UPDATE_METRIC.DOWNLOAD,
              fetching?.progressed === true ? UPDATE_OUTCOME.DOWNLOADED : UPDATE_OUTCOME.CACHED,
            );
            events.onDownloaded(version);
          },
          onError: (message) => {
            fail(message);
            events.onError(message);
          },
        }),
      checkForUpdates: () => {
        begin(UPDATE_METRIC.CHECK);

        return engine.checkForUpdates();
      },
    },
    handOff: ({ mode, beforeRestart, install }) => {
      const startedAt = now();
      installing = { mode, startedAt };

      const sent = beforeRestart().finally(() => {
        record(UPDATE_METRIC.INSTALL, startedAt, UPDATE_OUTCOME.HANDED_OFF, mode);

        return sentry.flush(QUIT_FLUSH_MS);
      });

      return sent.finally(install);
    },
    stalled: async () => {
      settleInstall(UPDATE_OUTCOME.STALLED);
      await sentry.flush(QUIT_FLUSH_MS);
    },
  };
}
