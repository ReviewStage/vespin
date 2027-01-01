import type { ProductEvent } from "@repo/features/analytics";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import {
  type AppStateSnapshot,
  sessionReplayBootstrap,
  sharesUsageData,
} from "@repo/host/app-state";

import { Option, Schema } from "effect";
import Constants from "expo-constants";
import { useSegments } from "expo-router";
import PostHog from "posthog-react-native";
import { useEffect } from "react";
import { reportReplayFailure } from "./crash-reports.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { launchFixtureProfile, launchStubsAuthServer } from "./host/launch-arguments.js";
import { useAppState } from "./host/use-app-state.js";
import { OTA_CHANNEL, OTA_UPDATE_ID } from "./installed-build.js";
import { flagKeptOn, keepFlags } from "./kept-flags.js";
import { LAUNCH_PHASE, launchPhaseReached } from "./launch-phases.js";
import type { NetworkContext } from "./network-context.js";
import {
  type FollowedAccount,
  recordsReplay,
  replayFollower,
  SESSION_REPLAY_CONFIG,
  screenNameOf,
} from "./replay-account.js";
import { useTasksWorkspace } from "./tasks/tasks-workspace.js";

const SESSION_REPLAY_SAMPLE_RATE = {
  TESTFLIGHT: 1,
  APP_STORE: 0.1,
} as const;

const PostHogBuildSchema = Schema.Struct({
  projectApiKey: Schema.String,
  released: Schema.Boolean,
});

const OPEN_IDLE_TIMEOUT_MS = 1000;

type PostHogBuild = typeof PostHogBuildSchema.Type;

const UNRELEASED_BUILD: PostHogBuild = { projectApiKey: "", released: false };

const decodePostHogBuild = Schema.decodeUnknownOption(PostHogBuildSchema);

function recordedBuild(): PostHogBuild | undefined {
  const build = Option.getOrElse(
    decodePostHogBuild(Constants.expoConfig?.extra?.posthog),
    () => UNRELEASED_BUILD,
  );

  const records = recordsReplay({
    ...build,
    development: __DEV__,
    stubsServer: launchFixtureProfile() !== undefined || launchStubsAuthServer(),
  });

  return records ? build : undefined;
}

const recorded = recordedBuild();

let opened: PostHog | undefined;

async function openReplay(build: PostHogBuild): Promise<PostHog> {
  await launchPhaseReached(LAUNCH_PHASE.FIRST_FRAME);
  await new Promise<void>((resolve) => {
    requestIdleCallback(() => resolve(), { timeout: OPEN_IDLE_TIMEOUT_MS });
  });

  const client = new PostHog(build.projectApiKey, {
    host: `${LINK_ORIGIN}${POSTHOG_PROXY.PATH}`,
    defaultOptIn: false,
    captureAppLifecycleEvents: false,
    disableSurveys: true,
    personProfiles: "always",
    enableSessionReplay: true,
    sessionReplayConfig: {
      ...SESSION_REPLAY_CONFIG,
      sampleRate: crashReportsModule.installedFromTestFlight()
        ? SESSION_REPLAY_SAMPLE_RATE.TESTFLIGHT
        : SESSION_REPLAY_SAMPLE_RATE.APP_STORE,
    },
  });

  client.onFeatureFlags(({ flags }) => keepFlags(flags));
  await client.ready();
  opened = client;

  return client;
}

export const replay = recorded === undefined ? undefined : openReplay(recorded);

export function flagOnAtLaunch(flag: string): boolean {
  return recorded !== undefined && flagKeptOn(flag);
}

export function flagOnNow(flag: string): boolean {
  return opened === undefined
    ? flagOnAtLaunch(flag)
    : opened.isFeatureEnabled(flag, { sendFeatureFlagEvent: false }) === true;
}

function followedAccount(state: AppStateSnapshot): FollowedAccount | undefined {
  const { flags, permitted, accountId } = sessionReplayBootstrap(state, sharesUsageData(state));

  return flags && accountId !== undefined ? { accountId, sharing: permitted } : undefined;
}

const selectRead = (_state: AppStateSnapshot) => true;

const UNVERSIONED = "0.0.0";

const follower =
  replay === undefined
    ? undefined
    : replayFollower(
        replay,
        Constants.expoConfig?.version ?? UNVERSIONED,
        { ota_update_id: OTA_UPDATE_ID ?? null, ota_channel: OTA_CHANNEL ?? null },
        reportReplayFailure,
        () => crashReportsModule.sharesUsageData(),
      );

export function captureAppEvent(event: ProductEvent): void {
  follower?.capture(event);
}

export function showNetwork(context: NetworkContext): void {
  follower?.showNetwork(context);
}

export function enrollInFeature(flag: string, on: boolean): void {
  void follower?.enroll(flag, on);
}

export function SessionReplayKeeper(): null {
  const account = useAppState(followedAccount);
  const stateRead = useAppState(selectRead);
  const sharing = useAppState(sharesUsageData);
  const workspaceId = useTasksWorkspace()?.id;
  const screen = screenNameOf(useSegments());

  useEffect(() => {
    if (sharing === false) follower?.dropWaiting();
  }, [sharing]);

  useEffect(() => {
    if (follower !== undefined && stateRead === true) void follower.follow(account);
  }, [account, stateRead]);

  useEffect(() => {
    if (follower !== undefined) void follower.showWorkspace(workspaceId);
  }, [workspaceId]);

  useEffect(() => {
    if (follower !== undefined) void follower.showScreen(screen);
  }, [screen]);

  return null;
}
