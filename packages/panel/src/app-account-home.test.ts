// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeySummary,
} from "@repo/features/provider-key-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateDelivery } from "@repo/host/app-state";
import { type AppBridge, bridgeEntries } from "@repo/host/bridge";
import { PUSH_METHOD } from "@repo/host/contract";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { runAppCommand } from "./app-commands.js";
// Note that Settings is loaded as the window loads it, on first use
// (`pages-on-demand.ts`), so the module is read here first and its load settles
// within the test's own ticks rather than on a clock a busy machine outruns.
import "./desktop/desktop-settings.js";
import { fakeActPortAnswering, fakeAppBridge, refusedOnPort } from "./testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "./testing/app-platform.js";
import { deliveryOf, type ListedAppState, signedInAs } from "./testing/app-state.js";
import { withQueryClient, writeHandedAppState } from "./testing/copy-feedback.js";
import { windowRouter } from "./testing/window-router.js";

/**
 * app-account-home.test.ts -- an account leaving the window takes its place
 * with it: signed out from Settings, the next account to sign in finishes
 * setup on Home, standing at Home's own route under the workspace listed,
 * rather than on the Settings the last one left open.
 */

const REQUIRED = { accountRequired: true } as const;

/** Main's document for `account` signed in, where the window needs an account. */
function signedIn(account: { id: string; email: string; name: string }): ListedAppState {
  const snapshot = signedInAs(account);

  return { ...snapshot, run: { ...snapshot.run, ...REQUIRED } };
}

const ADA: ListedAppState = {
  ...signedIn({ id: "account-ada", email: "ada@example.com", name: "Ada" }),
  settings: appSettingsWire(settingsView({ setupFinished: true })),
};

const GRACE = signedIn({ id: "account-grace", email: "grace@example.com", name: "Grace" });

/** A team's workspace Grace was invited into, which holds no task yet. */
const TEAM: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const OPUS: CatalogModel = {
  id: "anthropic/claude-opus-5.5",
  name: "Claude Opus 5.5",
  provider: MODEL_PROVIDER.ANTHROPIC,
  efforts: ["low", "high"],
};

const AT = Date.UTC(2026, 10, 6, 12);

const ANTHROPIC_KEY: ProviderKeySummary = {
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  hint: "…wxyz",
  status: PROVIDER_KEY_STATUS.VERIFIED,
  addedAt: AT,
  statusAt: AT,
};

/** Grace signed in as a member of a team's workspace, past setup's survey, with an agent connected or none yet. */
function graceInvited(connected: boolean): ListedAppState {
  return {
    ...GRACE,
    // Note that the survey was skipped, as her account keeps the place it moved setup to.
    settings: appSettingsWire(settingsView({ setupPlace: '{"audience":"invited","at":1}' })),
    tasks: {
      tasks: [],
      listStatus: TASKS_READ.READY,
      workspaces: [TEAM],
      workspacesStatus: TASKS_READ.READY,
    },
    [LIVE_READ.MODELS]: {
      "account-grace": {
        rows: { models: [connected ? OPUS : { ...OPUS, credentialMissing: true }] },
      },
    },
    [LIVE_READ.PROVIDER_KEYS]: {
      "account-grace": { rows: { keys: connected ? [ANTHROPIC_KEY] : [] } },
    },
  };
}

/** Grace's own first workspace, as a new account's is made. */
const GRACE_OWN: Workspace = { ...TEAM, id: "workspace-grace", name: "Grace", personal: true };

/** Grace signed in new, with her own workspace alone and no task, where her models read as `models` says. */
function graceNew(models: { failed?: true }): ListedAppState {
  return {
    ...GRACE,
    tasks: {
      tasks: [],
      listStatus: TASKS_READ.READY,
      workspaces: [GRACE_OWN],
      workspacesStatus: TASKS_READ.READY,
    },
    [LIVE_READ.MODELS]: { "account-grace": models },
  };
}

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;
let listeners = new Set<(snapshot: ListedAppState) => void>();

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  listeners = new Set();
  window.localStorage.clear();
  fakeAppPlatform({ ...QUIET_PANEL, applySessionReplay: () => undefined });

  const quiet = Object.fromEntries([
    ...Object.keys(PUSH_METHOD).map((method) => [method, () => () => undefined]),
    ...bridgeEntries().map(([method, entry]) => [
      method,
      entry.kind === "invoke" ? () => Promise.resolve(undefined) : () => undefined,
    ]),
  ]);

  fakeAppBridge({
    ...quiet,
    requestAppState: () => Promise.resolve(structuredClone(ADA)),
    onAppState: (heard: (delivery: AppStateDelivery) => void) => {
      const listener = (snapshot: ListedAppState) => heard(deliveryOf(snapshot));
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  } satisfies Partial<AppBridge>);
  fakeActPortAnswering(() => Promise.reject(refusedOnPort("Not here.")));
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  window.localStorage.clear();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 24; tick += 1) await Promise.resolve();
  });
}

/** Lets the window's reads resume, which they do on a later task than a promise's. */
async function turn(): Promise<void> {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  await settle();
}

/** Delivers `snapshot` as main would, and lets the window draw what it draws. */
async function deliver(snapshot: ListedAppState, version: number): Promise<void> {
  act(() => {
    for (const listener of listeners) listener(structuredClone({ ...snapshot, version }));
  });
  await settle();
}

/** Whether setup's last step offers Finish. */
function finishStands(): boolean {
  return [...document.querySelectorAll("button")].some(
    (each) => each.textContent?.trim() === "Finish",
  );
}

/** The button drawn with `name` as its words. */
function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (each) => each.textContent?.trim() === name,
  );

  assert.ok(found, `${name} stands`);

  return found;
}

