import type PostHog from "posthog-react-native";

export type ReplayClient = Pick<
  PostHog,
  "ready" | "reset" | "optIn" | "optOut" | "getDistinctId" | "identify"
>;

async function followAccount(client: ReplayClient, accountId: string | undefined): Promise<void> {
  await client.ready();

  if (accountId === undefined) {
    client.reset();
    await client.optOut();

    return;
  }

  const switched = client.getDistinctId() !== accountId;

  if (switched) client.reset();

  await client.optIn();

  if (switched) client.identify(accountId);
}

export function replayFollower(
  client: ReplayClient,
  reportFailure: (cause: unknown) => void,
): (accountId: string | undefined) => Promise<void> {
  let following = Promise.resolve();

  return (accountId) => {
    following = following.then(() => followAccount(client, accountId)).catch(reportFailure);

    return following;
  };
}
