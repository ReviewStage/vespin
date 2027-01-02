import {
  PRODUCT_PLATFORM,
  PRODUCT_RELEASE_ENVIRONMENT,
  type ProductEvent,
} from "@repo/features/analytics";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import type { PostHog, PostHogOptions, PostHogSessionReplayConfig } from "posthog-react-native";
import { type EventBuild, keptEvents } from "./kept-events.js";
import { keepFlags } from "./kept-flags.js";
import { type NetworkContext, NO_NETWORK_CONTEXT } from "./network-context.js";
import { NO_POWER_CONTEXT, type PowerContext } from "./power-context.js";

export type ReplayClient = Pick<
  PostHog,
  | "reset"
  | "optIn"
  | "optOut"
  | "getDistinctId"
  | "identify"
  | "screen"
  | "group"
  | "register"
  | "registerForSession"
  | "capture"
  | "flush"
  | "optedOut"
  | "setPersonPropertiesForFlags"
  | "resetPersonPropertiesForFlags"
>;

export interface FollowedAccount {
  readonly accountId: string;
  readonly sharing: boolean;
}

export type RunningBundle = {
  readonly ota_update_id: string | null;
  readonly ota_channel: string | null;
};

export interface ReplayFollower {
  readonly follow: (account: FollowedAccount | undefined) => Promise<void>;
  readonly enroll: (flag: string, on: boolean) => Promise<void>;
  readonly showScreen: (name: string) => Promise<void>;
  readonly showWorkspace: (workspaceId: string | undefined) => Promise<void>;
  readonly showNetwork: (context: NetworkContext) => void;
  readonly showPower: (context: PowerContext) => void;
  readonly capture: (event: ProductEvent) => void;
  readonly dropWaiting: () => void;
}

const SESSION_REPLAY_CONFIG = {
  maskAllTextInputs: true,
  maskAllImages: true,
  maskAllSandboxedViews: true,
  iOSCaptureMethod: "gpu",
  screenshotScale: 0.67,
  captureLog: false,
  captureNetworkTelemetry: false,
} as const satisfies PostHogSessionReplayConfig;

type BeforeSend = Extract<PostHogOptions["before_send"], CallableFunction>;

const LIFECYCLE_EVENT = /^Application /;

const sharedWithoutLaunchLink =
  (sharesUsage: () => boolean): BeforeSend =>
  (event) => {
    if (LIFECYCLE_EVENT.test(event.event) && !sharesUsage()) return null;

    const { url: _, ...properties } = event.properties ?? {};

    return { ...event, properties };
  };

export function replayClientOptions(sharesUsage: () => boolean) {
  return {
    host: `${LINK_ORIGIN}${POSTHOG_PROXY.PATH}`,
    defaultOptIn: false,
    captureAppLifecycleEvents: true,
    before_send: sharedWithoutLaunchLink(sharesUsage),
    disableSurveys: true,
    personProfiles: "always",
    enableSessionReplay: false,
    sessionReplayConfig: SESSION_REPLAY_CONFIG,
  } as const satisfies PostHogOptions;
}

const WORKSPACE_GROUP_TYPE = "workspace";

export interface ReplayLaunch {
  readonly projectApiKey: string;
  readonly development: boolean;
  readonly released: boolean;
  readonly stubsServer: boolean;
}

export function screenNameOf(segments: readonly string[]): string {
  return `/${segments.filter((segment) => !/^\(.*\)$/.test(segment)).join("/")}`;
}

export function recordsReplay(launch: ReplayLaunch): boolean {
  return (
    launch.projectApiKey !== "" && !launch.development && launch.released && !launch.stubsServer
  );
}

function forgetAccount(client: ReplayClient): void {
  client.reset();
  keepFlags([]);
}

async function followAccount(
  client: ReplayClient,
  account: FollowedAccount | undefined,
  bundle: RunningBundle,
  isLatest: () => boolean,
): Promise<boolean | undefined> {
  if (!isLatest()) return undefined;

  if (account === undefined) {
    forgetAccount(client);
    await client.optOut();

    return false;
  }

  const { accountId, sharing } = account;
  const switched = client.getDistinctId() !== accountId;

  if (switched) forgetAccount(client);

  await client.register(bundle);
  await (sharing ? client.optIn() : client.optOut());

  if (!isLatest()) return undefined;

  if (switched) client.identify(accountId);
  client.resetPersonPropertiesForFlags();

  return sharing;
}

