import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import {
  type AppStateSnapshot,
  sessionReplayBootstrap,
  sharesUsageData,
} from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import Constants from "expo-constants";
import PostHog, { type PostHogSessionReplayConfig } from "posthog-react-native";
import { useEffect } from "react";
import { reportReplayFailure } from "./crash-reports.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { appStateQuery } from "./host/app-state-query.js";
import { launchFixtureProfile } from "./host/launch-arguments.js";
import { replayFollower } from "./replay-account.js";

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

const PostHogBuildSchema = Schema.Struct({ projectApiKey: Schema.String });

const decodePostHogBuild = Schema.decodeUnknownOption(PostHogBuildSchema);

function projectApiKey(): string {
  return Option.match(decodePostHogBuild(Constants.expoConfig?.extra?.posthog), {
    onNone: () => "",
    onSome: (build) => build.projectApiKey,
  });
}

function replayClient(): PostHog | undefined {
  const key = projectApiKey();

  if (key === "" || launchFixtureProfile() !== undefined) return undefined;

  return new PostHog(key, {
    host: POSTHOG_PROXY.INGEST_ORIGIN,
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

const followReplay = replay === undefined ? undefined : replayFollower(replay, reportReplayFailure);

export function useSessionReplay(): void {
  const { data: accountId, isSuccess } = useQuery({ ...appStateQuery, select: recordedAccount });

  useEffect(() => {
    if (followReplay !== undefined && isSuccess) void followReplay(accountId);
  }, [accountId, isSuccess]);
}
