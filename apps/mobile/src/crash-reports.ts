import { RENEWAL_REFUSED } from "@repo/credentials";
import type { AccountProvider } from "@repo/credentials/snapshot";
import type {
  ProductPushStep,
  ProductSwitchOutcome,
  ProductUpdateGateStep,
} from "@repo/features/analytics";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { logNamingAccount, sentryUser } from "@repo/features/sentry-account";
import {
  eventWithoutAccessTokens,
  requestWithoutSecrets,
  transactionWithoutAccessTokens,
  withoutAccessTokens,
} from "@repo/features/sentry-breadcrumbs";
import { sentryReporterLayer } from "@repo/features/sentry-reporting";
import { tracedServiceRequests } from "@repo/features/sentry-requests";
import { tapWithoutWords, transactionWithoutRouteKeys } from "@repo/features/sentry-screens";
import { SENTRY_SURFACE_SPAN } from "@repo/features/sentry-tracing";
import { settledPushTelemetry } from "@repo/features/settled-push-task";
import { type ShownFailureReport, sendShownFailure } from "@repo/features/shown-failure";
import type { SurfaceOpenAttributes } from "@repo/features/surface-open";
import type { SwitchEnd } from "@repo/features/switch-watch";
import type { SignInFailure } from "@repo/features/words";
import { sentryReportingEnabled } from "@repo/host";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccountId, selectAppSettingsView } from "@repo/host/app-state-reads";
import { SENTRY_ENVIRONMENT, type SentryEnvironment } from "@repo/host/sentry-environment";
import { sentryTelemetry, sentryTelemetryLayer } from "@repo/host/sentry-telemetry";
import { SqliteReports } from "@repo/host/storage-telemetry";
import type { SyncTelemetrySink } from "@repo/sync";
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
  getRootSpan,
  init,
  logger,
  metrics,
  nativeCrash,
  type ReactNativeClient,
  reactNativeTracingIntegration,
  type Span,
  setContext,
  setTag,
  setUser,
  spanToJSON,
  startInactiveSpan,
  withTouchEventBoundary,
} from "@sentry/react-native";
import { Layer, Option, Schema } from "effect";
import Constants from "expo-constants";
import { type ComponentType, useEffect } from "react";
import { AppState } from "react-native";
import type { AppStateCrumb } from "./app-state-crumbs.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { type DroppedOpen, droppedOpenCrumb } from "./dropped-opens.js";
import type { DroppedPushCrumb } from "./dropped-pushes.js";
import type { KeychainOperation } from "./host/keychain-step.js";
import {
  LAUNCH_SENTRY_TEST,
  launchFixtureProfile,
  launchSentryTest,
} from "./host/launch-arguments.js";
import type { RelayStep } from "./host/relay-socket.js";
import { SERVICE_ORIGIN } from "./host/service-origin.js";
import { sqliteReporting } from "./host/sqlite-reports.js";
import type { SqliteTiming, SqliteTold } from "./host/sqlite-timing.js";
import { useAppState } from "./host/use-app-state.js";
import { APP_BUILD, INSTALLED_BUILD_NUMBER, OTA_UPDATE_ID } from "./installed-build.js";
import { launchStages, launchStartedAt } from "./launch-phases.js";
import { type LaunchTimes, type LaunchTraceEnd, launchTraceMarks } from "./launch-trace.js";
import type { NetworkContext } from "./network-context.js";
import type { NetworkCrumb } from "./network-transitions.js";
import type { NotificationServiceCrumb } from "./notification-service-runs.js";
import type { PermissionStep } from "./permission-funnel.js";
import { pictureLossReporter } from "./picture-losses.js";
import { playbackReporter } from "./playback-reports.js";
import type { PowerContext } from "./power-context.js";
import type { PushOpenEnd } from "./push-open.js";
import type { PushFailure } from "./push-step.js";
import { RESUME_OUTCOME, type ResumeEnd } from "./resume-trace.js";
import { sentryStart } from "./sentry-start.js";
import { SURFACE_OPEN_STATUS, type SurfaceOpenStatus } from "./surface-open-span.js";

