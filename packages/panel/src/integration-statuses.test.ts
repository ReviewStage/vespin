// @vitest-environment jsdom

import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import { SIGN_IN } from "@repo/features/integration-sign-in";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { Duration } from "effect";
import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { type IntegrationStatuses, useIntegrationStatuses } from "./integration-statuses.js";
import { handState, holdIntegrations } from "./testing/app-state.js";
import { advanceFakeTimers, withQueryClient } from "./testing/copy-feedback.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const SERVER = INTEGRATION_PROVIDER.LINEAR;

afterEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useRealTimers();
});

function pending(): IntegrationStatusesAnswer {
  const integrations = Object.fromEntries(
    INTEGRATION_PROVIDER_LIST.map((provider) => [
      provider,
      provider === SERVER ? INTEGRATION_STATUS.PENDING : INTEGRATION_STATUS.DISCONNECTED,
    ]),
  );

  // SAFETY: every provider on the list is given a status above, which is the whole of the record.
  return { integrations: integrations as Record<IntegrationProvider, IntegrationStatus> };
}

test("a sign-in's deadline is handled once however many readers are mounted", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  handState({});
  holdIntegrations(() => ({ rows: pending() }));
  const drawn: IntegrationStatuses[] = [];

  function Reader(): null {
    drawn.push(useIntegrationStatuses());

    return null;
  }

  const root = createRoot(document.createElement("div"));
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(Reader),
          createElement(Reader),
          createElement(Reader),
        ),
      ),
    ),
  );
  await advanceFakeTimers(0);
  expect(drawn.at(-1)?.signInOf(SERVER)?.kind).toBe(SIGN_IN.WAITING);
  drawn.length = 0;

  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  await vi.advanceTimersByTimeAsync(Duration.toMillis("3 minutes"));
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  expect(drawn.at(-1)?.signInOf(SERVER)?.kind).toBe(SIGN_IN.UNFINISHED);
  expect(new Set(drawn).size).toBe(1);
  act(() => root.unmount());
});