export function replayFollower(
  opening: Promise<ReplayClient>,
  appVersion: string,
  bundle: RunningBundle,
  reportFailure: (cause: unknown) => void,
  sharesUsage: () => boolean,
): ReplayFollower {
  const waiting = keptEvents();
  const build: EventBuild = { app_version: appVersion, ...bundle };
  let following = Promise.resolve();
  let latest = 0;
  let optedIn: ReplayClient | undefined;
  let refused = false;
  let screen: string | undefined;
  let sentScreen: string | undefined;
  let workspace: string | undefined;
  let network = NO_NETWORK_CONTEXT;
  let power = NO_POWER_CONTEXT;

  const after = (step: (client: ReplayClient) => Promise<void>) => {
    following = following.then(async () => step(await opening)).catch(reportFailure);

    return following;
  };

  const sendScreen = async () => {
    if (optedIn === undefined || screen === undefined || screen === sentScreen) return;
    sentScreen = screen;
    await optedIn.screen(screen);
  };

  const sendWorkspace = async () => {
    if (workspace !== undefined) optedIn?.group(WORKSPACE_GROUP_TYPE, workspace);
  };

  const send = (
    client: ReplayClient,
    { name, at, properties }: ProductEvent,
    sentFrom: EventBuild & Partial<NetworkContext & PowerContext>,
  ) => {
    client.capture(
      name,
      {
        ...sentFrom,
        environment: PRODUCT_RELEASE_ENVIRONMENT,
        packaged: true,
        platform: PRODUCT_PLATFORM.IOS,
        ...properties,
      },
      { timestamp: new Date(at) },
    );
  };

  const sendWaiting = (client: ReplayClient) => {
    const events = waiting.take();

    if (events.length === 0) return;

    for (const kept of events) {
      send(client, kept.event, {
        ...kept.build,
        ...(kept.network ?? NO_NETWORK_CONTEXT),
        ...(kept.power ?? NO_POWER_CONTEXT),
      });
    }

    client.flush().catch(reportFailure);
  };

  return {
    follow: (account) => {
      latest += 1;

      const generation = latest;
      const isLatest = () => generation === latest;

      refused = account?.sharing === false;

      if (refused) waiting.clear();
      waiting.holdFor(account?.accountId);

      optedIn = undefined;
      sentScreen = undefined;

      return after(async (client) => {
        const followed = await followAccount(client, account, bundle, isLatest);

        if (followed === undefined || !isLatest()) return;
        optedIn = followed ? client : undefined;
        client.registerForSession(
          followed ? { ...network, ...power } : { ...NO_NETWORK_CONTEXT, ...NO_POWER_CONTEXT },
        );
        await sendWorkspace();

        if (followed) sendWaiting(client);
        await sendScreen();
      });
    },
    enroll: (flag, on) =>
      after(async (client) => {
        const enrollment = `$feature_enrollment/${flag}`;
        const { optedOut } = client;
        const optingIn = optedOut ? client.optIn() : undefined;
        client.capture("$feature_enrollment_update", {
          $feature_flag: flag,
          $feature_enrollment: on,
          $set: { [enrollment]: on },
        });

        if (optedOut) await Promise.all([optingIn, client.optOut()]);
        client.setPersonPropertiesForFlags({ [enrollment]: on });
      }),
    showScreen: (name) => {
      screen = name;

      return after(sendScreen);
    },
    showWorkspace: (workspaceId) => {
      workspace = workspaceId;

      return after(sendWorkspace);
    },
    showNetwork: (context) => {
      network = context;
      optedIn?.registerForSession(context);
    },
    showPower: (context) => {
      power = context;
      optedIn?.registerForSession(context);
    },
    capture: (event) => {
      if (optedIn !== undefined) send(optedIn, event, build);
      else if (!refused && sharesUsage()) waiting.add({ event, build, network, power });
    },
    dropWaiting: waiting.clear,
  };
}