const SentryBuildSchema = Schema.Struct({ dsn: Schema.String, released: Schema.Boolean });

type SentryBuild = typeof SentryBuildSchema.Type;

const NO_SENTRY_BUILD: SentryBuild = { dsn: "", released: false };

const MEMORY_CONTEXT = "memory_footprint";

const MOUNTED_SCREENS_CONTEXT = "mounted_screens";

const MECHANISM = {
  SCREEN: { type: "auto.expo_router.error_boundary", handled: false },
  HOST: { type: "auto.ios.host_start", handled: false },
  SIGN_IN: { type: "auto.ios.sign_in", handled: true },
  RENEWAL: { type: "auto.ios.renewal", handled: true },
  SQLITE: { type: "auto.ios.sqlite", handled: true },
  REPLAY: { type: "auto.ios.session_replay", handled: true },
  PUSH: { type: "auto.ios.push_device", handled: true },
  NOTIFICATION_PERMISSION: { type: "auto.ios.notification_permission", handled: true },
  KEYCHAIN: { type: "auto.ios.keychain", handled: true },
} as const;

export const SIGN_IN_END = { CLOSED: "closed" } as const;

type SignInEnd = (typeof SIGN_IN_END)[keyof typeof SIGN_IN_END] | SignInFailure;

const TRACED_REQUESTS = tracedServiceRequests(SERVICE_ORIGIN);

const tracing = reactNativeTracingIntegration({
  traceFetch: true,
  traceXHR: true,
  shouldCreateSpanForRequest: (url) => TRACED_REQUESTS.test(url),
});

const REPLACED_INTEGRATION = { TRACING: "ReactNativeTracing", SCREENS: "ExpoRouter" } as const;

const UNREGISTERED = "AppRegistry";

const TAP_OP = "ui.action.touch";

const TAP_FRAME = { op: "ui.action.touch.frame", name: "First frame after the tap" } as const;

const LAUNCH_PHASE_OP = "app.start.phase";

const LAUNCH_STAGE_OP = "app.start.stage";

const SURFACE_OPEN_OP = "ui.surface";

const RESUME = { op: "app.resume", name: "Foreground resume" } as const;

const RESUME_ACTIVE = { op: "app.resume.phase", name: "active" } as const;

const RESUME_ATTRIBUTE = {
  OUTCOME: "resume.outcome",
  AWAY_SECONDS: "resume.away_seconds",
  SCREEN: "resume.screen",
  SURFACE: "resume.surface",
} as const;

const PUSH_OPEN = { op: "app.push_open", name: "Notification tap to screen" } as const;

const PUSH_OPEN_ATTRIBUTE = {
  KIND: "push.kind",
  LAUNCH: "push.launch",
  ACTION: "push.action",
} as const;

const SPAN_STATUS_CODE = { OK: 1, ERROR: 2 } as const;

const SWITCH_OP = "ui.switch";

const SWITCH_STATUS = {
  ok: { code: SPAN_STATUS_CODE.OK },
  canceled: { code: SPAN_STATUS_CODE.ERROR, message: "cancelled" },
  failed: { code: SPAN_STATUS_CODE.ERROR, message: "internal_error" },
} as const satisfies Record<ProductSwitchOutcome, Parameters<Span["setStatus"]>[0]>;

const RESUME_STATUS = {
  [RESUME_OUTCOME.BACKGROUNDED]: SURFACE_OPEN_STATUS.CANCELED,
  [RESUME_OUTCOME.TIMED_OUT]: SURFACE_OPEN_STATUS.DEADLINE_EXCEEDED,
} as const;

const LAUNCH_LONG_TASK = {
  op: "app.start.long_task",
  name: "Long task before the screens",
} as const;

const LAUNCH_END_ATTRIBUTE = "launch.end";

const SQLITE_OP = "db.query";

