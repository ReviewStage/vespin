import { type EarlyReports, reportsOnceStarted } from "@repo/features/sentry-early-reports";
import { type SentryCapture, sentryReporterLayer } from "@repo/features/sentry-reporting";
import type { ShownFailureSent } from "@repo/features/shown-failure";
import {
  type SentryMetrics,
  sentryMetricsOnceStarted,
  sentryTelemetryLayer,
} from "@repo/host/sentry-telemetry";
import type { ShownFailureReporter } from "@repo/panel/failure-report";
import type { PanelSpanRecorder } from "@repo/panel/panel-spans";
import { queryClient } from "@repo/panel/query-client";
import { earlySendTracer, type SendTracer } from "@repo/panel/send-traces";
import { IDLE_TIMEOUT_MS, whenIdle } from "@repo/panel/use-when-idle";
import { Layer } from "effect";
import { webDeployment } from "../web-deployment";
import { DEPLOYMENT_META } from "./deployment-meta";

export interface WebSentryBuild {
  readonly dsn: string;
  readonly environment: string;
  readonly release: string;
}

export interface WebSentry {
  readonly reportBlankTab: (error: Error) => void;
  readonly captureException: SentryCapture["captureException"];
  readonly reportRefusal: (directive: string, origin: string) => void;
  readonly reportShownFailure: ShownFailureReporter;
  readonly traceSend: SendTracer;
  readonly recordSpan: PanelSpanRecorder;
  readonly metrics: SentryMetrics;
}

export interface WebSentryReports extends Omit<WebSentry, "reportRefusal"> {
  readonly errorReporting: Layer.Layer<never>;
}

const EARLY_REPORTS_KEPT = 20;

const EXTENSION_SCHEME = {
  CHROME: "chrome-extension",
  FIREFOX: "moz-extension",
  SAFARI: "safari-web-extension",
} as const;

export const EXTENSION_SCHEMES: ReadonlySet<string> = new Set(Object.values(EXTENSION_SCHEME));

const REFUSAL_KEYWORD = {
  INLINE: "inline",
  EVAL: "eval",
  WASM_EVAL: "wasm-eval",
  DATA: "data",
  BLOB: "blob",
  TRUSTED_TYPES_POLICY: "trusted-types-policy",
  TRUSTED_TYPES_SINK: "trusted-types-sink",
} as const;

const REFUSAL_KEYWORDS: ReadonlySet<string> = new Set(Object.values(REFUSAL_KEYWORD));

const UNREADABLE_ADDRESS = "an unreadable address";

const UNNAMED_DEPLOYMENT = "development";

declare const WEB_SENTRY_DSN: string | undefined;

function buildDefine(read: () => string | undefined, fallback: string): string {
  try {
    return read() || fallback;
  } catch {
    return fallback;
  }
}

export function webDeploymentCommit(): string {
  return buildDefine(
    () =>
      document.querySelector(`meta[name="${DEPLOYMENT_META.COMMIT}"]`)?.getAttribute("content") ??
      undefined,
    "",
  );
}

export function webSentryBuild(): WebSentryBuild {
  return {
    dsn: buildDefine(() => WEB_SENTRY_DSN, ""),
    environment: webDeployment() || UNNAMED_DEPLOYMENT,
    release: webDeploymentCommit(),
  };
}

async function sentryLoadedWhenIdle(build: WebSentryBuild): Promise<WebSentry | undefined> {
  await new Promise<void>((resolve) => {
    whenIdle(() => resolve(), IDLE_TIMEOUT_MS.SENTRY);
  });

  try {
    const { initWebSentry } = await import("./web-sentry-sdk");

    return initWebSentry(build, queryClient);
  } catch (error) {
    console.warn("Sentry's SDK could not load; this tab reports nothing.", error);

    return undefined;
  }
}

function isExtensionAddress(address: string): boolean {
  return EXTENSION_SCHEMES.has(address.split(":", 1)[0] ?? "");
}

function refusedOrigin(blockedURI: string): string {
  if (REFUSAL_KEYWORDS.has(blockedURI)) return blockedURI;

  try {
    const { origin } = new URL(blockedURI);

    return origin === "null" ? UNREADABLE_ADDRESS : origin;
  } catch {
    return UNREADABLE_ADDRESS;
  }
}

const refusalsSaid = new Map<string, Set<string>>();

let refusalsSaidTo: EarlyReports<WebSentry>["say"] | undefined;

function listenForRefusals(say: EarlyReports<WebSentry>["say"]): void {
  const listening = refusalsSaidTo !== undefined;
  refusalsSaidTo = say;

  if (listening) return;
  document.addEventListener("securitypolicyviolation", (event) => {
    if (isExtensionAddress(event.blockedURI) || isExtensionAddress(event.sourceFile)) return;
    const directive = event.effectiveDirective;
    const origin = refusedOrigin(event.blockedURI);
    const origins = refusalsSaid.get(directive) ?? new Set<string>();

    if (origins.has(origin)) return;

    if (refusalsSaidTo?.((sentry) => sentry.reportRefusal(directive, origin))) {
      refusalsSaid.set(directive, origins.add(origin));
    }
  });
}

function watchPageGone(): () => boolean {
  let gone = false;

  window.addEventListener("pagehide", () => (gone = true), { capture: true });

  return () => gone;
}

export function startWebSentry(build: WebSentryBuild): WebSentryReports {
  let standing: WebSentry | undefined;
  const started = build.dsn ? sentryLoadedWhenIdle(build) : Promise.resolve(undefined);

  const { say } = reportsOnceStarted(
    started.then((sentry) => {
      standing = sentry;

      return sentry;
    }),
    EARLY_REPORTS_KEPT,
  );

  const metrics = sentryMetricsOnceStarted(started.then((sentry) => sentry?.metrics));

  if (build.dsn) listenForRefusals(say);
  const pageGone = watchPageGone();

  const sayFailure: typeof say = (report) => !pageGone() && say(report);

  const captureException: WebSentry["captureException"] = (error, hint) => {
    sayFailure((sentry) => sentry.captureException(error, hint));

    return "";
  };

  return {
    reportBlankTab: (error) => sayFailure((sentry) => sentry.reportBlankTab(error)),
    traceSend: (name, send) => {
      if (!build.dsn) return send(undefined);

      return (standing?.traceSend ?? earlySendTracer)(name, send);
    },
    recordSpan: (span) => {
      say((sentry) => sentry.recordSpan(span));
    },
    reportShownFailure: (report) => {
      let sent: ShownFailureSent | undefined;
      sayFailure((sentry) => {
        sent = sentry.reportShownFailure(report);
      });

      return sent;
    },
    captureException,
    metrics,
    errorReporting: Layer.merge(
      sentryReporterLayer({ captureException }),
      sentryTelemetryLayer(metrics),
    ),
  };
}
