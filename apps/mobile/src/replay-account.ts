import {
  PRODUCT_PLATFORM,
  PRODUCT_RELEASE_ENVIRONMENT,
  type ProductEvent,
} from "@repo/features/analytics";
import type { PostHog, PostHogSessionReplayConfig } from "posthog-react-native";
import { keepFlags } from "./kept-flags.js";
import { type NetworkContext, NO_NETWORK_CONTEXT } from "./network-context.js";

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
  readonly showNetwork: (context: NetworkContext) => Promise<void>;
  readonly capture: (event: ProductEvent) => void;
  readonly dropWaiting: () => void;
}

export const SESSION_REPLAY_CONFIG = {
  maskAllTextInputs: true,
  maskAllImages: true,
  maskAllSandboxedViews: true,
  iOSCaptureMethod: "gpu",
  screenshotScale: 0.67,
  captureLog: false,
  captureNetworkTelemetry: false,
} as const satisfies PostHogSessionReplayConfig;

const WORKSPACE_GROUP_TYPE = "workspace";

const WAITING_EVENTS_MOST = 200;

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
): ReplayFollower {
  let following = Promise.resolve();
  let latest = 0;
  let optedIn: ReplayClient | undefined;
  let refused = false;
  let screen: string | undefined;
  let sentScreen: string | undefined;
  let workspace: string | undefined;
  let network = NO_NETWORK_CONTEXT;
  let waiting: ProductEvent[] = [];
  let waitingUnder: string | undefined;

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

  const sendNetwork = async () => {
    optedIn?.registerForSession(network);
  };

  const send = (client: ReplayClient, { name, at, properties }: ProductEvent) => {
    client.capture(
      name,
      {
        app_version: appVersion,
        environment: PRODUCT_RELEASE_ENVIRONMENT,
        packaged: true,
        platform: PRODUCT_PLATFORM.IOS,
        ...properties,
      },
      { timestamp: new Date(at) },
    );
  };

  return {
    follow: (account) => {
      latest += 1;

      const accountId = account?.accountId;

      const generation = latest;
      const isLatest = () => generation === latest;

      refused = account?.sharing === false;

      if (refused || (waitingUnder !== undefined && waitingUnder !== accountId)) waiting = [];

      waitingUnder = accountId;
      optedIn = undefined;
      sentScreen = undefined;

      return after(async (client) => {
        const followed = await followAccount(client, account, bundle, isLatest);

        if (followed === undefined || !isLatest()) return;
        optedIn = followed ? client : undefined;
        client.registerForSession(followed ? network : NO_NETWORK_CONTEXT);
        await sendWorkspace();

        if (followed) for (const event of waiting.splice(0)) send(client, event);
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

      return after(sendNetwork);
    },
    capture: (event) => {
      if (optedIn !== undefined) send(optedIn, event);
      else if (!refused && waiting.length < WAITING_EVENTS_MOST) waiting.push(event);
    },
    dropWaiting: () => {
      waiting = [];
    },
  };
}
