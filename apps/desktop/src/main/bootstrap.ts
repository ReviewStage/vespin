import path from "node:path";
import type { AppLinkInbox } from "@repo/features/app-links";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { type RunMode, runModeFor } from "@repo/host";
import {
  buildCarriesDeveloperIdSigning,
  resolveAppName,
  resolveInstance,
} from "@repo/host/app-identity";
import { RUN_PROFILE } from "@repo/host/app-state";
import { buildCommit } from "@repo/host/build-commit";
import type { HostReporter } from "@repo/host/effect";
import { type SentryEnvironment, sentryEnvironment } from "@repo/host/sentry-environment";
import type { MenuBarChange } from "./app-menu";
import type { DesktopConfig } from "./services/desktop-config";

export interface BootstrapApp {
  setName: (name: string) => void;
  getPath: (name: "appData") => string;
  setPath: (name: "userData" | "sessionData", directory: string) => void;
  getVersion: () => string;
  readonly isPackaged: boolean;
}

export interface BootstrapDependencies {
  app: BootstrapApp;
  argv: readonly string[];
  environment: NodeJS.ProcessEnv;
  resourceDirectory: string;
  report: HostReporter["report"];
  openExternal: (url: string) => Promise<void>;
  quit: () => void;
  showMenuBar: (change?: MenuBarChange) => void;
  appLinks: AppLinkInbox;
  endToEndBuild: boolean;
  initializeCrashReporting: (runMode: RunMode, environment: SentryEnvironment) => void;
}

const END_TO_END_HOSTNAME = "127.0.0.1";

declare const PACKAGED_FOR_E2E: boolean | undefined;

export function buildForEndToEnd(): boolean {
  try {
    // SAFETY: esbuild replaces this free identifier on every bundle build.
    return PACKAGED_FOR_E2E === true;
  } catch {
    return false;
  }
}

function argumentValue(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);

  return index >= 0 ? argv[index + 1] : undefined;
}

interface EndToEndOverrides {
  readonly accountBaseUrl?: string;
  readonly stateRoot?: string;
}

function endToEndOverrides(
  packaged: boolean,
  endToEndBuild: boolean,
  environment: NodeJS.ProcessEnv,
): EndToEndOverrides {
  if (!packaged || !endToEndBuild) return {};
  const requested = environment.APP_ACCOUNT_BASE_URL;

  const accountBaseUrl =
    requested !== undefined && URL.parse(requested)?.hostname === END_TO_END_HOSTNAME
      ? requested
      : undefined;

  return {
    ...(accountBaseUrl === undefined ? undefined : { accountBaseUrl }),
    ...(environment.APP_STATE_ROOT ? { stateRoot: environment.APP_STATE_ROOT } : undefined),
  };
}

export function bootstrapDesktop(dependencies: BootstrapDependencies): DesktopConfig {
  const { app, argv, environment } = dependencies;
  const requested = environment.APP_INSTANCE || undefined;
  const instance = resolveInstance({ packaged: app.isPackaged, requested });

  if (!app.isPackaged && requested !== undefined && instance === undefined) {
    dependencies.report(
      `APP_INSTANCE "${requested}" is not an instance name; running as the plain one`,
    );
  }

  const identity = {
    packaged: app.isPackaged,
    developerIdSigned: buildCarriesDeveloperIdSigning(),
  };

  const appName = resolveAppName({ ...identity, instance });
  app.setName(appName);
  const overrides = endToEndOverrides(app.isPackaged, dependencies.endToEndBuild, environment);
  const stateRoot = overrides.stateRoot ?? path.join(app.getPath("appData"), appName);
  app.setPath("userData", stateRoot);
  app.setPath("sessionData", stateRoot);

  const captureOutput = argumentValue(argv, "--capture-evidence");
  const fixtureName = argumentValue(argv, "--fixture");
  const captureMode = captureOutput !== undefined;
  const fixtureMode = captureMode || fixtureName !== undefined;
  const profile = argumentValue(argv, "--profile") ?? RUN_PROFILE.IDLE;
  const runMode = runModeFor({ capture: captureMode, fixture: fixtureName !== undefined });
  dependencies.initializeCrashReporting(runMode, sentryEnvironment(identity));

  const commit = buildCommit();

  const accountBaseUrl =
    (app.isPackaged ? overrides.accountBaseUrl : environment.APP_ACCOUNT_BASE_URL) ??
    `${LINK_ORIGIN}/api/auth`;

  return {
    stateRoot,
    ...(instance === undefined ? undefined : { instance }),
    runMode,
    appVersion: app.getVersion(),
    ...(commit ? { commit } : undefined),
    packaged: app.isPackaged,
    environment,
    platform: process.platform,
    resourceDirectory: dependencies.resourceDirectory,
    hostedServiceBaseUrl: accountBaseUrl.replace(/\/api\/auth\/?$/, ""),
    launch: {
      captureOutput,
      profile,
      captureMode,
      fixtureMode,
    },
    report: dependencies.report,
    openExternal: dependencies.openExternal,
    quit: dependencies.quit,
    showMenuBar: dependencies.showMenuBar,
    appLinks: dependencies.appLinks,
  };
}