const PROFILES_SAMPLE_RATE = { LAUNCH: 1, AFTER_LAUNCH: 0.1 } as const;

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

const reportable = sentryReportingEnabled(launchFixtureProfile() === undefined, sentryBuild().dsn);

let standing = reportable && crashReportsModule.sharesUsageData();

let namedAccountId: string | undefined;

const sentry = sentryStart(
  { init, setTag, setUser },
  { buildNumber: INSTALLED_BUILD_NUMBER, otaUpdateId: OTA_UPDATE_ID },
);

function releaseOptions(): Pick<NonNullable<Parameters<typeof init>[0]>, "release" | "dist"> {
  if (OTA_UPDATE_ID !== undefined) return { dist: OTA_UPDATE_ID };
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
    enableMetricKit: true,
    beforeBreadcrumb: (breadcrumb) => {
      const request = requestWithoutSecrets(breadcrumb);
      const kept = request && withoutAccessTokens(request);

      return kept && tapWithoutWords(kept);
    },
    beforeSend: eventWithoutAccessTokens,
    beforeSendLog: (log) => logNamingAccount(log, namedAccountId),
    beforeSendTransaction: (transaction) =>
      transactionWithoutAccessTokens(transactionWithoutRouteKeys(transaction)),
    tracesSampleRate: 1,
    profilesSampleRate: launch ? PROFILES_SAMPLE_RATE.LAUNCH : PROFILES_SAMPLE_RATE.AFTER_LAUNCH,
    enableUserInteractionTracing: true,
    integrations: (defaults) => [
      ...defaults.flatMap((integration) => {
        if (integration.name === REPLACED_INTEGRATION.TRACING) return [tracing];

        return integration.name === REPLACED_INTEGRATION.SCREENS ||
          integration.name === UNREGISTERED
          ? []
          : [integration];
      }),
      { name: "TapNames", setup: (client) => client.on("spanStart", nameTap) },
    ],
    tracePropagationTargets: [TRACED_REQUESTS],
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

  if (options) options.profilesSampleRate = PROFILES_SAMPLE_RATE.AFTER_LAUNCH;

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
  sentry.atLaunch(sentryOptions(standing, true));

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
    sentry.onOptIn(sentryOptions(true, false), () => namedAccountId);
    traceScreens();
  } else void close();
}

export function tagNetwork(context: NetworkContext): void {
  sentry.tagNetwork(context);
}

export function tagPower(context: PowerContext): void {
  sentry.tagPower(context);
}

const selectUsageData = (state: AppStateSnapshot) => selectAppSettingsView(state)?.usageData;

export function useCrashReports(): void {
  const shares = useAppState(selectUsageData);

  useEffect(() => {
    if (shares !== undefined) shareCrashReports(shares);
  }, [shares]);
}

export function useCrashReportAccount(): void {
  const accountId = useAppState(selectAccountId);

  useEffect(() => {
    namedAccountId = accountId;
    setUser(sentryUser(accountId));
  }, [accountId]);
}

