import { RENEWAL_REFUSED } from "@repo/credentials";
import { type AccountProvider, signedInAccountId } from "@repo/credentials/snapshot";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { logNamingAccount, sentryUser } from "@repo/features/sentry-account";
import { eventWithoutAccessTokens, withoutAccessTokens } from "@repo/features/sentry-breadcrumbs";
import { sentryReporterLayer } from "@repo/features/sentry-reporting";
import { tapWithoutWords, transactionWithoutRouteKeys } from "@repo/features/sentry-screens";
import { SENTRY_SURFACE_SPAN } from "@repo/features/sentry-tracing";
import { type ShownFailureReport, sendShownFailure } from "@repo/features/shown-failure";
import type { SurfaceOpenAttributes } from "@repo/features/surface-open";
import type { SignInFailure } from "@repo/features/words";
import { sentryReportingEnabled } from "@repo/host";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import { SENTRY_ENVIRONMENT, type SentryEnvironment } from "@repo/host/sentry-environment";
import {
  addBreadcrumb,
  addIntegration,
  captureException,
  close,
  expoRouterIntegration,
  extendAppStart,
  finishExtendedAppStart,
  getActiveSpan,
  getClient,
  getCurrentScope,
  getExtendedAppStartSpan,
  init,
  logger,
  mobileReplayIntegration,
  nativeCrash,
  type ReactNativeClient,
  reactNativeTracingIntegration,
  type Span,
  setTag,
  setUser,
  spanToJSON,
  startInactiveSpan,
  withTouchEventBoundary,
} from "@sentry/react-native";
import { useQuery } from "@tanstack/react-query";
import { type Layer, Option, Schema } from "effect";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { type ComponentType, useEffect } from "react";
import { AppState } from "react-native";
import { crashReportsModule } from "./crash-reports-module.js";
import { appStateQuery } from "./host/app-state-query.js";
import {
  LAUNCH_SENTRY_ARM,
  LAUNCH_SENTRY_TEST,
  launchFixtureProfile,
  launchSentryArm,
  launchSentryTest,
} from "./host/launch-arguments.js";
import { INSTALLED_BUILD_NUMBER } from "./installed-build.js";
import { LAUNCH_PHASE, launchPhaseMs, launchStartedAt, launchStood } from "./launch-phases.js";

const SentryBuildSchema = Schema.Struct({ dsn: Schema.String, released: Schema.Boolean });

type SentryBuild = typeof SentryBuildSchema.Type;

const NO_SENTRY_BUILD: SentryBuild = { dsn: "", released: false };

const BUILD_NUMBER_TAG = "build_number";

const OTA_UPDATE_TAG = "ota_update_id";

const MECHANISM = {
  SCREEN: { type: "auto.expo_router.error_boundary", handled: false },
  HOST: { type: "auto.ios.host_start", handled: false },
  SIGN_IN: { type: "auto.ios.sign_in", handled: true },
  RENEWAL: { type: "auto.ios.renewal", handled: true },
} as const;

export const SIGN_IN_END = { CLOSED: "closed" } as const;

type SignInEnd = (typeof SIGN_IN_END)[keyof typeof SIGN_IN_END] | SignInFailure;

const tracing = reactNativeTracingIntegration({ traceFetch: false, traceXHR: false });

const REPLACED_INTEGRATION = { TRACING: "ReactNativeTracing", SCREENS: "ExpoRouter" } as const;

const UNREGISTERED = "AppRegistry";

const TAP_OP = "ui.action.touch";

const TAP_FRAME = { op: "ui.action.touch.frame", name: "First frame after the tap" } as const;

const REPLAY_MASKING = { maskAllText: true, maskAllImages: true, maskAllVectors: true } as const;

const MOBILE_REPLAY = "MobileReplay";

const LAUNCH_PHASE_OP = "app.start.phase";

const SURFACE_OPEN_OP = "ui.surface";

const LAUNCH_LONG_TASK = {
  op: "app.start.long_task",
  name: "Long task before the screens",
} as const;

const LAUNCH_READY = "ready";

const LAUNCH_STOOD = "stood";

const LAUNCH_ACTIVE = "active";

const TEST_REPORT_WORDS = `A test report from ${PRODUCT_NAME}'s iOS app (-sentryTest js)`;

const decodeSentryBuild = Schema.decodeUnknownOption(SentryBuildSchema);

function environmentOf(build: SentryBuild): SentryEnvironment {
  if (__DEV__) return SENTRY_ENVIRONMENT.DEVELOPMENT;

  return build.released ? SENTRY_ENVIRONMENT.PRODUCTION : SENTRY_ENVIRONMENT.TEST;
}

function sentryBuild(): SentryBuild {
  return Option.getOrElse(
    decodeSentryBuild(Constants.expoConfig?.extra?.sentry),
    () => NO_SENTRY_BUILD,
  );
}

const SENTRY_ARM = launchSentryArm();

