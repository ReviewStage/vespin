import { reportsOnceStarted } from "@repo/features/sentry-early-reports";
import type { ShownFailureSent } from "@repo/features/shown-failure";
import { type SentryMetrics, sentryMetricsOnceStarted } from "@repo/host/sentry-telemetry";
import type { ShownFailureReporter } from "@repo/panel/failure-report";
import type { PanelSpanRecorder } from "@repo/panel/panel-spans";
import { queryClient } from "@repo/panel/query-client";
import type { SendTracer } from "@repo/panel/send-traces";

export const BLANK_WINDOW = { FIRST_READ: "first_read", RENDER: "render" } as const;

export type BlankWindow = (typeof BLANK_WINDOW)[keyof typeof BLANK_WINDOW];

export interface DesktopSentry {
  readonly reportBlankWindow: (error: Error, why: BlankWindow) => void;
  readonly recordSpan: PanelSpanRecorder;
  readonly traceSend: SendTracer;
  readonly reportShownFailure: ShownFailureReporter;
  readonly metrics: SentryMetrics;
}

export interface DesktopSentryReports extends DesktopSentry {
  readonly load: () => void;
  readonly settled: Promise<void>;
}

const EARLY_REPORTS_KEPT = 20;

async function loadedSentry(): Promise<DesktopSentry | undefined> {
  try {
    const { initDesktopSentry } = await import("./desktop-sentry-sdk");

    return initDesktopSentry(queryClient);
  } catch (error) {
    console.warn("Sentry's SDK could not load; this window reports nothing.", error);

    return undefined;
  }
}

export function startDesktopSentry(): DesktopSentryReports {
  const asked = Promise.withResolvers<void>();
  let standing: DesktopSentry | undefined;

  const started = asked.promise.then(loadedSentry).then((sentry) => {
    standing = sentry;

    return sentry;
  });

  const { say, settled } = reportsOnceStarted(started, EARLY_REPORTS_KEPT);

  return {
    reportBlankWindow: (error, why) => {
      say((sentry) => sentry.reportBlankWindow(error, why));
    },
    recordSpan: (span) => {
      say((sentry) => sentry.recordSpan(span));
    },
    traceSend: (name, send) =>
      standing === undefined ? send(undefined) : standing.traceSend(name, send),
    reportShownFailure: (report) => {
      let sent: ShownFailureSent | undefined;
      say((sentry) => {
        sent = sentry.reportShownFailure(report);
      });

      return sent;
    },
    metrics: sentryMetricsOnceStarted(started.then((sentry) => sentry?.metrics)),
    load: () => asked.resolve(),
    settled,
  };
}
