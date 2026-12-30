import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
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

const SIGNED_OUT: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };

function signedIn(email: string, id?: string): AccountSnapshot {
  return {
    status: ACCOUNT_STATUS.SIGNED_IN,
    ...(id === undefined ? undefined : { id }),
    email,
    provider: ACCOUNT_PROVIDER.GITHUB,
  };
}

const ADA = signedIn("ada@example.com", "account-a");

const BEN = signedIn("ben@example.com", "account-b");

function hostSays(account: AccountSnapshot): void {
  // SAFETY: the store and the hook read only the run and the account of the document.
  appState.write({ run: { fixtureMode: false }, account } as AppStateSnapshot);
}

function Root() {
  useAccountEnds();

  return null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  followAccount(SIGNED_OUT);
});

it.each([
  ["signs out", SIGNED_OUT],
  ["gives way to another account", BEN],
])("leaves nothing of an account that %s", async (_, next) => {
  hostSays(ADA);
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
    hostSays(next);
    await vi.waitFor(() => expect(accountGeneration()).toBe(generation + 1));
  });

  expect([pickOf("/tasks"), startUnderWay("item-1")]).toEqual([undefined, false]);
  expect(sentBack("thread-1", "/task-comment/new")).toBe(false);
  expect(keptMedia("agent", "picture-1")).toBeUndefined();

  await act(async () => root?.unmount());
});

it("clears every store when one of them throws", () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  followAccount(ADA);
  onAccountEnd(() => {
    throw new Error("refused");
  });
  const cleared = vi.fn();
  onAccountEnd(cleared);

  followAccount(SIGNED_OUT);
  expect(cleared).toHaveBeenCalledExactlyOnceWith("account-a");
  expect(said).toHaveBeenCalledOnce();
  said.mockRestore();
});

it("ends the account an earlier launch kept only once another signs in", async () => {
  const relaunch = async () => {
    vi.resetModules();
    const { Settings } = await import("react-native");
    Settings.set({ accountKeptFor: { id: "account-a", email: "ada@example.com" } });
    const session = await import("./account-session.js");
    const cleared = vi.fn();
    session.onAccountEnd(cleared);

    return { ...session, cleared };
  };

  const same = await relaunch();
  same.followAccount(SIGNED_OUT);
  same.followAccount(ADA);
  expect(same.cleared).not.toHaveBeenCalled();

  const other = await relaunch();
  other.followAccount(BEN);
  expect(other.cleared).toHaveBeenCalledExactlyOnceWith("account-a");
});

it("ends an account known only by its email, and not when its id is learned", () => {
  const cleared = vi.fn();
  onAccountEnd(cleared);

  followAccount(signedIn("ada@example.com"));
  followAccount(SIGNED_OUT);
  expect(cleared).toHaveBeenCalledOnce();

  followAccount(signedIn("ada@example.com"));
  followAccount(ADA);
  expect(cleared).toHaveBeenCalledOnce();

  followAccount(signedIn("ben@example.com"));
  expect(cleared).toHaveBeenCalledTimes(2);
});

it.each([
  ["after the failed screen took the app's place", true],
  ["while the app is still mounted", false],
])("keeps what the account holds when the host is started again %s", async (_, unmounts) => {
  const later = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  const mounted = () => create(createElement(Root));
  const cleared = vi.fn();
  onAccountEnd(cleared);
  hostSays(ADA);
  let root = await act(async () => mounted());
  keepPick("/tasks", "task-1");

  if (unmounts) await act(async () => root.unmount());
  appState.write(undefined);
  await later();

  hostSays(SIGNED_OUT);

  if (unmounts) root = await act(async () => mounted());
  await later();
  hostSays(ADA);
  await later();
  expect(cleared).not.toHaveBeenCalled();
  expect(pickOf("/tasks")).toBe("task-1");

  hostSays(SIGNED_OUT);
  await later();
  expect(cleared).toHaveBeenCalledExactlyOnceWith("account-a");
  await act(async () => root.unmount());
});
