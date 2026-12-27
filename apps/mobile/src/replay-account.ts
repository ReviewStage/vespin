import {
  PRODUCT_PLATFORM,
  PRODUCT_RELEASE_ENVIRONMENT,
  type ProductEvent,
} from "@repo/features/analytics";
import type { PostHog, PostHogSessionReplayConfig } from "posthog-react-native";

export type ReplayClient = Pick<
  PostHog,
  | "ready"
  | "reset"
  | "optIn"
  | "optOut"
  | "getDistinctId"
  | "identify"
  | "screen"
  | "group"
  | "capture"
>;

export interface ReplayFollower {
  readonly follow: (accountId: string | undefined) => Promise<void>;
  readonly showScreen: (name: string) => Promise<void>;
  readonly showWorkspace: (workspaceId: string | undefined) => Promise<void>;
  readonly capture: (event: ProductEvent) => void;
  readonly dropWaiting: () => void;
}

export const SESSION_REPLAY_CONFIG = {
  maskAllTextInputs: true,
  maskAllImages: true,
  maskAllSandboxedViews: true,
  iOSCaptureMethod: "gpu",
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

async function followAccount(
  client: ReplayClient,
  accountId: string | undefined,
  isLatest: () => boolean,
): Promise<boolean | undefined> {
  await client.ready();

  if (!isLatest()) return undefined;

  if (accountId === undefined) {
    client.reset();
    await client.optOut();

    return false;
  }

  const switched = client.getDistinctId() !== accountId;

  if (switched) client.reset();

  await client.optIn();

  if (switched && isLatest()) client.identify(accountId);

  return true;
}

export function replayFollower(
  client: ReplayClient,
  appVersion: string,
  reportFailure: (cause: unknown) => void,
): ReplayFollower {
  let following = Promise.resolve();
  let latest = 0;
  let optedIn = false;
  let screen: string | undefined;
  let sentScreen: string | undefined;
  let workspace: string | undefined;
  let waiting: ProductEvent[] = [];
  let waitingUnder: string | undefined;

  const after = (step: () => Promise<void>) => {
    following = following.then(step).catch(reportFailure);

    return following;
  };

  const sendScreen = async () => {
    if (!optedIn || screen === undefined || screen === sentScreen) return;
    sentScreen = screen;
    await client.screen(screen);
  };

  const sendWorkspace = async () => {
    if (optedIn && workspace !== undefined) client.group(WORKSPACE_GROUP_TYPE, workspace);
  };

  const send = ({ name, at, properties }: ProductEvent) => {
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
    follow: (accountId) => {
      latest += 1;

      const generation = latest;
      const isLatest = () => generation === latest;

      if (waitingUnder !== undefined && waitingUnder !== accountId) waiting = [];

      waitingUnder = accountId;
      optedIn = false;
      sentScreen = undefined;

      return after(async () => {
        const followed = await followAccount(client, accountId, isLatest);

        if (followed === undefined || !isLatest()) return;
        optedIn = followed;
        await sendWorkspace();

        if (optedIn) for (const event of waiting.splice(0)) send(event);
        await sendScreen();
      });
    },
    showScreen: (name) => {
      screen = name;

      return after(sendScreen);
    },
    showWorkspace: (workspaceId) => {
      workspace = workspaceId;

      return after(sendWorkspace);
    },
    capture: (event) => {
      if (optedIn) send(event);
      else if (waiting.length < WAITING_EVENTS_MOST) waiting.push(event);
    },
    dropWaiting: () => {
      waiting = [];
    },
  };
}
