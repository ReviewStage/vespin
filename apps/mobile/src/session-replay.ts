import type { ProductEvent } from "@repo/features/analytics";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import {
  type AppStateSnapshot,
  sessionReplayBootstrap,
  sharesUsageData,
} from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import Constants from "expo-constants";
import { useSegments } from "expo-router";
import PostHog, { type PostHogSessionReplayConfig } from "posthog-react-native";
import { useEffect } from "react";
import { reportReplayFailure } from "./crash-reports.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { appStateQuery } from "./host/app-state-query.js";
import { launchFixtureProfile, launchStubsAuthServer } from "./host/launch-arguments.js";
import { recordsReplay, replayFollower, screenNameOf } from "./replay-account.js";
import { useTasksWorkspace } from "./tasks/tasks-workspace.js";

const SESSION_REPLAY_SAMPLE_RATE = {
  TESTFLIGHT: 1,
  APP_STORE: 0.1,
} as const;

const SESSION_REPLAY_CONFIG = {
  maskAllTextInputs: true,
  maskAllImages: true,
  maskAllSandboxedViews: true,
  captureLog: false,
  captureNetworkTelemetry: false,
} as const satisfies PostHogSessionReplayConfig;

const PostHogBuildSchema = Schema.Struct({
  projectApiKey: Schema.String,
  released: Schema.Boolean,
});

type PostHogBuild = typeof PostHogBuildSchema.Type;

const UNRELEASED_BUILD: PostHogBuild = { projectApiKey: "", released: false };

const decodePostHogBuild = Schema.decodeUnknownOption(PostHogBuildSchema);

function replayClient(): PostHog | undefined {
  const build = Option.getOrElse(
    decodePostHogBuild(Constants.expoConfig?.extra?.posthog),
    () => UNRELEASED_BUILD,
  );

  const records = recordsReplay({
    ...build,
    development: __DEV__,
    stubsServer: launchFixtureProfile() !== undefined || launchStubsAuthServer(),
  });

  if (!records) return undefined;

  return new PostHog(build.projectApiKey, {
    host: `${LINK_ORIGIN}${POSTHOG_PROXY.PATH}`,
    defaultOptIn: false,
    captureAppLifecycleEvents: false,
    disableSurveys: true,
    preloadFeatureFlags: false,
    personProfiles: "always",
    enableSessionReplay: true,
    sessionReplayConfig: {
      ...SESSION_REPLAY_CONFIG,
      sampleRate: crashReportsModule.installedFromTestFlight()
        ? SESSION_REPLAY_SAMPLE_RATE.TESTFLIGHT
        : SESSION_REPLAY_SAMPLE_RATE.APP_STORE,
    },
  });
}

const replay = replayClient();

function recordedAccount(state: AppStateSnapshot): string | undefined {
  const bootstrap = sessionReplayBootstrap(state, sharesUsageData(state));

  return bootstrap.permitted ? bootstrap.accountId : undefined;
}

const UNVERSIONED = "0.0.0";

const follower =
  replay === undefined
    ? undefined
    : replayFollower(replay, Constants.expoConfig?.version ?? UNVERSIONED, reportReplayFailure);

export function captureAppEvent(event: ProductEvent): void {
  follower?.capture(event);
}

export function useSessionReplay(): void {
  const { data: accountId, isSuccess } = useQuery({ ...appStateQuery, select: recordedAccount });
  const { data: sharing } = useQuery({ ...appStateQuery, select: sharesUsageData });
  const workspaceId = useTasksWorkspace()?.id;
  const screen = screenNameOf(useSegments());

  useEffect(() => {
    if (sharing === false) follower?.dropWaiting();
  }, [sharing]);

  useEffect(() => {
    if (follower !== undefined && isSuccess) void follower.follow(accountId);
  }, [accountId, isSuccess]);

  useEffect(() => {
    if (follower !== undefined) void follower.showWorkspace(workspaceId);
  }, [workspaceId]);

  useEffect(() => {
    if (follower !== undefined) void follower.showScreen(screen);
  }, [screen]);
}
