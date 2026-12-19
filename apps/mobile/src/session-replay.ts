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
import { appStateQuery } from "./host/app-state-query.js";
import { launchFixtureProfile } from "./host/launch-arguments.js";

const SESSION_REPLAY_SAMPLE_RATE = 0.1;

const SESSION_REPLAY_CONFIG = {
  maskAllTextInputs: true,
  maskAllImages: true,
  maskAllSandboxedViews: true,
  captureLog: false,
  captureNetworkTelemetry: false,
  sampleRate: SESSION_REPLAY_SAMPLE_RATE,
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
    sessionReplayConfig: SESSION_REPLAY_CONFIG,
  });
}

const replay = replayClient();

let identified: string | undefined;

function recordedAccount(state: AppStateSnapshot): string | undefined {
  const bootstrap = sessionReplayBootstrap(state, sharesUsageData(state));

  return bootstrap.permitted ? bootstrap.accountId : undefined;
}

function followReplay(posthog: PostHog, accountId: string | undefined): void {
  if (accountId === undefined) {
    if (identified !== undefined) posthog.reset();
    identified = undefined;
    void posthog.optOut();

    return;
  }

  if (identified !== undefined && identified !== accountId) posthog.reset();
  void posthog.optIn();

  if (identified === accountId) return;

  identified = accountId;
  posthog.identify(accountId);
}

export function useSessionReplay(): void {
  const { data: accountId, isSuccess } = useQuery({ ...appStateQuery, select: recordedAccount });

  useEffect(() => {
    if (replay !== undefined && isSuccess) followReplay(replay, accountId);
  }, [accountId, isSuccess]);
}