const ARM_REPLAYS =
  SENTRY_ARM !== LAUNCH_SENTRY_ARM.NO_REPLAY &&
  SENTRY_ARM !== LAUNCH_SENTRY_ARM.NO_REPLAY_NO_PROFILING;

const ARM_REPLAYS_SESSIONS =
  ARM_REPLAYS &&
  SENTRY_ARM !== LAUNCH_SENTRY_ARM.BUFFER_ONLY &&
  SENTRY_ARM !== LAUNCH_SENTRY_ARM.LOW_QUALITY_BUFFER_ONLY;

const ARM_LOW_QUALITY =
  SENTRY_ARM === LAUNCH_SENTRY_ARM.LOW_QUALITY ||
  SENTRY_ARM === LAUNCH_SENTRY_ARM.LOW_QUALITY_BUFFER_ONLY;

const ARM_PROFILES = SENTRY_ARM !== LAUNCH_SENTRY_ARM.NO_REPLAY_NO_PROFILING;

const reportable = sentryReportingEnabled(
  launchFixtureProfile() === undefined || SENTRY_ARM !== undefined,
  sentryBuild().dsn,
);

let standing = reportable && crashReportsModule.sharesUsageData();

let namedAccountId: string | undefined;

function otaUpdateId(): string | undefined {
  return Updates.isEnabled && !Updates.isEmbeddedLaunch
    ? (Updates.updateId ?? undefined)
    : undefined;
}

function releaseOptions(): Pick<NonNullable<Parameters<typeof init>[0]>, "release" | "dist"> {
  const updateId = otaUpdateId();

  if (updateId !== undefined) return { dist: updateId };
  const version = Constants.expoConfig?.version;
  const buildNumber = INSTALLED_BUILD_NUMBER;
  const bundleId = Constants.expoConfig?.ios?.bundleIdentifier;

  return version && buildNumber && bundleId
    ? { release: `${bundleId}@${version}+${buildNumber}`, dist: buildNumber }
    : {};
}

function sentryOptions(enabled: boolean, launch: boolean): Parameters<typeof init>[0] {
  const build = sentryBuild();

  return {
    dsn: build.dsn,
    enabled,
    environment: environmentOf(build),
    ...releaseOptions(),
    enableNetworkBreadcrumbs: false,
    beforeBreadcrumb: (breadcrumb) => {
      const kept = withoutAccessTokens(breadcrumb);

      return kept && tapWithoutWords(kept);
    },
    beforeSend: eventWithoutAccessTokens,
    beforeSendLog: (log) => logNamingAccount(log, namedAccountId),
    beforeSendTransaction: transactionWithoutRouteKeys,
    tracesSampleRate: 1,
    ...(launch && ARM_PROFILES ? { profilesSampleRate: 1 } : undefined),
    enableUserInteractionTracing: true,
    replaysSessionSampleRate: ARM_REPLAYS_SESSIONS ? 1 : 0,
    replaysOnErrorSampleRate: ARM_REPLAYS ? 1 : 0,
    ...(ARM_LOW_QUALITY ? { replaysSessionQuality: "low" as const } : undefined),
    integrations: (defaults) => [
      ...defaults.flatMap((integration) => {
        if (integration.name === REPLACED_INTEGRATION.TRACING) return [tracing];

        return integration.name === REPLACED_INTEGRATION.SCREENS ||
          integration.name === UNREGISTERED ||
          integration.name === MOBILE_REPLAY
          ? []
          : [integration];
      }),
      ...(ARM_REPLAYS ? [mobileReplayIntegration(REPLAY_MASKING)] : []),
      { name: "TapNames", setup: (client) => client.on("spanStart", nameTap) },
    ],
    tracePropagationTargets: [],
    _experiments: { enableStandaloneAppStartTracing: true },
  };
}

function nameTap(span: Span): void {
  if (spanToJSON(span).op !== TAP_OP) return;
  const screen = tracing.state.currentRoute;

  if (screen !== undefined) span.updateName(`Tap on ${screen}`);
  const frame = startInactiveSpan({ ...TAP_FRAME, parentSpan: span });

  requestAnimationFrame(() => frame.end());
}

let screensTraced = false;

function traceScreens(): void {
  const options = getClient<ReactNativeClient>()?.getOptions();

  if (options) options.profilesSampleRate = 0;

  if (screensTraced) return;
  screensTraced = true;
  addIntegration(
    expoRouterIntegration({
      enableTimeToInitialDisplay: true,
      ignoreEmptyBackNavigationTransactions: false,
    }),
  );
}

function traceScreensAfterLaunch(): void {
  const extension = getExtendedAppStartSpan();

  if (!extension.isRecording()) {
    traceScreens();

    return;
  }

  const unsubscribe = getClient()?.on("spanEnd", (ended) => {
    if (ended !== extension) return;
    unsubscribe?.();
    traceScreens();
  });
}

