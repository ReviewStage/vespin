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

interface Person {
  readonly id?: string;
  readonly email: string;
}

const ADA: Person = { id: "account-a", email: "ada@example.com" };

const BEN: Person = { id: "account-b", email: "ben@example.com" };

function signInAs(person: Person | undefined): void {
  const account =
    person === undefined
      ? { status: ACCOUNT_STATUS.SIGNED_OUT }
      : { status: ACCOUNT_STATUS.SIGNED_IN, ...person };

  // SAFETY: the store and the hook read only the run and the account of the document.
  appState.write({ run: { fixtureMode: false }, account } as AppStateSnapshot);
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  followAccount(undefined);
});

it.each([
  ["signs out", undefined],
  ["gives way to another account", BEN],
])("leaves nothing of an account that %s", async (_, next) => {
  function Root() {
    useAccountEnds();

    return null;
  }

  signInAs(ADA);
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
  followAccount(ADA);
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
    Settings.set({ accountKeptFor: ADA });
    const session = await import("./account-session.js");
    const cleared = vi.fn();
    session.onAccountEnd(cleared);

    return { ...session, cleared };
  };

  const same = await relaunch();
  same.followAccount(undefined);
  same.followAccount(ADA);
  expect(same.cleared).not.toHaveBeenCalled();

  const other = await relaunch();
  other.followAccount(BEN);
  expect(other.cleared).toHaveBeenCalledExactlyOnceWith("account-a");
});

it("ends an account known only by its email, and not when its id is learned", () => {
  const cleared = vi.fn();
  onAccountEnd(cleared);
  const { email } = ADA;

  followAccount({ email });
  followAccount(undefined);
  expect(cleared).toHaveBeenCalledOnce();

  followAccount({ email });
  followAccount(ADA);
  expect(cleared).toHaveBeenCalledOnce();

  followAccount({ email: BEN.email });
  expect(cleared).toHaveBeenCalledTimes(2);
});
