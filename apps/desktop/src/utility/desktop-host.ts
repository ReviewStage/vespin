import { tolerateClosedStderr } from "@repo/device/node";
import { followConnections, spanWithConnection } from "@repo/features/node";
import {
  eventWithoutAccessTokens,
  SPANS_NAMING_ACCESS_TOKENS,
  spanWithoutAccessTokens,
  withoutAccessTokens,
} from "@repo/features/sentry-breadcrumbs";
import { sentryReporterLayer } from "@repo/features/sentry-reporting";
import { sentryTracesSampler, spanWithLoopStall } from "@repo/features/sentry-tracing";
import { buildCarriesDeveloperIdSigning } from "@repo/host/app-identity";
import { sentryEnvironment } from "@repo/host/sentry-environment";
import * as Sentry from "@sentry/electron/utility";
import { Layer } from "effect";
import { openDesktopHost } from "../host/desktop-host";
import type { HostFacts, HostPost } from "../host/host-contract";
import { threadScripts } from "../host/host-scripts";
import { mainLoopStalls, mainSleeps, startMainLoopStalls } from "../main/services/main-loop-stalls";
import { followAccountInReports, sentryTracer } from "../process-sentry";
import { hostStallReports } from "./host-stalls";

declare const PACKAGED_SENTRY_RELEASE: string;

function startReporting({ runMode, packaged, flavor }: HostFacts): void {
  startMainLoopStalls();

  if (!runMode.sendsNetwork) return;
  followConnections();
  Sentry.init({
    release: PACKAGED_SENTRY_RELEASE,
    environment: sentryEnvironment({
      packaged,
      developerIdSigned: buildCarriesDeveloperIdSigning(),
      flavor,
    }),
    tracesSampler: sentryTracesSampler,
    integrations: [Sentry.nativeNodeFetchIntegration({ responseHook: spanWithConnection })],
    beforeBreadcrumb: withoutAccessTokens,
    beforeSend: eventWithoutAccessTokens,
    ignoreSpans: SPANS_NAMING_ACCESS_TOKENS,
    beforeSendSpan: Sentry.withStreamedSpan((span) =>
      spanWithoutAccessTokens(spanWithLoopStall(span, mainLoopStalls.worstWithin)),
    ),
  });
}

tolerateClosedStderr();

const post = openDesktopHost((facts) => {
  startReporting(facts);

  return {
    scripts: threadScripts(facts.resourceDirectory),
    loopStalls: mainLoopStalls,
    sleeps: mainSleeps,
    tracer: sentryTracer(Sentry),
    errorReporting: facts.runMode.sendsNetwork
      ? Layer.merge(sentryReporterLayer(Sentry), hostStallReports(Sentry, facts.appVersion))
      : sentryReporterLayer(Sentry),
    followReports: (state) => followAccountInReports(Sentry, state.changes),
  };
});

process.parentPort.on("message", ({ data, ports }) => {
  if (!("kind" in data)) return;
  // SAFETY: only Electron main posts here, and what its Sentry SDK posts names no kind.
  post(data as HostPost, ports);
});
