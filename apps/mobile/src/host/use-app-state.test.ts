import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { AppStateBridgeReads } from "@repo/host/app-state-reads";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { testAppState, underHost } from "../testing/host-data.js";
import { appState, followAppStateInto, useAppState } from "./use-app-state.js";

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
      requestAppState: () => Promise.resolve(testAppState({ account: signedInAs("dana") })),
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
  expect(appState.now()?.account).toEqual(signedInAs("sam"));
  following.stop();
});

it("draws a reader again only when its own answer moves, and keeps the document after it leaves", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  const write = (version: number, updateNeeded: boolean) =>
    act(async () => {
      appState.write(
        testAppState({
          version,
          network: {
            online: true,
            reachable: true,
            ...(updateNeeded ? { updateNeeded } : undefined),
          },
        }),
      );
      await new Promise((told) => setTimeout(told, 0));
    });

  await write(1, false);
  const drawn: unknown[] = [];

  const selectNetwork = (state: AppStateSnapshot) => ({
    needed: state.network.updateNeeded === true,
  });

  function Reader() {
    drawn.push(useAppState(selectNetwork));

    return null;
  }

  const page = await act(async () => create(underHost(new QueryClient(), createElement(Reader))));
  expect(drawn).toEqual([{ needed: false }]);

  await write(2, false);
  expect(drawn).toHaveLength(1);

  await write(3, true);
  expect(drawn).toEqual([{ needed: false }, { needed: true }]);

  await act(async () => page.unmount());
  await write(4, false);
  expect(drawn).toHaveLength(2);
  expect(appState.now()?.version).toBe(4);
});