function startCrashReports(): void {
  const buildNumber = INSTALLED_BUILD_NUMBER;
  const updateId = otaUpdateId();

  init(sentryOptions(standing, true));

  if (SENTRY_ARM !== undefined) setTag("sentry_arm", SENTRY_ARM);

  if (updateId !== undefined) setTag(OTA_UPDATE_TAG, updateId);
  else if (buildNumber !== undefined) setTag(BUILD_NUMBER_TAG, buildNumber);

  if (standing && AppState.currentState !== "background") extendAppStart();

  if (standing) traceScreensAfterLaunch();
  const test = launchSentryTest();

  if (test === LAUNCH_SENTRY_TEST.JS) captureException(new Error(TEST_REPORT_WORDS));

  if (test === LAUNCH_SENTRY_TEST.NATIVE) nativeCrash();
}

function shareCrashReports(shares: boolean): void {
  crashReportsModule.keepSharesUsageData(shares);

  if (!reportable || shares === standing) return;
  standing = shares;

  if (shares) {
    init({ ...sentryOptions(true, false), onReady: () => setUser(sentryUser(namedAccountId)) });
    traceScreens();
  } else void close();
}

export function useCrashReports(): void {
  const { data: shares } = useQuery({
    ...appStateQuery,
    select: (state) => selectAppSettingsView(state)?.usageData,
  });

  useEffect(() => {
    if (shares !== undefined) shareCrashReports(shares);
  }, [shares]);
}

export function useCrashReportAccount(): void {
  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  useEffect(() => {
    namedAccountId = accountId;
    setUser(sentryUser(accountId));
  }, [accountId]);
}

export function finishLaunchTrace(
  readyMs: number,
  activeMs: number | undefined,
  heldBeforeScreens: readonly { readonly from: number; readonly to: number }[],
): void {
  const startedAt = launchStartedAt();
  const extension = getExtendedAppStartSpan();

  if (startedAt !== undefined) {
    const spans = [
      ...Object.values(LAUNCH_PHASE).map((phase) => ({ name: phase, ms: launchPhaseMs(phase) })),
      { name: LAUNCH_STOOD, ms: launchStood()?.ms },
      { name: LAUNCH_READY, ms: readyMs },
      { name: LAUNCH_ACTIVE, ms: activeMs },
    ];

    for (const { name, ms } of spans) {
      if (ms === undefined) continue;
      startInactiveSpan({
        parentSpan: extension,
        op: LAUNCH_PHASE_OP,
        name,
        startTime: startedAt / 1000,
      }).end((startedAt + ms) / 1000);
    }

    for (const { from, to } of heldBeforeScreens) {
      startInactiveSpan({
        ...LAUNCH_LONG_TASK,
        parentSpan: extension,
        startTime: (startedAt + from) / 1000,
      }).end((startedAt + to) / 1000);
    }
  }

  finishExtendedAppStart().catch((cause: unknown) => {
    console.error("The launch's trace could not end.", cause);
  });
}

export function recordSurfaceOpen(
  startedAt: number,
  endedAt: number,
  attributes: SurfaceOpenAttributes,
): void {
  startInactiveSpan({
    name: SENTRY_SURFACE_SPAN.OPEN,
    op: SURFACE_OPEN_OP,
    startTime: startedAt / 1000,
    parentSpan: null,
    forceTransaction: true,
    attributes: { ...attributes },
  }).end(endedAt / 1000);
}

export function withTapTraces(Root: ComponentType): ComponentType {
  return withTouchEventBoundary(Root);
}

export function useScreenFailureReport(error: Error): void {
  useEffect(() => {
    captureException(error, { mechanism: MECHANISM.SCREEN });
  }, [error]);
}

export function reportHostFailure(cause: unknown): void {
  captureException(cause, { mechanism: MECHANISM.HOST });
}

export function keepHostLine(message: string): void {
  addBreadcrumb({ category: "host", level: "warning", message });

  if (message === RENEWAL_REFUSED) {
    captureException(new Error(message), {
      mechanism: MECHANISM.RENEWAL,
      captureContext: {
        level: "error",
        fingerprint: ["ios.renewal_refused"],
        tags: { app_state: AppState.currentState },
      },
    });
  }
}

export function reportShownFailure(report: ShownFailureReport): void {
  sendShownFailure({ captureException, logger, getActiveSpan, getCurrentScope }, report);
}

export function reportSignInEnd(provider: AccountProvider, end: SignInEnd, refusal?: Error): void {
  const error = refusal ?? new Error(`A sign-in ended without an account: ${end}`);

  captureException(error, {
    mechanism: MECHANISM.SIGN_IN,
    captureContext: {
      level: end === SIGN_IN_END.CLOSED ? "info" : "error",
      fingerprint: ["ios.sign_in", end],
      tags: { sign_in_end: end, sign_in_provider: provider },
    },
  });
}

export const crashReportsErrorReporting: Layer.Layer<never> = sentryReporterLayer({
  captureException,
});

startCrashReports();
