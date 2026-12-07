// @vitest-environment jsdom

import assert from "node:assert/strict";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateDelivery, AppStateSnapshot } from "@repo/host/app-state";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { deliveryOf, stateWith } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { appStateQuery } from "../use-app-state.js";
import { useWorkspaceOrder, type WorkspaceOrder } from "./workspace-order.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const WORKSPACES: readonly Workspace[] = ["Personal", "Acme", "Beta"].map((name) => ({
  id: name.toLowerCase(),
  name,
  role: WORKSPACE_ROLE.OWNER,
  github: null,
}));

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
});

function withOrder(state: AppStateSnapshot, workspaceOrder: string): AppStateSnapshot {
  assert.ok(state.settings);

  return {
    ...state,
    version: state.version + 1,
    settings: { ...state.settings, stored: { ...state.settings.stored, workspaceOrder } },
  };
}

test("a moved workspace stays where it was dropped from the drop until the host's state carries it", async () => {
  const first = stateWith({}, {});
  const settings = first.settings;
  assert.ok(settings);
  const listeners = new Set<(delivery: AppStateDelivery) => void>();
  const answers: Array<() => void> = [];
  fakeAppPlatform(QUIET_PANEL);
  fakeAppBridge({
    requestAppState: () => Promise.resolve(structuredClone(first)),
    onAppState: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });
  fakeActPort({
    [ACT_KIND.SETTING_UPDATE]: () =>
      new Promise((resolve) =>
        answers.push(() => resolve({ status: ACTION_RESULT_STATUS.ACCEPTED, settings })),
      ),
  });
  let order: WorkspaceOrder | undefined;
  let loaded = false;

  function Rail(): null {
    order = useWorkspaceOrder(WORKSPACES);
    loaded = useQuery(appStateQuery).data !== undefined;

    return null;
  }

  const shown = () => order?.workspaces.map((workspace) => workspace.name);
  root = createRoot(document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement(Rail))));
  await vi.waitFor(() => assert.ok(loaded));
  assert.deepEqual(shown(), ["Personal", "Acme", "Beta"]);

  act(() => order?.move(0, 2));
  await settleQueries();
  act(() => order?.move(0, 1));
  await settleQueries();
  assert.deepEqual(shown(), ["Beta", "Acme", "Personal"]);

  act(() => {
    for (const listener of listeners) {
      listener(deliveryOf(withOrder(first, '["beta","acme","personal"]')));
    }
  });

  for (const answer of answers) answer();
  await settleQueries();
  assert.deepEqual(shown(), ["Beta", "Acme", "Personal"]);
});
