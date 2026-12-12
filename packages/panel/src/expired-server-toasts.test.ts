// @vitest-environment jsdom

import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { INTEGRATION_ACT_KIND } from "@repo/host/contract";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { useExpiredServerToasts } from "./expired-server-toasts.js";
import { fakeActPort, fakeActPortCalls } from "./testing/app-bridge.js";
import { handState, holdIntegrations } from "./testing/app-state.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "./testing/copy-feedback.js";
import { standingToastWords } from "./testing/toast.js";
import { forgetToasts } from "./toast.js";
import { ToastHost } from "./toast-host.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  forgetToasts();
  window.localStorage.clear();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function statusesAnswer(
  overrides: Partial<Record<IntegrationProvider, IntegrationStatus>>,
): IntegrationStatusesAnswer {
  const integrations = Object.fromEntries(
    INTEGRATION_PROVIDER_LIST.map((provider) => [
      provider,
      overrides[provider] ?? INTEGRATION_STATUS.DISCONNECTED,
    ]),
  );

  // SAFETY: every provider on the list is given a status above, which is the whole of the record.
  return { integrations: integrations as Record<IntegrationProvider, IntegrationStatus> };
}

function Harness(): null {
  useExpiredServerToasts();

  return null;
}

async function mount(): Promise<void> {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() =>
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(Harness), createElement(ToastHost)),
      ),
    ),
  );
  await settleQueries();
}

function unmount(): void {
  act(() => root?.unmount());
  root = undefined;
  forgetToasts();
  document.body.innerHTML = "";
}

function dismissButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(".ui-toast-dismiss button");

  if (button === null) throw new Error("expected a dismiss button on the standing toast");

  return button;
}

function actionButton(label: string): HTMLButtonElement {
  const button = [...document.querySelectorAll<HTMLButtonElement>(".ui-toast button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );

  if (button === undefined) throw new Error(`expected a "${label}" button on the standing toast`);

  return button;
}

test("dismissing an expired sign-in toast stays dismissed across reload even when statuses load asynchronously", async () => {
  let held: IntegrationStatusesAnswer | undefined = statusesAnswer({
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.EXPIRED,
  });

  handState({});
  const integrations = holdIntegrations(() => (held === undefined ? undefined : { rows: held }));

  await mount();
  expect(standingToastWords()).toEqual(["Linear's sign-in expired"]);

  act(() => dismissButton().click());
  await settleQueries();
  expect(standingToastWords()).toEqual([]);

  unmount();
  testQueryClientNow().clear();
  held = undefined;

  await mount();
  expect(standingToastWords()).toEqual([]);

  held = statusesAnswer({
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.EXPIRED,
  });
  act(() => integrations.lay());
  await settleQueries();
  expect(standingToastWords()).toEqual([]);
});

test("clearing back to connected forgets the persisted dismissal so a future expiration notifies again", async () => {
  let held: IntegrationStatusesAnswer = statusesAnswer({
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.EXPIRED,
  });

  handState({});
  const integrations = holdIntegrations(() => ({ rows: held }));

  await mount();
  expect(standingToastWords()).toEqual(["Linear's sign-in expired"]);

  act(() => dismissButton().click());
  await settleQueries();
  expect(standingToastWords()).toEqual([]);

  held = statusesAnswer({
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.CONNECTED,
  });
  act(() => integrations.lay());
  await settleQueries();

  unmount();
  testQueryClientNow().clear();
  held = statusesAnswer({
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.EXPIRED,
  });

  await mount();
  expect(standingToastWords()).toEqual(["Linear's sign-in expired"]);
});

test("triggering Reconnect clears a persisted dismissal when the connection expires again after reload", async () => {
  let held: IntegrationStatusesAnswer = statusesAnswer({
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.EXPIRED,
  });

  handState({});
  holdIntegrations(() => ({ rows: held }));
  fakeActPort({
    ...fakeActPortCalls(),
    [INTEGRATION_ACT_KIND.INTEGRATIONS_CONNECT]: () => Promise.resolve({ opened: true }),
  });

  await mount();
  expect(standingToastWords()).toEqual(["Linear's sign-in expired"]);

  act(() => actionButton("Reconnect").click());
  await settleQueries();
  expect(standingToastWords()).toEqual(["Reconnecting Linear…"]);

  unmount();
  testQueryClientNow().clear();
  held = statusesAnswer({
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.EXPIRED,
  });

  await mount();
  expect(standingToastWords()).toEqual(["Linear's sign-in expired"]);
});
