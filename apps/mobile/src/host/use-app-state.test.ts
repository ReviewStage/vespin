import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";
import type { AppStateStore } from "@repo/host/client";
import { FIXTURE_IDS } from "@repo/host/fixture-stage";
import { QueryClient } from "@tanstack/react-query";
import { Effect } from "effect";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { testAppState, testAppStateStore, underHost } from "../testing/host-data.js";
import { appStateObserved } from "./app-state-observed.js";
import { flipMarks, stageFixture } from "./fixture-host.js";
import { appState, followAppStateInto, useAppState } from "./use-app-state.js";

const signedInAs = (id: string, name?: string): AccountSnapshot => ({
  status: ACCOUNT_STATUS.SIGNED_IN,
  id,
  email: `${id}@example.com`,
  provider: "github",
  ...(name === undefined ? undefined : { name }),
});

const observed = (state: AppStateStore) => appStateObserved(state, Effect.runFork);

const turn = () => new Promise((told) => setTimeout(told, 0));

it("lets go every read of the account that left, and keeps the host's document", async () => {
  const client = new QueryClient();
  const state = testAppStateStore({ account: signedInAs("dana") });
  const following = followAppStateInto(observed(state), client);
  const history = ["chat-versions", "agent-1"];
  client.setQueryData(history, "dana's words");

  state.update({ account: signedInAs("dana", "Dana") });
  await vi.waitFor(() => expect(appState.now()?.account).toEqual(signedInAs("dana", "Dana")));
  expect(client.getQueryData(history)).toBe("dana's words");

  state.update({ account: signedInAs("sam") });
  await vi.waitFor(() => expect(appState.now()?.account).toEqual(signedInAs("sam")));
  expect(client.getQueryData(history)).toBeUndefined();
  following.stop();
});

it("holds the store's document and task list at once, follows both as they move, and hears nothing once stopped", async () => {
  const { run } = testAppState();

  const state = testAppStateStore({
    run: { ...run, profile: RUN_PROFILE.INBOX, fixtureMode: true },
  });

  stageFixture(state, {});
  const following = followAppStateInto(observed(state), new QueryClient());
  const { tasks } = following.taskList;
  expect(appState.now()).toEqual({ ...state.snapshot(), window: { fullScreen: false } });
  await vi.waitFor(() => expect(tasks.size).toBe(state.taskList().tasks.length));
  expect(tasks.size).toBeGreaterThan(0);

  const blocked = tasks.get(FIXTURE_IDS.TASK)?.blocked === true;
  flipMarks(state);
  await vi.waitFor(() => expect(tasks.get(FIXTURE_IDS.TASK)?.blocked === true).toBe(!blocked));

  const staged = state.taskList();
  const [first, ...others] = staged.tasks;

  if (first === undefined) throw new Error("The fixture stages no task.");

  const network = { online: false, reachable: false };
  const renamed = { ...first, name: "Renamed" };
  state.update({ network }, { ...staged, tasks: [renamed, ...others.slice(1)] });

  await vi.waitFor(() => expect(tasks.get(first.id)).toMatchObject(renamed));
  expect(tasks.size).toBe(staged.tasks.length - 1);
  expect(appState.now()?.network).toBe(state.snapshot().network);

  following.stop();
  state.update({ network: { online: true, reachable: true } });
  await turn();
  expect(appState.now()).toBeUndefined();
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