test("signed out from Settings, a fresh account that finishes setup lands on Home", async () => {
  // Grace has walked setup to its last step, Connect your tools, and her account carries the place.
  const graceMidway: ListedAppState = {
    ...GRACE,
    settings: appSettingsWire(settingsView({ setupPlace: '{"audience":"me","at":4}' })),
  };

  // Note that the document is in the client before the window draws, as the root's `ensureQueryData` leaves it.
  await writeHandedAppState();
  const held = windowRouter();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(held.drawn())));
  await settle();
  act(() => runAppCommand(APP_COMMAND.SETTINGS));
  await settle();
  assert.ok(document.querySelector(".desktop-settings"), "Settings stands");

  await deliver({ ...ADA, account: { status: ACCOUNT_STATUS.SIGNED_OUT } }, 2);
  await vi.waitFor(() =>
    assert.equal(document.querySelector(".desktop-onboarding") !== null, true),
  );
  await deliver(graceMidway, 3);
  await vi.waitFor(() => assert.equal(finishStands(), true));
  act(() => button("Finish").click());

  await settle();
  assert.equal(document.querySelector(".desktop-settings") === null, true, "Settings is gone");
  assert.equal(held.history.location.pathname, "/app", "Home stands at its route");
  assert.ok(document.querySelector(".home-composer"), "Home's route draws Home");
});

test("an account a team invited stays in setup once it connects an agent, until Finish lets it in", async () => {
  await writeHandedAppState();
  const held = windowRouter();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(held.drawn())));
  await settle();
  await deliver({ ...ADA, account: { status: ACCOUNT_STATUS.SIGNED_OUT } }, 2);
  await deliver(graceInvited(false), 3);
  await vi.waitFor(() => assert.equal(finishStands(), true));
  assert.equal(button("Finish").disabled, true, "Finish waits on an agent");

  // Note that connecting the agent moves no place, so setup stands on the step it stood on.
  await deliver(graceInvited(true), 4);
  await vi.waitFor(() => assert.equal(button("Finish").disabled, false));
  assert.ok(document.querySelector(".desktop-onboarding"), "setup stands");
  assert.equal(document.querySelector(".home-composer"), null, "Home waits on Finish");

  act(() => button("Finish").click());
  await settle();
  assert.equal(
    held.history.location.pathname,
    `/${TEAM.id}`,
    "Home stands under the team's workspace",
  );
  assert.ok(document.querySelector(".home-composer"), "Home's route draws Home");
});

/** Lin signed in new, with no agent and her own workspace alone, where her task list reads as `listStatus` says. */
function linNew(listStatus: (typeof TASKS_READ)[keyof typeof TASKS_READ]): ListedAppState {
  const lin = signedIn({ id: "account-lin", email: "lin@example.com", name: "Lin" });
  const own: Workspace = { ...TEAM, id: "workspace-lin", name: "Lin", personal: true };

  return {
    ...lin,
    tasks: { tasks: [], listStatus, workspaces: [own], workspacesStatus: TASKS_READ.READY },
    [LIVE_READ.MODELS]: {
      "account-lin": { rows: { models: [{ ...OPUS, credentialMissing: true }] } },
    },
  };
}

// Note that this case stands before the models case below, because after that one's Home the next window in this file draws nothing.
test("a new account whose task list is still read waits on setup's ground, never glimpsing the app", async () => {
  await writeHandedAppState();
  const held = windowRouter();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(held.drawn())));
  await vi.waitFor(() => assert.ok(document.querySelector("aside.desktop-sidebar")));
  await deliver({ ...ADA, account: { status: ACCOUNT_STATUS.SIGNED_OUT } }, 2);
  await vi.waitFor(() => assert.equal(document.querySelector("aside.desktop-sidebar"), null));

  // Note that the sidebar is watched for as the window draws, because a glimpse of it is the bug, gone again once the list lands.
  let glimpsed = false;

  const watch = new MutationObserver(() => {
    glimpsed ||= document.querySelector("aside.desktop-sidebar") !== null;
  });

  watch.observe(document.body, { childList: true, subtree: true });
  await deliver(linNew(TASKS_READ.READING), 3);

  for (let round = 0; round < 6; round += 1) await turn();

  watch.disconnect();

  assert.equal(glimpsed, false, "the app's sidebar never stands");
  assert.ok(document.querySelector(".desktop-onboarding"), "setup's ground stands");

  await deliver(linNew(TASKS_READ.READY), 4);
  await vi.waitFor(() => assert.ok(button("Just me")));
  assert.equal(document.querySelector("aside.desktop-sidebar"), null, "setup stands alone");
});

test("a new account whose models fail is let in to Home, which asks them once", async () => {
  let version = 3;
  let grace = false;
  let retries = 0;
  // Note that the host tells Grace's read unread while a Try again is out, and failed again once the service's 503 lands.
  fakeActPortAnswering(async (request) => {
    if (request.kind !== ACT_KIND.AGENTS_MODELS_RETRY) throw refusedOnPort("Not here.");

    if (!grace) return undefined;
    retries += 1;
    version += 2;
    await deliver(graceNew({}), version - 1);
    await turn();
    await deliver(graceNew({ failed: true }), version);

    return undefined;
  });

  await writeHandedAppState();
  const held = windowRouter();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(held.drawn())));
  await settle();
  await deliver({ ...ADA, account: { status: ACCOUNT_STATUS.SIGNED_OUT } }, 2);
  grace = true;
  await deliver(graceNew({ failed: true }), 3);

  for (let round = 0; round < 12; round += 1) await turn();

  assert.ok(document.querySelector(".home-composer"), "Home stands");
  assert.equal(retries, 1, "the models are asked once, as Home's composer opens");
});
