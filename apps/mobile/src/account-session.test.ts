import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { ActPortClient } from "@repo/host/contract";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { beforeEach, expect, it, vi } from "vitest";
import {
  accountGeneration,
  followAccount,
  onAccountEnd,
  useAccountEnds,
} from "./account-session.js";
import { cachedPicture, keptMedia } from "./cached-media.js";
import { appState } from "./host/use-app-state.js";
import { sendInboxStart, startUnderWay } from "./inbox/inbox-sends.js";
import { keepPick, pickOf } from "./split-picks.js";
import { openingThread, sentBack } from "./tasks/comment-refusals.js";

function signInAs(id: string | undefined): void {
  const account =
    id === undefined
      ? { status: ACCOUNT_STATUS.SIGNED_OUT }
      : { status: ACCOUNT_STATUS.SIGNED_IN, id };

  // SAFETY: the store and the hook read only the run and the account of the document.
  appState.write({ run: { fixtureMode: false }, account } as AppStateSnapshot);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  followAccount(undefined);
});

it.each([
  ["signs out", undefined],
  ["gives way to another account", "account-b"],
])("leaves nothing of an account that %s", async (_, next) => {
  function Root() {
    useAccountEnds();

    return null;
  }

  signInAs("account-a");
  let root: ReturnType<typeof create> | undefined;
  await act(async () => {
    root = create(createElement(Root));
  });

  keepPick("/tasks", "task-1");
  openingThread("thread-1");
  await cachedPicture("agent", "picture-1", "image/png", "iVBORw0KGgo=");

  void sendInboxStart(
    // SAFETY: the write below never runs its act, so no act is read.
    { acts: {} as ActPortClient, write: () => new Promise(() => undefined), readerId: "account-a" },
    { agentId: "agent-1", workspaceId: undefined },
    { key: "key-1", taskId: null, itemId: "item-1", text: "Go", attachments: [], files: 0, at: 1 },
  );
  expect([pickOf("/tasks"), startUnderWay("item-1")]).toEqual(["task-1", true]);
  expect(keptMedia("agent", "picture-1")).toBeDefined();
  const generation = accountGeneration();

  await act(async () => {
    signInAs(next);
    await vi.waitFor(() => expect(accountGeneration()).toBe(generation + 1));
  });

  expect([pickOf("/tasks"), startUnderWay("item-1")]).toEqual([undefined, false]);
  expect(sentBack("thread-1", "/task-comment/new")).toBe(false);
  expect(keptMedia("agent", "picture-1")).toBeUndefined();

  await act(async () => root?.unmount());
});

it("clears every store when one of them throws", () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  followAccount("account-a");
  onAccountEnd(() => {
    throw new Error("refused");
  });
  const cleared = vi.fn();
  onAccountEnd(cleared);

  followAccount(undefined);
  expect(cleared).toHaveBeenCalledExactlyOnceWith("account-a");
  expect(said).toHaveBeenCalledOnce();
  said.mockRestore();
});

it("ends the account an earlier launch kept only once another signs in", async () => {
  const relaunch = async () => {
    vi.resetModules();
    const { Settings } = await import("react-native");
    Settings.set({ accountKeptFor: "account-a" });
    const session = await import("./account-session.js");
    const cleared = vi.fn();
    session.onAccountEnd(cleared);

    return { ...session, cleared };
  };

  const same = await relaunch();
  same.followAccount(undefined);
  same.followAccount("account-a");
  expect(same.cleared).not.toHaveBeenCalled();

  const other = await relaunch();
  other.followAccount("account-b");
  expect(other.cleared).toHaveBeenCalledExactlyOnceWith("account-a");
});
