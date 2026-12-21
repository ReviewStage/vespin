import type PostHog from "posthog-react-native";

export type ReplayClient = Pick<
  PostHog,
  "ready" | "reset" | "optIn" | "optOut" | "getDistinctId" | "identify" | "screen"
>;

export interface ReplayFollower {
  readonly follow: (accountId: string | undefined) => Promise<void>;
  readonly showScreen: (name: string) => Promise<void>;
}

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
  reportFailure: (cause: unknown) => void,
): ReplayFollower {
  let following = Promise.resolve();
  let latest = 0;
  let optedIn = false;
  let permitted = false;
  let screen: string | undefined;

  const after = (step: () => Promise<void>) => {
    following = following.then(step).catch(reportFailure);

    return following;
  };

  return {
    follow: (accountId) => {
      latest += 1;

      const generation = latest;
      const isLatest = () => generation === latest;

      permitted = accountId !== undefined;

      return after(async () => {
        const followed = await followAccount(client, accountId, isLatest);

        if (followed === undefined || !isLatest()) return;
        optedIn = followed;

        if (permitted && optedIn && screen !== undefined) await client.screen(screen);
      });
    },
    showScreen: (name) => {
      screen = name;

      return after(async () => {
        if (permitted && optedIn && screen === name) await client.screen(name);
      });
    },
  };
}
