import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { AppStateBridgeReads } from "@repo/host/app-state-reads";
import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { appStateQuery, followAppStateInto } from "./app-state-query.js";

type Delivered = Parameters<Parameters<AppStateBridgeReads["onAppState"]>[0]>[0];

const signedInAs = (id: string, name?: string): AccountSnapshot => ({
  status: ACCOUNT_STATUS.SIGNED_IN,
  id,
  email: `${id}@example.com`,
  provider: "github",
  ...(name === undefined ? undefined : { name }),
});

it("lets go every read of the account that left, and keeps the host's document", async () => {
  const client = new QueryClient();
  let deliver: (delivered: Delivered) => void = () => undefined;

  const following = followAppStateInto(
    {
      requestAppState: () =>
        // SAFETY: the follow reads only the document's version and its account.
        Promise.resolve({ version: 1, account: signedInAs("dana") } as AppStateSnapshot),
      onAppState: (heard) => {
        deliver = heard;

        return () => undefined;
      },
    },
    client,
  );

  await following.written;
  const history = ["chat-versions", "agent-1"];
  client.setQueryData(history, "dana's words");

  deliver({ version: 2, entries: { account: signedInAs("dana", "Dana") } });
  expect(client.getQueryData(history)).toBe("dana's words");

  deliver({ version: 3, entries: { account: signedInAs("sam") } });
  expect(client.getQueryData(history)).toBeUndefined();
  expect(client.getQueryData(appStateQuery.queryKey)?.account).toEqual(signedInAs("sam"));
  following.stop();
});
