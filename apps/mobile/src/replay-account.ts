import type PostHog from "posthog-react-native";

export type ReplayClient = Pick<
  PostHog,
  "ready" | "reset" | "optIn" | "optOut" | "getDistinctId" | "identify"
>;

export interface ReplayLaunch {
  readonly projectApiKey: string;
  readonly development: boolean;
  readonly released: boolean;
  readonly stubsServer: boolean;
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
): Promise<void> {
  await client.ready();

  if (!isLatest()) return;

  if (accountId === undefined) {
    client.reset();
    await client.optOut();

    return;
  }

  const switched = client.getDistinctId() !== accountId;

  if (switched) client.reset();

  await client.optIn();

  if (switched && isLatest()) client.identify(accountId);
}

export function replayFollower(
  client: ReplayClient,
  reportFailure: (cause: unknown) => void,
): (accountId: string | undefined) => Promise<void> {
  let following = Promise.resolve();
  let latest = 0;

  return (accountId) => {
    latest += 1;

    const generation = latest;
    const isLatest = () => generation === latest;

    following = following
      .then(() => followAccount(client, accountId, isLatest))
      .catch(reportFailure);

    return following;
  };
}
