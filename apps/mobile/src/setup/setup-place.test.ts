import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { APP_SETTING_DEFAULTS, SETUP_AUDIENCE, SETUP_STEP, setupPlaceStored } from "@repo/settings";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { appState } from "../host/use-app-state.js";
import {
  createSetupPlaceStore,
  type SetupPlaceRead,
  type SetupPlaceStorage,
} from "./setup-place-store.js";

function memoryStorage(): SetupPlaceStorage & { raw: () => string | null } {
  let held: string | null = null;

  return {
    read: () => held,
    write: (value) => {
      held = value;
    },
    raw: () => held,
  };
}

function seedState(accountId: string, setupPlace?: string): void {
  const stored =
    setupPlace === undefined ? APP_SETTING_DEFAULTS : { ...APP_SETTING_DEFAULTS, setupPlace };

  const snapshot: Partial<AppStateSnapshot> = {
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      id: accountId,
      email: `${accountId}@example.com`,
      provider: "github",
    },
    settings: {
      accountRead: true,
      experiments: {},
      stored,
    },
    tasks: {
      ...IDLE_TASKS_VIEW,
      workspaces: [
        {
          id: "ws-personal",
          name: "Personal",
          slug: "personal",
          role: WORKSPACE_ROLE.OWNER,
          personal: true,
          github: null,
        },
      ],
    },
  };

  // SAFETY: the store and these hooks read only run, account, settings, and workspaces from the snapshot.
  appState.write({ ...snapshot, run: { fixtureMode: false } } as AppStateSnapshot);
}

it("persists step moves locally, scopes by account, resumes across reload, and clears on finish", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  const storage = memoryStorage();
  const store = createSetupPlaceStore(storage);
  const client = new QueryClient();
  seedState("account-a");

  let read: SetupPlaceRead | undefined;

  function Probe() {
    read = store.useSetupPlace();

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(Probe)));
  });

  expect(read?.place).toEqual({ audience: SETUP_AUDIENCE.ME, at: 0 });
  expect(read?.steps[read.at]).toBe(SETUP_STEP.SURVEY);

  await act(async () => {
    read?.move({ audience: SETUP_AUDIENCE.TEAM });
    read?.move({ at: 2 });
  });

  expect(read?.place).toEqual({ audience: SETUP_AUDIENCE.TEAM, at: 2 });
  expect(read?.steps[read.at]).toBe(SETUP_STEP.TEAM);
  expect(read?.latestSteps()[2]).toBe(SETUP_STEP.TEAM);

  const reloaded = createSetupPlaceStore(storage);
  let resumed: SetupPlaceRead | undefined;

  function ResumedProbe() {
    resumed = reloaded.useSetupPlace();

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(ResumedProbe)));
  });

  expect(resumed?.place).toEqual({ audience: SETUP_AUDIENCE.TEAM, at: 2 });

  await act(async () => {
    seedState("account-b");
    await new Promise((told) => setTimeout(told, 0));
  });

  let other: SetupPlaceRead | undefined;

  function OtherProbe() {
    other = reloaded.useSetupPlace();

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(OtherProbe)));
  });

  expect(other?.place).toEqual({ audience: SETUP_AUDIENCE.ME, at: 0 });

  await act(async () => {
    seedState("account-a");
    await new Promise((told) => setTimeout(told, 0));
  });

  await act(async () => {
    resumed?.clear();
  });

  expect(reloaded.get("account-a")).toBeUndefined();
  expect(storage.raw()).toBeNull();
});

it("falls back to legacy account setupPlace until the device writes its own place", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  const storage = memoryStorage();
  const store = createSetupPlaceStore(storage);
  const client = new QueryClient();
  seedState("account-a", setupPlaceStored({ audience: SETUP_AUDIENCE.ME, at: 2 }));

  let read: SetupPlaceRead | undefined;

  function Probe() {
    read = store.useSetupPlace();

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(Probe)));
  });

  expect(read?.place).toEqual({ audience: SETUP_AUDIENCE.ME, at: 2 });

  await act(async () => {
    read?.keepAt(3);
  });

  expect(read?.place).toEqual({ audience: SETUP_AUDIENCE.ME, at: 3 });
  expect(store.get("account-a")).toEqual({ audience: SETUP_AUDIENCE.ME, at: 3 });
});
