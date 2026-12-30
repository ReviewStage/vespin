import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import { Context } from "effect";
import { expect, it, vi } from "vitest";
import type { FollowedState } from "../../host/host-contract";
import { initialShellSlices, ShellStore } from "./shell-store";

const SHOWN = {
  // SAFETY: the store carries the run's facts without reading them.
  run: {} as FollowedState["run"],
  account: { status: ACCOUNT_STATUS.SIGNED_IN, email: "a@example.com", provider: "google" },
  settings: undefined,
  workspaceId: "workspace",
} as const satisfies FollowedState;

function storeTelling(tellHost: () => void) {
  return new ShellStore(
    initialShellSlices({
      appVersion: "1.0.0",
      installSupported: false,
      notifications: NOTIFICATIONS_STATUS.ON,
    }),
    Context.empty(),
    tellHost,
  );
}

it("lets go of the last account's workspace when the host follows none", () => {
  const store = storeTelling(() => undefined);
  store.follow(SHOWN);

  const left: FollowedState = { ...SHOWN, account: { status: ACCOUNT_STATUS.SIGNED_OUT } };
  const { workspaceId: _, ...signedOut } = left;

  // SAFETY: a port drops a field set to undefined, so this is what main hears.
  store.follow(signedOut as FollowedState);
  expect(store.snapshot().workspaceId).toBeUndefined();
  expect(store.snapshot().account.status).toBe(ACCOUNT_STATUS.SIGNED_OUT);
});

it("tells the host what main moves, never what the host said", () => {
  const tellHost = vi.fn();
  const store = storeTelling(tellHost);
  store.follow(SHOWN);
  store.update({ notifications: { status: NOTIFICATIONS_STATUS.ON } });
  expect(tellHost).not.toHaveBeenCalled();
  store.update({ notifications: { status: NOTIFICATIONS_STATUS.OFF } });
  expect(tellHost).toHaveBeenCalledExactlyOnceWith({
    notifications: { status: NOTIFICATIONS_STATUS.OFF },
  });
});