export function finishLaunchTrace(
  end: LaunchTraceEnd,
  times?: LaunchTimes,
  heldBeforeScreens: readonly { readonly from: number; readonly to: number }[] = [],
): void {
  const extension = getExtendedAppStartSpan();

  if (!extension.isRecording()) return;
  getRootSpan(extension).setAttribute(LAUNCH_END_ATTRIBUTE, end);
  const startedAt = launchStartedAt();

  if (startedAt !== undefined && times !== undefined) {
    for (const { name, ms } of launchTraceMarks(end, times)) {
      startInactiveSpan({
        parentSpan: extension,
        op: LAUNCH_PHASE_OP,
        name,
        startTime: startedAt / 1000,
      }).end((startedAt + ms) / 1000);
    }

    for (const { name, from, to } of launchStages(crashReportsModule)) {
      startInactiveSpan({
        parentSpan: extension,
        op: LAUNCH_STAGE_OP,
        name,
        startTime: (startedAt + from) / 1000,
      }).end((startedAt + to) / 1000);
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
  status: SurfaceOpenStatus,
): void {
  const span = startInactiveSpan({
    name: SENTRY_SURFACE_SPAN.OPEN,
    op: SURFACE_OPEN_OP,
    startTime: startedAt / 1000,
    parentSpan: null,
    forceTransaction: true,
    attributes: { ...attributes },
  });

  span.setStatus(
    status === SURFACE_OPEN_STATUS.OK
      ? { code: SPAN_STATUS_CODE.OK }
      : { code: SPAN_STATUS_CODE.ERROR, message: status },
  );
  span.end(endedAt / 1000);
}

export function recordPushOpen({
  kind,
  launch,
  action,
  startedAt,
  endedAt,
  status,
}: PushOpenEnd): void {
  const span = startInactiveSpan({
    ...PUSH_OPEN,
    startTime: startedAt / 1000,
    parentSpan: null,
    forceTransaction: true,
    attributes: {
      [PUSH_OPEN_ATTRIBUTE.KIND]: kind,
      [PUSH_OPEN_ATTRIBUTE.LAUNCH]: launch,
      [PUSH_OPEN_ATTRIBUTE.ACTION]: action,
    },
  });

  span.setStatus(
    status === SURFACE_OPEN_STATUS.OK
      ? { code: SPAN_STATUS_CODE.OK }
      : { code: SPAN_STATUS_CODE.ERROR, message: status },
  );
  span.end(endedAt / 1000);
}

export function recordSwitch({ startedAt, endedAt, properties }: SwitchEnd): void {
  const span = startInactiveSpan({
    name: `${properties.switch_kind}.switch`,
    op: SWITCH_OP,
    startTime: startedAt / 1000,
    parentSpan: null,
    forceTransaction: true,
    attributes: { ...properties },
  });

  span.setStatus(SWITCH_STATUS[properties.switch_outcome]);
  span.end(endedAt / 1000);
}

export function recordResume({
  startedAt,
  activeAt,
  endedAt,
  outcome,
  awaySeconds,
  place,
}: ResumeEnd): void {
  const span = startInactiveSpan({
    ...RESUME,
    startTime: startedAt / 1000,
    parentSpan: null,
    forceTransaction: true,
    attributes: {
      [RESUME_ATTRIBUTE.OUTCOME]: outcome,
      [RESUME_ATTRIBUTE.AWAY_SECONDS]: awaySeconds,
      [RESUME_ATTRIBUTE.SCREEN]: place.screen,
      [RESUME_ATTRIBUTE.SURFACE]: place.surface,
    },
  });

  startInactiveSpan({ ...RESUME_ACTIVE, parentSpan: span, startTime: startedAt / 1000 }).end(
    activeAt / 1000,
  );
  span.setStatus(
    outcome === RESUME_OUTCOME.SETTLED
      ? { code: SPAN_STATUS_CODE.OK }
      : { code: SPAN_STATUS_CODE.ERROR, message: RESUME_STATUS[outcome] },
  );
  span.end(endedAt / 1000);
}

export function keepFootprint(megabytes: number): void {
  setContext(MEMORY_CONTEXT, { phys_footprint_mb: Math.round(megabytes) });
}

export function keepMountedScreens(screens: number): void {
  setContext(MOUNTED_SCREENS_CONTEXT, { screens, ...APP_BUILD });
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

export function reportReplayFailure(cause: unknown): void {
  captureException(cause, { mechanism: MECHANISM.REPLAY });
}

export function reportPushFailure(
  step: ProductPushStep,
  { error, code, level }: PushFailure,
): void {
  captureException(error, {
    mechanism: MECHANISM.PUSH,
    captureContext: {
      level,
      fingerprint: ["ios.push_device", step, code],
      tags: { push_step: step, push_failure: code },
    },
  });
}

export function reportPermissionFailure(
  step: PermissionStep,
  { error, code, level }: PushFailure,
): void {
  captureException(error, {
    mechanism: MECHANISM.NOTIFICATION_PERMISSION,
    captureContext: {
      level,
      fingerprint: ["ios.notification_permission", step, code],
      tags: { permission_step: step, permission_failure: code },
    },
  });
}

export function reportKeychainFailure(operation: KeychainOperation, code: string): void {
  captureException(new Error(`The Keychain ${operation} failed: ${code}`), {
    mechanism: MECHANISM.KEYCHAIN,
    captureContext: {
      level: "error",
      fingerprint: ["ios.keychain", operation, code],
      tags: {
        keychain_operation: operation,
        keychain_failure: code,
        app_state: AppState.currentState,
      },
    },
  });
}

export function keepUpdateGateStep(step: ProductUpdateGateStep): void {
  addBreadcrumb({ category: "update_gate", level: "info", message: step });
}

export function keepDroppedOpen(dropped: DroppedOpen): void {
  addBreadcrumb(droppedOpenCrumb(dropped));
}

export function keepDroppedPushCrumb(crumb: DroppedPushCrumb): void {
  addBreadcrumb(crumb);
}

export function keepNotificationServiceCrumb(crumb: NotificationServiceCrumb): void {
  addBreadcrumb(crumb);
}

export function keepNetworkCrumb(crumb: NetworkCrumb): void {
  addBreadcrumb(crumb);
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

export function keepRelayStep({ step, expected, data }: RelayStep): void {
  addBreadcrumb({
    category: "relay.socket",
    level: expected ? "info" : "warning",
    message: step,
    data: { ...data, app_state: AppState.currentState },
  });
}

export function keepAppStateCrumb(crumb: AppStateCrumb): void {
  addBreadcrumb(crumb);
}

export function keepMemoryWarning(): void {
  addBreadcrumb({
    category: "app.memory_warning",
    level: "warning",
    message: "iOS sent a memory warning",
  });
}

function keepSlowSqlite({ statement, mode, ms, code }: SqliteTiming): void {
  const endedAt = Date.now();
  const data = { mode, duration_ms: ms, ...(code === undefined ? undefined : { code }) };

  addBreadcrumb({ category: "sqlite.slow", level: "warning", message: statement, data });
  startInactiveSpan({
    name: statement,
    op: SQLITE_OP,
    startTime: (endedAt - ms) / 1000,
    onlyIfParent: true,
    attributes: { "db.system.name": "sqlite", ...data },
  }).end(endedAt / 1000);
}

function reportBusySqlite({ statement, mode, ms, code }: SqliteTiming): void {
  captureException(new Error(`SQLite was busy: ${statement}`), {
    mechanism: MECHANISM.SQLITE,
    captureContext: {
      level: "warning",
      fingerprint: ["ios.sqlite_busy", statement],
      tags: { sqlite_statement: statement, sqlite_mode: mode },
      extra: { duration_ms: ms, code },
    },
  });
}

const sqliteReports = sqliteReporting({ addBreadcrumb, captureException });

export const sqliteTold: SqliteTold = {
  slow: keepSlowSqlite,
  busy: reportBusySqlite,
  disk: sqliteReports.disk,
};

export function traceShownFailure(report: ShownFailureReport): void {
  sendShownFailure({ captureException, logger, getActiveSpan, getCurrentScope }, report);
}

export const reportPictureLoss = pictureLossReporter({ addBreadcrumb, captureException });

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

export const reportPlayback = playbackReporter({ addBreadcrumb, captureException });

export const sentryMetrics: SyncTelemetrySink = sentryTelemetry(metrics);

export const crashReportsErrorReporting: Layer.Layer<never> = Layer.mergeAll(
  sentryReporterLayer({ captureException }),
  sentryTelemetryLayer(metrics),
  Layer.succeed(SqliteReports, sqliteReports),
);

export const settledPushReports = settledPushTelemetry(
  {
    getCurrentScope,
    metrics,
    flush: (timeout) => getClient()?.flush(timeout) ?? Promise.resolve(true),
  },
  APP_BUILD,
);

startCrashReports();
